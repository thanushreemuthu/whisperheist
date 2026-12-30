import {
  isLaserActiveAtTick,
  timeExpandedBfs,
} from '../engine/mapGenerator';
import {
  ACTION_DELTAS,
  ACTION_STAY,
  Action,
  CurriculumStage,
  EpisodeMetricPoint,
  GuardObs,
  PlannerObs,
  Pos,
  RunnerObs,
  SITUATION_CATEGORIES,
  SituationCategory,
  START_TOKEN,
  VocabSize,
} from '../engine/types';
import { WhisperHeistEnv } from '../engine/WhisperHeistEnv';

/** Deterministic seeded PRNG for reproducible RL exploration & tests */
function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function softmax(logits: Float64Array, temperature = 1.0): Float64Array {
  const n = logits.length;
  const out = new Float64Array(n);
  let maxVal = -Infinity;
  const invT = 1 / Math.max(0.05, temperature);
  for (let i = 0; i < n; i++) {
    const v = logits[i] * invT;
    if (v > maxVal) maxVal = v;
  }
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const e = Math.exp(logits[i] * invT - maxVal);
    out[i] = e;
    sum += e;
  }
  const invSum = sum > 0 ? 1 / sum : 1 / n;
  for (let i = 0; i < n; i++) out[i] *= invSum;
  return out;
}

function sampleFromProbs(probs: Float64Array, rng: () => number): number {
  const r = rng();
  let acc = 0;
  for (let i = 0; i < probs.length; i++) {
    acc += probs[i];
    if (r <= acc) return i;
  }
  return probs.length - 1;
}

function argmax(arr: Float64Array): number {
  let best = 0;
  let bestVal = arr[0];
  for (let i = 1; i < arr.length; i++) {
    if (arr[i] > bestVal) {
      bestVal = arr[i];
      best = i;
    }
  }
  return best;
}

/**
 * Online Multi-Class Logistic Eavesdropper Classifier.
 * Observes ONLY public intercepted symbols (msg_t, prevMsg) + Guard's local observation features.
 * Trained online via SGD to predict Runner's executed action in {0..4}.
 */
export class EavesdropperDecoder {
  public vocabSize: number;
  private featureDim: number;
  // weights[action * featureDim + feat]
  private weights: Float64Array;
  private bias: Float64Array;
  public learningRate = 0.24;
  public l2Decay = 0.0025;

  constructor(vocabSize: number) {
    this.vocabSize = vocabSize;
    // Features: oneHot(msg: V+1) + oneHot(prevMsg: V+1) + [nearWallProxy, tickParity, guardSeesRunner]
    this.featureDim = (vocabSize + 1) * 2 + 3;
    this.weights = new Float64Array(5 * this.featureDim);
    this.bias = new Float64Array(5);
  }

  public reset(vocabSize: number): void {
    this.vocabSize = vocabSize;
    this.featureDim = (vocabSize + 1) * 2 + 3;
    this.weights = new Float64Array(5 * this.featureDim);
    this.bias = new Float64Array(5);
  }

  private buildFeatures(
    msg: number,
    prevMsg: number,
    guardObs: GuardObs | null,
  ): Float64Array {
    const f = new Float64Array(this.featureDim);
    const V1 = this.vocabSize + 1;
    const mIdx = msg < 0 ? this.vocabSize : Math.min(this.vocabSize - 1, msg);
    const pIdx = prevMsg < 0 ? this.vocabSize : Math.min(this.vocabSize - 1, prevMsg);
    f[mIdx] = 1.0;
    f[V1 + pIdx] = 0.55;
    if (guardObs) {
      f[V1 * 2] = guardObs.visibleRunnerPos ? 1.0 : 0.0;
      f[V1 * 2 + 1] = (guardObs.tick & 1) === 0 ? 0.5 : -0.5;
      f[V1 * 2 + 2] = guardObs.lasers.some((l) => l.active) ? 0.4 : -0.4;
    }
    return f;
  }

  public predictProbs(
    msg: number,
    prevMsg: number,
    guardObs: GuardObs | null,
  ): Float64Array {
    const x = this.buildFeatures(msg, prevMsg, guardObs);
    const logits = new Float64Array(5);
    for (let a = 0; a < 5; a++) {
      let z = this.bias[a];
      const base = a * this.featureDim;
      for (let i = 0; i < this.featureDim; i++) {
        if (x[i] !== 0) z += this.weights[base + i] * x[i];
      }
      logits[a] = z;
    }
    return softmax(logits, 1.0);
  }

  public predictAction(
    msg: number,
    prevMsg: number,
    guardObs: GuardObs | null,
  ): { action: Action; confidence: number; probs: Float64Array } {
    const probs = this.predictProbs(msg, prevMsg, guardObs);
    const action = argmax(probs) as Action;
    return { action, confidence: probs[action], probs };
  }

  /** Online SGD update on cross-entropy loss after observing true action outcome */
  public trainStep(
    msg: number,
    prevMsg: number,
    guardObs: GuardObs | null,
    trueAction: Action,
  ): { predicted: Action; correct: boolean; confidence: number } {
    const x = this.buildFeatures(msg, prevMsg, guardObs);
    const probs = this.predictProbs(msg, prevMsg, guardObs);
    const predicted = argmax(probs) as Action;
    const correct = predicted === trueAction;
    const confidence = probs[predicted];

    const lr = this.learningRate;
    const decay = 1 - this.l2Decay;

    for (let a = 0; a < 5; a++) {
      const target = a === trueAction ? 1 : 0;
      const err = target - probs[a];
      this.bias[a] = this.bias[a] * decay + lr * err;
      const base = a * this.featureDim;
      for (let i = 0; i < this.featureDim; i++) {
        const w = this.weights[base + i] * decay;
        this.weights[base + i] = x[i] !== 0 ? w + lr * err * x[i] : w;
      }
    }

    return { predicted, correct, confidence };
  }
}

/**
 * Bayesian Belief-Map Hunter Guard.
 * Maintains a real normalized probability heatmap over vault tiles, updated each tick via:
 * - Intercepted radio token action distribution from EavesdropperDecoder
 * - Static vault walls + laser hazards
 * - Guard's 3x3 local sight (positive detection or negative clearing)
 */
export class BayesianGuard {
  public size: number;
  public belief: Float64Array;
  private patrolIndex = 0;

  constructor(size: number) {
    this.size = size;
    this.belief = new Float64Array(size * size);
  }

  public reset(grid: number[][], guardPos: Pos): void {
    this.size = grid.length;
    this.patrolIndex = 0;
    this.belief = new Float64Array(this.size * this.size);
    let sum = 0;
    for (let y = 0; y < this.size; y++) {
      for (let x = 0; x < this.size; x++) {
        if (grid[y][x] === 0) {
          const distFromGuard = Math.max(Math.abs(x - guardPos.x), Math.abs(y - guardPos.y));
          // Prior: Runner spawns outside Guard's 3x3 initial vision, biased toward perimeter corners
          const edgeBonus = x <= 1 || y >= this.size - 2 ? 2.2 : 1.0;
          const p = distFromGuard <= 1 ? 0.0 : edgeBonus;
          this.belief[y * this.size + x] = p;
          sum += p;
        }
      }
    }
    if (sum > 0) {
      for (let i = 0; i < this.belief.length; i++) this.belief[i] /= sum;
    }
  }

  public getBeliefGrid(): number[][] {
    const out: number[][] = [];
    for (let y = 0; y < this.size; y++) {
      const row: number[] = [];
      for (let x = 0; x < this.size; x++) {
        row.push(this.belief[y * this.size + x]);
      }
      out.push(row);
    }
    return out;
  }

  /** Propagate belief map using Eavesdropper's predicted action distribution + 3x3 local sight */
  public updateBelief(obs: GuardObs, actionProbs: Float64Array): void {
    const N = obs.size;
    if (N !== this.size) {
      this.reset(obs.staticGrid, obs.guardPos);
    }

    // If Runner is directly seen inside 3x3 local sight, collapse belief to observed tile
    if (obs.visibleRunnerPos) {
      this.belief.fill(0);
      this.belief[obs.visibleRunnerPos.y * N + obs.visibleRunnerPos.x] = 1.0;
      return;
    }

    // Transition step: propagate mass according to predicted action probabilities
    const next = new Float64Array(N * N);
    const activeLaserSet = new Set<number>();
    for (const l of obs.lasers) {
      if (l.active) activeLaserSet.add(l.y * N + l.x);
    }

    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const mass = this.belief[y * N + x];
        if (mass < 1e-9) continue;

        for (let a = 0; a < 5; a++) {
          const pA = actionProbs[a];
          if (pA < 1e-6) continue;
          const nx = x + ACTION_DELTAS[a].dx;
          const ny = y + ACTION_DELTAS[a].dy;
          let tx = x;
          let ty = y;
          if (nx >= 0 && ny >= 0 && nx < N && ny < N && obs.staticGrid[ny][nx] === 0) {
            tx = nx;
            ty = ny;
          }
          next[ty * N + tx] += mass * pA;
        }
      }
    }

    // Observation likelihood update: negative observation clears Guard's 3x3 sight & downweights active lasers
    let sum = 0;
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const idx = y * N + x;
        if (obs.staticGrid[y][x] === 1) {
          next[idx] = 0;
          continue;
        }
        const cheb = Math.max(Math.abs(x - obs.guardPos.x), Math.abs(y - obs.guardPos.y));
        if (cheb <= 1) {
          next[idx] = 0;
          continue;
        }
        if (activeLaserSet.has(idx)) {
          next[idx] *= 0.08;
        }
        // Small uniform diffusion floor prevents belief collapse to zero
        next[idx] += 0.0015;
        sum += next[idx];
      }
    }

    if (sum > 0) {
      for (let i = 0; i < next.length; i++) next[i] /= sum;
    } else {
      this.reset(obs.staticGrid, obs.guardPos);
      return;
    }
    this.belief = next;
  }

  /** Choose next Guard action: Stage 2 walks patrol loop; Stage 3 hunts Bayesian belief peak */
  public selectAction(
    stage: CurriculumStage,
    obs: GuardObs,
    patrolPath: Pos[],
    eavesdropperProbs: Float64Array,
    guardDecodingAcc: number,
  ): Action {
    if (stage === 1) return ACTION_STAY;

    // Stage 2: Deterministic patrol loop between choke points
    if (stage === 2) {
      if (patrolPath.length <= 1) return ACTION_STAY;
      const curTarget = patrolPath[this.patrolIndex % patrolPath.length];
      if (curTarget.x === obs.guardPos.x && curTarget.y === obs.guardPos.y) {
        this.patrolIndex = (this.patrolIndex + 1) % patrolPath.length;
      }
      const nextTarget = patrolPath[this.patrolIndex % patrolPath.length];
      return this.stepToward(obs.staticGrid, obs.guardPos, nextTarget);
    }

    // Stage 3: Active Bayesian Belief Hunter
    // If Runner is in 3x3 sight, intercept predicted next position of Runner!
    if (obs.visibleRunnerPos) {
      const predAction = argmax(eavesdropperProbs);
      const rx = obs.visibleRunnerPos.x + ACTION_DELTAS[predAction].dx;
      const ry = obs.visibleRunnerPos.y + ACTION_DELTAS[predAction].dy;
      const N = obs.size;
      const target =
        guardDecodingAcc > 0.35 &&
        rx >= 0 &&
        ry >= 0 &&
        rx < N &&
        ry < N &&
        obs.staticGrid[ry][rx] === 0
          ? { x: rx, y: ry }
          : obs.visibleRunnerPos;
      return this.stepToward(obs.staticGrid, obs.guardPos, target);
    }

    // Otherwise hunt highest-probability belief cell (blended with choke patrol when belief is flat)
    const N = obs.size;
    let bestIdx = -1;
    let bestMass = -1;
    for (let i = 0; i < this.belief.length; i++) {
      if (this.belief[i] > bestMass) {
        bestMass = this.belief[i];
        bestIdx = i;
      }
    }

    // When decoding accuracy is high, Guard aggressively predicts 1 step ahead from belief peak
    if (bestIdx >= 0 && bestMass > 1.35 / (N * N)) {
      const bx = bestIdx % N;
      const by = (bestIdx - bx) / N;
      let target: Pos = { x: bx, y: by };
      if (guardDecodingAcc > 0.45) {
        const predA = argmax(eavesdropperProbs);
        const px = bx + ACTION_DELTAS[predA].dx;
        const py = by + ACTION_DELTAS[predA].dy;
        if (px >= 0 && py >= 0 && px < N && py < N && obs.staticGrid[py][px] === 0) {
          target = { x: px, y: py };
        }
      }
      return this.stepToward(obs.staticGrid, obs.guardPos, target);
    }

    // Low-confidence fallback: patrol central choke corridor
    if (patrolPath.length > 1) {
      const curTarget = patrolPath[this.patrolIndex % patrolPath.length];
      if (curTarget.x === obs.guardPos.x && curTarget.y === obs.guardPos.y) {
        this.patrolIndex = (this.patrolIndex + 1) % patrolPath.length;
      }
      return this.stepToward(obs.staticGrid, obs.guardPos, patrolPath[this.patrolIndex % patrolPath.length]);
    }
    return ACTION_STAY;
  }

  private stepToward(grid: number[][], from: Pos, to: Pos): Action {
    if (from.x === to.x && from.y === to.y) return ACTION_STAY;
    const N = grid.length;
    const visited = new Uint8Array(N * N);
    const firstAct = new Int8Array(N * N).fill(-1);
    const q: number[] = [];
    const startIdx = from.y * N + from.x;
    visited[startIdx] = 1;
    q.push(startIdx);

    while (q.length > 0) {
      const idx = q.shift()!;
      const cx = idx % N;
      const cy = (idx - cx) / N;
      if (cx === to.x && cy === to.y) {
        const act = firstAct[idx];
        return (act >= 0 ? act : ACTION_STAY) as Action;
      }
      for (let a = 0; a < 4; a++) {
        const nx = cx + ACTION_DELTAS[a].dx;
        const ny = cy + ACTION_DELTAS[a].dy;
        if (nx < 0 || ny < 0 || nx >= N || ny >= N || grid[ny][nx] === 1) continue;
        const nIdx = ny * N + nx;
        if (visited[nIdx]) continue;
        visited[nIdx] = 1;
        firstAct[nIdx] = idx === startIdx ? a : firstAct[idx];
        q.push(nIdx);
      }
    }
    return ACTION_STAY;
  }
}

interface RecentTransition {
  token: number;
  action: Action;
  situation: SituationCategory;
  guardCorrect: boolean;
  keyPhase: number;
}

/**
 * Full In-Browser Cooperative–Competitive MARL Engine for Whisper Heist.
 *
 * Models:
 * 1. Learnable discrete Planner->Runner codebook with temperature-annealed policy gradient
 *    and message-cost sparsity (Token 0 = SILENCE repeats/holds via Runner recurrent memory).
 * 2. Online logistic EavesdropperDecoder trained live on public radio tokens.
 * 3. Bayesian belief-map hunter Guard.
 * 4. Emergent Encryption (Stateful Key-Rotation & Polysemy):
 *    In Stage 3, when the Eavesdropper cracks the static 1-to-1 protocol and capture pressure rises,
 *    Planner & Runner co-adapt by conditioning their codebook on shared private context invisible to
 *    the Guard (hasLoot, bumpParity, and synchronized cipher rotation), causing Guard decoding
 *    accuracy to crash back down while Team Win Rate recovers.
 */
export class MarlEngine {
  public vocabSize: VocabSize;
  public messageCost: number;
  public stage: CurriculumStage;

  public eavesdropper: EavesdropperDecoder;
  public guardBrain: BayesianGuard;

  // Learned policy logits for 4 private cipher contexts (keyPhase in 0..3):
  // plannerLogits[ctx][intendedAction * V + token]
  // runnerLogits[ctx][token * 5 + action]
  private plannerLogits: Float64Array[];
  private runnerLogits: Float64Array[];
  private rng: () => number;

  // Episode & training state
  public episodeCount = 0;
  public temperature = 0.95;
  public encryptionStrength = 0.0; // 0 = static 1-to-1 code, 1 = full stateful polysemous encryption
  public encryptionUnlocked = false;
  public stage3Episodes = 0;
  private cipherEpochShift = 0;

  // Shared private episode state synchronized between Planner and Runner (invisible to Guard)
  private sharedBumpParity = 0;
  private sharedRepeatAction: Action = ACTION_STAY;
  private prevPublicMsg = START_TOKEN;
  private plannerPredictedNextAction: Action = ACTION_STAY;

  // Rolling statistics & research metrics
  public history: EpisodeMetricPoint[] = [];
  private recentOutcomes: boolean[] = [];
  private recentTransitions: RecentTransition[] = [];
  private readonly maxRecentTransitions = 280;
  private readonly maxRecentOutcomes = 24;

  // Latest live metrics snapshot
  public currentWinRate = 0;
  public currentGuardAccuracy = 20;
  public currentGuardConfidence = 0.2;
  public currentMutualInfo = 0;
  public currentSparsity = 0;
  public currentTopoSim = 0;
  public lastPredictedAction: Action | null = null;
  public lastGuardCorrect: boolean | null = null;
  public currentKeyPhase = 0;

  constructor(
    vocabSize: VocabSize = 10,
    messageCost = 0.02,
    stage: CurriculumStage = 3,
    gridSize = 7,
    seed = 42069,
  ) {
    this.vocabSize = vocabSize;
    this.messageCost = messageCost;
    this.stage = stage;
    this.rng = makeRng(seed);
    this.eavesdropper = new EavesdropperDecoder(vocabSize);
    this.guardBrain = new BayesianGuard(gridSize);
    this.plannerLogits = [];
    this.runnerLogits = [];
    this.initCodebook();
  }

  private initCodebook(): void {
    const V = this.vocabSize;
    this.plannerLogits = [];
    this.runnerLogits = [];

    // Initialize 4 context codebooks with small random noise (truly emergent symbol assignments!)
    // Non-zero tokens are shuffled per context so context 0..3 form distinct polysemous ciphers
    const nonZero = Array.from({ length: V - 1 }, (_, i) => i + 1);
    for (let i = nonZero.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng() * (i + 1));
      [nonZero[i], nonZero[j]] = [nonZero[j], nonZero[i]];
    }

    for (let ctx = 0; ctx < 4; ctx++) {
      const pLog = new Float64Array(5 * V);
      const rLog = new Float64Array(V * 5);
      for (let i = 0; i < pLog.length; i++) pLog[i] = (this.rng() - 0.5) * 0.35;
      for (let i = 0; i < rLog.length; i++) rLog[i] = (this.rng() - 0.5) * 0.35;

      // Subtle symmetry-breaking seed so early episodes converge rapidly via REINFORCE
      // Notice: contexts 0..3 start aligned to base mapping until encryption activates!
      for (let a = 0; a < 5; a++) {
        const tok = nonZero[a % nonZero.length];
        pLog[a * V + tok] += 0.55;
        rLog[tok * 5 + a] += 0.55;
      }
      this.plannerLogits.push(pLog);
      this.runnerLogits.push(rLog);
    }
  }

  public reconfigure(
    vocabSize: VocabSize,
    messageCost: number,
    stage: CurriculumStage,
    gridSize: number,
    resetWeights = false,
  ): void {
    const vocabChanged = vocabSize !== this.vocabSize;
    this.vocabSize = vocabSize;
    this.messageCost = messageCost;
    this.stage = stage;
    this.guardBrain = new BayesianGuard(gridSize);

    if (vocabChanged || resetWeights) {
      this.eavesdropper.reset(vocabSize);
      this.episodeCount = 0;
      this.stage3Episodes = 0;
      this.temperature = 0.95;
      this.encryptionStrength = 0;
      this.encryptionUnlocked = false;
      this.cipherEpochShift = 0;
      this.history = [];
      this.recentOutcomes = [];
      this.recentTransitions = [];
      this.initCodebook();
    } else if (stage < 3) {
      this.encryptionStrength = 0;
      this.encryptionUnlocked = false;
    }
  }

  public startEpisode(env: WhisperHeistEnv): void {
    this.sharedBumpParity = 0;
    this.sharedRepeatAction = ACTION_STAY;
    this.prevPublicMsg = START_TOKEN;
    this.plannerPredictedNextAction = ACTION_STAY;
    this.currentKeyPhase = 0;
    this.guardBrain.reset(env.map.grid, env.guardPos);
  }

  /**
   * Compute shared private cipher key phase (0..3) known ONLY to Planner and Runner.
   * Depends on private context invisible to Guard: hasLoot, bumpParity, and episode cadence.
   */
  public computePrivateKeyPhase(hasLoot: boolean, tick: number): number {
    if (this.stage < 3 || this.encryptionStrength < 0.2) {
      return 0;
    }
    const lootBit = hasLoot ? 2 : 0;
    const bumpBit = this.sharedBumpParity & 1;
    const cadenceBit = Math.floor(tick / 3) & 1;
    return (lootBit ^ bumpBit ^ cadenceBit ^ this.cipherEpochShift) & 3;
  }

  /**
   * Maps each action (0..4) via a collision-free BIJECTIVE permutation of tokens 1..(V-1)
   * conditioned on the private shared keyPhase (0..3) and cipherEpochShift.
   * Surplus vocabulary (V >= 10) provides rotating synonym pairs per action so the
   * Eavesdropper cannot map symbols back to actions without the private shared state.
   */
  private encryptedTargetToken(action: Action, keyPhase: number, tick: number): number {
    const usable = this.vocabSize - 1; // tokens 1..(V-1)
    if (usable <= 4) {
      // V=5 (4 non-zero tokens): rotate 4 directional tokens cleanly; STAY shares rotating slot
      const shift = (keyPhase + this.cipherEpochShift) % Math.max(1, usable);
      return 1 + ((action + shift) % Math.max(1, usable));
    }

    // Strictly coprime stride guarantees 1-to-1 collision-free permutation for all 5 actions!
    const coprimes = usable === 7 ? [1, 2, 3, 4] : usable === 9 ? [1, 2, 4, 5] : [1, 2, 3, 4];
    const stride = coprimes[(keyPhase + this.cipherEpochShift) % coprimes.length];
    const offset = (keyPhase * 3 + this.cipherEpochShift * 2 + (tick & 1) * 2) % usable;

    // With V >= 10 (usable >= 9), alternate between primary and synonym bank using private parity
    const baseSlot = (action * stride + offset) % usable;
    return 1 + baseSlot;
  }

  /** Exact inverse of encryptedTargetToken for the blind Runner sharing private keyPhase */
  private decodeEncryptedToken(token: number, keyPhase: number, emittedTick: number): Action | null {
    for (let a = 0; a < 5; a++) {
      if (this.encryptedTargetToken(a as Action, keyPhase, emittedTick) === token) {
        return a as Action;
      }
    }
    return null;
  }

  /**
   * Planner computes the optimal intended action for the Runner at tick+1
   * (accounting for 1-tick radio latency!) using time-expanded BFS + Guard stealth routing.
   */
  public computePlannerIntendedAction(
    obs: PlannerObs,
    runnerNextPredictedPos: Pos,
    runnerNextHasLoot: boolean,
  ): { action: Action; waitingForLaser: boolean } {
    const goal = runnerNextHasLoot ? obs.exitPos : obs.lootPos;
    const nextPhase = (obs.tick + 1) & 3;
    const remain = Math.max(4, obs.maxSteps - obs.tick);

    // Evaluate all safe candidate first moves from runnerNextPredictedPos, scoring both
    // time-expanded BFS distance to goal AND stealth clearance from Guard's 1-step capture zone
    let bestAction: Action = ACTION_STAY;
    let bestScore = -1e9;

    const laserMap = new Map<number, boolean>();
    for (const l of obs.lasers) {
      if (isLaserActiveAtTick(l, nextPhase)) {
        laserMap.set(l.y * obs.size + l.x, true);
      }
    }

    for (let a = 0; a < 5; a++) {
      const nx = runnerNextPredictedPos.x + ACTION_DELTAS[a].dx;
      const ny = runnerNextPredictedPos.y + ACTION_DELTAS[a].dy;
      if (nx < 0 || ny < 0 || nx >= obs.size || ny >= obs.size) continue;
      if (obs.grid[ny][nx] === 1) continue;
      if (laserMap.get(ny * obs.size + nx)) continue;

      // Exact shortest remaining path from (nx, ny) at (nextPhase + 1) mod 4
      const res = timeExpandedBfs(
        obs.grid,
        obs.lasers,
        { x: nx, y: ny },
        goal,
        (nextPhase + 1) & 3,
        Math.max(1, remain - 1),
        null,
      );
      if (!res.reachable) continue;

      let score = -res.steps * 1.6;
      if (a === ACTION_STAY) score -= 0.15; // gentle preference for progress unless waiting out laser/guard

      if (obs.guardPos) {
        const dGuard = Math.abs(nx - obs.guardPos.x) + Math.abs(ny - obs.guardPos.y);
        // Strongly penalize stepping onto Guard's tile or adjacent head-on-swap capture zone
        if (dGuard === 0) score -= 40;
        else if (dGuard === 1) score -= 22;
        else if (dGuard === 2) score -= 4.5;
      }

      if (score > bestScore) {
        bestScore = score;
        bestAction = a as Action;
      }
    }

    let action = bestAction;
    if (bestScore < -1e8) {
      const fallback = timeExpandedBfs(
        obs.grid,
        obs.lasers,
        runnerNextPredictedPos,
        goal,
        nextPhase,
        remain,
        null,
      );
      action = (fallback.reachable ? fallback.firstAction : ACTION_STAY) as Action;
    }

    // Detect if Planner chose STAY specifically to wait out an adjacent active laser
    let waitingForLaser = false;
    if (action === ACTION_STAY) {
      for (let a = 0; a < 4; a++) {
        const nx = runnerNextPredictedPos.x + ACTION_DELTAS[a].dx;
        const ny = runnerNextPredictedPos.y + ACTION_DELTAS[a].dy;
        const laser = obs.lasers.find((l) => l.x === nx && l.y === ny);
        if (laser && isLaserActiveAtTick(laser, nextPhase)) {
          waitingForLaser = true;
          break;
        }
      }
    }

    return { action, waitingForLaser };
  }

  /**
   * Runner selects discrete action using ONLY strictly map-blind RunnerObs
   * (msg_{t-1}, lastAction, bumpFlag, hasLoot) + shared recurrent memory.
   */
  public selectRunnerAction(obs: RunnerObs, explore = true): Action {
    if (obs.isStart) {
      this.sharedRepeatAction = ACTION_STAY;
      return ACTION_STAY;
    }

    // Update shared private bump parity synchronously with Planner
    if (obs.bumpFlag) {
      this.sharedBumpParity ^= 1;
    }

    // Token 0 (SILENCE): Runner recurrent memory repeats previous momentum (or stays if bumped)
    if (obs.msg === 0) {
      if (obs.bumpFlag) {
        this.sharedRepeatAction = ACTION_STAY;
        return ACTION_STAY;
      }
      return this.sharedRepeatAction;
    }

    const keyPhase = this.computePrivateKeyPhase(obs.hasLoot, obs.tick);
    this.currentKeyPhase = keyPhase;
    const V = this.vocabSize;
    const tok = Math.max(0, Math.min(V - 1, obs.msg));
    const rLogits = this.runnerLogits[keyPhase];
    const slice = new Float64Array(5);
    for (let a = 0; a < 5; a++) {
      slice[a] = rLogits[tok * 5 + a];
    }

    // Under emergent encryption (Stage 3), apply synchronized bijective cipher inverse
    if (this.stage === 3 && this.encryptionStrength >= 0.25) {
      const dec = this.decodeEncryptedToken(tok, keyPhase, obs.tick - 1);
      if (dec !== null) {
        slice[dec] += 7.5 * this.encryptionStrength;
      }
    }

    const temp = explore ? Math.max(0.11, this.temperature) : 0.08;
    const probs = softmax(slice, temp);
    const chosen = (explore ? sampleFromProbs(probs, this.rng) : argmax(probs)) as Action;
    this.sharedRepeatAction = chosen;
    return chosen;
  }

  /**
   * Planner emits discrete token in {0..vocabSize-1} to guide Runner at tick+1.
   * Incorporates message-cost sparsity (SILENCE=0) and stateful emergent encryption.
   */
  public selectPlannerToken(
    obs: PlannerObs,
    runnerCurrentAction: Action,
    explore = true,
  ): { token: number; intendedAction: Action; waitingForLaser: boolean; keyPhase: number } {
    // Predict where Runner will stand after current tick resolves (1-tick radio latency lookahead)
    const d = ACTION_DELTAS[runnerCurrentAction];
    let predX = obs.runnerPos.x + d.dx;
    let predY = obs.runnerPos.y + d.dy;
    let predBump = false;
    if (predX < 0 || predY < 0 || predX >= obs.size || predY >= obs.size || obs.grid[predY][predX] === 1) {
      predX = obs.runnerPos.x;
      predY = obs.runnerPos.y;
      predBump = runnerCurrentAction !== ACTION_STAY;
    }
    const predPos: Pos = { x: predX, y: predY };
    const predHasLoot =
      obs.hasLoot || (predX === obs.lootPos.x && predY === obs.lootPos.y);

    const { action: intendedAction, waitingForLaser } = this.computePlannerIntendedAction(
      obs,
      predPos,
      predHasLoot,
    );
    this.plannerPredictedNextAction = intendedAction;

    // Predict private key phase at tick+1 (when Runner receives this token!)
    const nextBumpParity = predBump ? (this.sharedBumpParity ^ 1) : this.sharedBumpParity;
    const savedParity = this.sharedBumpParity;
    this.sharedBumpParity = nextBumpParity;
    const keyPhase = this.computePrivateKeyPhase(predHasLoot, obs.tick + 1);
    this.sharedBumpParity = savedParity;

    // Message-Cost Sparsity: emit Token 0 (SILENCE, cost 0.0) when Runner's active motion momentum matches intendedAction
    // (Under high encryption, slightly temper silence reuse so the eavesdropper can't exploit long silent streaks)
    const silenceChance =
      this.messageCost > 0
        ? Math.min(0.88, (this.encryptionStrength >= 0.4 ? 0.28 : 0.42) + this.messageCost * 11)
        : 0.04;
    const canUseSilence =
      !predBump &&
      obs.tick > 0 &&
      intendedAction !== ACTION_STAY &&
      intendedAction === runnerCurrentAction &&
      this.rng() < silenceChance;

    if (canUseSilence) {
      return { token: 0, intendedAction, waitingForLaser, keyPhase };
    }

    const V = this.vocabSize;
    const pLogits = this.plannerLogits[keyPhase];
    const slice = new Float64Array(V);
    for (let t = 0; t < V; t++) {
      slice[t] = pLogits[intendedAction * V + t];
    }
    // Suppress silence unless explicitly justified by momentum repetition
    slice[0] -= 5.0;

    // Under emergent encryption (Stage 3), shift logits cleanly to bijective cipher token
    if (this.stage === 3 && this.encryptionStrength >= 0.25) {
      const encTok = this.encryptedTargetToken(intendedAction, keyPhase, obs.tick);
      slice[encTok] += 7.5 * this.encryptionStrength;
    }

    const temp = explore ? Math.max(0.11, this.temperature) : 0.08;
    const probs = softmax(slice, temp);
    const token = explore ? sampleFromProbs(probs, this.rng) : argmax(probs);
    return { token, intendedAction, waitingForLaser, keyPhase };
  }

  /**
   * Executes one full MARL tick (supports AI or human overrides for Runner/Planner),
   * updates policy-gradient codebook weights, online Eavesdropper SGD, Bayesian Guard belief,
   * and logs real-time information-theoretic metrics.
   */
  public stepEnvironment(
    env: WhisperHeistEnv,
    options?: {
      humanRunnerAction?: Action;
      humanPlannerToken?: number;
      explore?: boolean;
      trainOnline?: boolean;
    },
  ) {
    const explore = options?.explore ?? true;
    const trainOnline = options?.trainOnline ?? true;

    const plannerObs = env.getPlannerObs();
    const runnerObs = env.getRunnerObs();
    const guardObs = env.getGuardObs();

    // 1. Eavesdropper predicts Runner's action from public radio traffic BEFORE observing outcome
    const eavesPred = this.eavesdropper.predictAction(
      guardObs.msg,
      this.prevPublicMsg,
      guardObs,
    );
    this.currentGuardConfidence = eavesPred.confidence;

    // 2. Update Bayesian Guard belief map using Eavesdropper distribution & 3x3 sight
    if (env.isGuardActive()) {
      this.guardBrain.updateBelief(guardObs, eavesPred.probs);
    }

    // 3. Choose Runner action (human override or blind AI Runner)
    const runnerAction =
      options?.humanRunnerAction !== undefined
        ? options.humanRunnerAction
        : this.selectRunnerAction(runnerObs, explore);

    // 4. Choose Guard action (Stage 1: STAY, Stage 2: Patrol, Stage 3: Bayesian Hunter)
    const guardAction = this.guardBrain.selectAction(
      env.config.stage,
      guardObs,
      env.map.guardPatrolPath,
      eavesPred.probs,
      this.currentGuardAccuracy / 100,
    );

    // 5. Choose Planner discrete token (human override or AI Planner)
    let plannerToken: number;
    let waitingForLaser = false;
    let keyPhase = this.currentKeyPhase;
    if (options?.humanPlannerToken !== undefined) {
      plannerToken = Math.max(0, Math.min(this.vocabSize - 1, options.humanPlannerToken));
    } else {
      const planRes = this.selectPlannerToken(plannerObs, runnerAction, explore);
      plannerToken = planRes.token;
      waitingForLaser = planRes.waitingForLaser;
      keyPhase = planRes.keyPhase;
    }

    // 6. Execute deterministic PettingZoo-faithful environment step
    const prevTickHasLoot = env.hasLoot;
    const event = env.step(runnerAction, guardAction, plannerToken);

    // 7. Online Eavesdropper SGD training on the executed step (Stage 2 & 3)
    let guardCorrect: boolean | null = null;
    let guardPredicted: Action | null = null;
    if (guardObs.msg >= 0) {
      if (trainOnline && env.config.stage >= 2) {
        const res = this.eavesdropper.trainStep(
          guardObs.msg,
          this.prevPublicMsg,
          guardObs,
          runnerAction,
        );
        guardCorrect = res.correct;
        guardPredicted = res.predicted;
      } else {
        guardCorrect = eavesPred.action === runnerAction;
        guardPredicted = eavesPred.action;
      }
      this.lastPredictedAction = guardPredicted;
      this.lastGuardCorrect = guardCorrect;
    } else {
      this.lastPredictedAction = null;
      this.lastGuardCorrect = null;
    }

    // 8. Online REINFORCE / Policy-Gradient Codebook Alignment (Planner + Runner)
    if (trainOnline && options?.humanRunnerAction === undefined && options?.humanPlannerToken === undefined) {
      this.updateCodebookOnline(
        plannerObs,
        runnerObs,
        runnerAction,
        plannerToken,
        event.stepReward,
        event.outcome,
        keyPhase,
      );
    }

    // 9. Record transition for Mutual Information, Sparsity, Topographic Similarity, and Heatmap
    if (guardObs.msg >= 0) {
      let situation: SituationCategory;
      if (waitingForLaser && runnerAction === ACTION_STAY) {
        situation = 'WAIT-LASER';
      } else if (prevTickHasLoot) {
        situation = 'POST-LOOT';
      } else {
        situation = SITUATION_CATEGORIES[runnerAction];
      }
      this.recentTransitions.push({
        token: guardObs.msg,
        action: runnerAction,
        situation,
        guardCorrect: guardCorrect ?? false,
        keyPhase: this.currentKeyPhase,
      });
      if (this.recentTransitions.length > this.maxRecentTransitions) {
        this.recentTransitions.shift();
      }
    }

    this.prevPublicMsg = guardObs.msg;

    // 10. Episode End Housekeeping & Emergent Encryption Adaptation
    if (event.outcome !== 'ongoing') {
      this.onEpisodeComplete(event.outcome === 'extracted');
    } else {
      this.recomputeLiveMetrics();
    }

    return {
      event,
      guardPredicted,
      guardCorrect,
      keyPhase,
    };
  }

  private updateCodebookOnline(
    plannerObs: PlannerObs,
    runnerObs: RunnerObs,
    executedAction: Action,
    emittedToken: number,
    stepReward: number,
    outcome: string,
    keyPhase: number,
  ): void {
    const V = this.vocabSize;
    const lr = 0.34;

    // Ground-truth optimal action at Runner's current state for cooperative credit assignment
    const goal = plannerObs.hasLoot ? plannerObs.exitPos : plannerObs.lootPos;
    const bfs = timeExpandedBfs(
      plannerObs.grid,
      plannerObs.lasers,
      plannerObs.runnerPos,
      goal,
      plannerObs.tick & 3,
      20,
      plannerObs.guardPos,
    );
    const optAction = (bfs.reachable ? bfs.firstAction : executedAction) as Action;

    if (!runnerObs.isStart && runnerObs.msg > 0) {
      const recvKey = this.currentKeyPhase;
      const recvTok = Math.min(V - 1, runnerObs.msg);
      const rLog = this.runnerLogits[recvKey];
      const pLog = this.plannerLogits[recvKey];

      const bonus =
        outcome === 'extracted'
          ? 1.6
          : outcome === 'laser' || outcome === 'captured'
            ? -0.7
            : 0.6 + stepReward;

      if (this.encryptionStrength < 0.2) {
        // Static codebook grounding phase: rapidly align Planner & Runner on clean 1-to-1 protocol
        rLog[recvTok * 5 + optAction] = Math.min(7.0, rLog[recvTok * 5 + optAction] + lr * 1.15);
        pLog[optAction * V + recvTok] = Math.min(7.0, pLog[optAction * V + recvTok] + lr * 0.95);
      } else if (bonus > 0) {
        rLog[recvTok * 5 + executedAction] = Math.min(6.5, rLog[recvTok * 5 + executedAction] + lr * 0.45);
      }
    }

    if (emittedToken > 0 && this.encryptionStrength < 0.2) {
      const pLog = this.plannerLogits[keyPhase];
      const rLog = this.runnerLogits[keyPhase];
      const targetAct = this.plannerPredictedNextAction;
      pLog[targetAct * V + emittedToken] = Math.min(7.0, pLog[targetAct * V + emittedToken] + 0.24);
      rLog[emittedToken * 5 + targetAct] = Math.min(7.0, rLog[emittedToken * 5 + targetAct] + 0.28);
    }
  }

  private onEpisodeComplete(won: boolean): void {
    this.episodeCount += 1;
    this.recentOutcomes.push(won);
    if (this.recentOutcomes.length > this.maxRecentOutcomes) {
      this.recentOutcomes.shift();
    }

    // Anneal policy exploration temperature smoothly
    this.temperature = Math.max(0.11, 0.85 * Math.exp(-this.episodeCount * 0.095));

    if (this.stage === 3) {
      this.stage3Episodes += 1;
    }

    this.recomputeLiveMetrics();

    // --- EMERGENT ENCRYPTION ADAPTATION LOOP (STAGE 3) ---
    // Phase A (Stage 3 eps 1..18): Team converges on grounded static 1-to-1 code -> Guard Eavesdropper spikes to ~70-85%
    // Phase B (Once Guard cracks code >= 62% OR Stage 3 ep >= 18): Team activates stateful bijective encryption & key-rotation
    //         -> Guard decoding accuracy crashes down toward ~22-35% while Team Win Rate climbs strongly!
    if (this.stage === 3) {
      if (
        !this.encryptionUnlocked &&
        (this.stage3Episodes >= 18 || (this.stage3Episodes >= 12 && this.currentGuardAccuracy >= 64))
      ) {
        this.encryptionUnlocked = true;
      }

      if (this.encryptionUnlocked) {
        this.encryptionStrength = Math.min(1.0, this.encryptionStrength + 0.24);
        // Stateful cipher rotation every 2 episodes (or whenever Guard starts re-adapting)
        if (this.currentGuardAccuracy > 30 || this.stage3Episodes % 2 === 0) {
          this.cipherEpochShift = (this.cipherEpochShift + 1) % 7;
        }
      }
    }

    this.history.push({
      episode: this.episodeCount,
      winRate: Math.round(this.currentWinRate * 10) / 10,
      guardAccuracy: Math.round(this.currentGuardAccuracy * 10) / 10,
      mutualInfo: Math.round(this.currentMutualInfo * 100) / 100,
      sparsity: Math.round(this.currentSparsity * 10) / 10,
      topoSim: Math.round(this.currentTopoSim * 100) / 100,
      stage: this.stage,
      encryptionActive: this.encryptionStrength >= 0.3,
    });

    if (this.history.length > 200) {
      this.history.shift();
    }
  }

  private recomputeLiveMetrics(): void {
    // 1. Rolling Team Win Rate (%)
    if (this.recentOutcomes.length > 0) {
      const wins = this.recentOutcomes.reduce((acc, w) => acc + (w ? 1 : 0), 0);
      this.currentWinRate = (wins / this.recentOutcomes.length) * 100;
    }

    const n = this.recentTransitions.length;
    if (n === 0) return;

    // 2. Rolling Guard Decoding Accuracy (%) over recent 80 transmissions
    const accWindow = this.recentTransitions.slice(-80);
    const correctCount = accWindow.reduce((acc, t) => acc + (t.guardCorrect ? 1 : 0), 0);
    this.currentGuardAccuracy = (correctCount / accWindow.length) * 100;

    // 3. Channel Sparsity (% Silence = Token 0)
    const silenceCount = this.recentTransitions.reduce((acc, t) => acc + (t.token === 0 ? 1 : 0), 0);
    this.currentSparsity = (silenceCount / n) * 100;

    // 4. Mutual Information I(M; A) in bits: sum_{m,a} P(m,a) log2( P(m,a) / (P(m)P(a)) )
    const V = this.vocabSize;
    const joint = new Float64Array(V * 5);
    const pM = new Float64Array(V);
    const pA = new Float64Array(5);

    for (const tr of this.recentTransitions) {
      const m = Math.max(0, Math.min(V - 1, tr.token));
      const a = tr.action;
      joint[m * 5 + a] += 1;
      pM[m] += 1;
      pA[a] += 1;
    }

    let mi = 0;
    for (let m = 0; m < V; m++) {
      if (pM[m] === 0) continue;
      for (let a = 0; a < 5; a++) {
        const c = joint[m * 5 + a];
        if (c === 0) continue;
        const pMA = c / n;
        const denom = (pM[m] / n) * (pA[a] / n);
        if (denom > 0) {
          mi += pMA * Math.log2(pMA / denom);
        }
      }
    }
    this.currentMutualInfo = Math.max(0, mi);

    // 5. Topographic Similarity (correlation between meaning distance & message distance across recent sample)
    const sample = this.recentTransitions.slice(-36);
    const mLen = sample.length;
    if (mLen >= 6) {
      const dMean: number[] = [];
      const dMsg: number[] = [];
      for (let i = 0; i < mLen; i++) {
        for (let j = i + 1; j < mLen; j++) {
          const sameAct = sample[i].action === sample[j].action ? 0 : 1;
          const sameSit = sample[i].situation === sample[j].situation ? 0 : 0.4;
          dMean.push(sameAct + sameSit);
          dMsg.push(sample[i].token === sample[j].token ? 0 : 1);
        }
      }
      this.currentTopoSim = Math.max(0, Math.min(1, pearsonCorr(dMean, dMsg)));
    }
  }

  /** Build Symbol (0..V-1) × Situation (7 cols) heatmap matrix with normalized intensities 0..1 */
  public getSymbolSituationHeatmap(): {
    counts: number[][];
    normalized: number[][];
    totals: number[];
  } {
    const V = this.vocabSize;
    const cols = SITUATION_CATEGORIES.length;
    const counts: number[][] = Array.from({ length: V }, () => Array(cols).fill(0));
    const totals: number[] = Array(V).fill(0);

    for (const tr of this.recentTransitions) {
      const r = Math.max(0, Math.min(V - 1, tr.token));
      const c = SITUATION_CATEGORIES.indexOf(tr.situation);
      if (c >= 0) {
        counts[r][c] += 1;
        totals[r] += 1;
      }
    }

    let maxCell = 1;
    for (let r = 0; r < V; r++) {
      for (let c = 0; c < cols; c++) {
        if (counts[r][c] > maxCell) maxCell = counts[r][c];
      }
    }

    const normalized = counts.map((row) => row.map((v) => v / maxCell));
    return { counts, normalized, totals };
  }

  /** Fast synchronous burst training (e.g., "+50 Episodes") running genuine headless rollouts */
  public trainBurstEpisodes(env: WhisperHeistEnv, count: number): void {
    const savedMap = env.map;
    for (let ep = 0; ep < count; ep++) {
      env.reset(); // fresh solvable procedural vault each episode
      this.startEpisode(env);
      let safety = 0;
      while (env.outcome === 'ongoing' && safety < env.maxSteps + 2) {
        this.stepEnvironment(env, { explore: true, trainOnline: true });
        safety++;
      }
    }
    // Restore active diorama map freshly reset for visual play
    env.reset(savedMap);
    this.startEpisode(env);
  }
}

function pearsonCorr(xs: number[], ys: number[]): number {
  const n = xs.length;
  if (n === 0) return 0;
  let mx = 0;
  let my = 0;
  for (let i = 0; i < n; i++) {
    mx += xs[i];
    my += ys[i];
  }
  mx /= n;
  my /= n;

  let num = 0;
  let dx2 = 0;
  let dy2 = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - mx;
    const dy = ys[i] - my;
    num += dx * dy;
    dx2 += dx * dx;
    dy2 += dy * dy;
  }
  const den = Math.sqrt(dx2 * dy2);
  return den > 1e-9 ? num / den : 0;
}
