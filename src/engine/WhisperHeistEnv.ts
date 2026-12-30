import {
  generateSolvableVault,
  isLaserActiveAtTick,
  laserTicksToToggle,
} from './mapGenerator';
import {
  ACTION_DELTAS,
  ACTION_STAY,
  Action,
  EnvConfig,
  EnvSnapshot,
  EpisodeOutcome,
  GuardObs,
  LaserRuntimeState,
  PlannerObs,
  Pos,
  RunnerObs,
  START_TOKEN,
  StepEvent,
  VaultMap,
} from './types';

/**
 * PettingZoo-faithful deterministic Whisper Heist MARL environment.
 * Strictly headless and decoupled from the Three.js renderer.
 */
export class WhisperHeistEnv {
  public config: EnvConfig;
  public map: VaultMap;
  public tick = 0;
  public maxSteps = 35;

  public runnerPos: Pos = { x: 0, y: 0 };
  public guardPos: Pos = { x: 0, y: 0 };
  public hasLoot = false;
  public latchedMsg = START_TOKEN;
  public lastAction: Action = ACTION_STAY;
  public runnerBump = false;
  public outcome: EpisodeOutcome = 'ongoing';
  public totalReward = 0;
  public totalMessageCost = 0;

  private seedCounter: number;

  constructor(config: EnvConfig, existingMap?: VaultMap) {
    this.config = { ...config };
    this.seedCounter = config.seed ?? 104729;
    this.map = existingMap ?? generateSolvableVault(config.gridSize, this.seedCounter);
    this.reset(this.map);
  }

  public reset(newMap?: VaultMap, newSeed?: number): EnvSnapshot {
    if (newMap) {
      this.map = newMap;
    } else {
      if (newSeed !== undefined) {
        this.seedCounter = newSeed;
      } else {
        this.seedCounter = (this.seedCounter * 1664525 + 1013904223) >>> 0;
      }
      this.map = generateSolvableVault(this.config.gridSize, this.seedCounter);
    }

    this.tick = 0;
    this.maxSteps = 5 * this.map.size;
    this.runnerPos = { ...this.map.startPos };
    this.guardPos = { ...this.map.guardStartPos };
    this.hasLoot = false;
    this.latchedMsg = START_TOKEN;
    this.lastAction = ACTION_STAY;
    this.runnerBump = false;
    this.outcome = 'ongoing';
    this.totalReward = 0;
    this.totalMessageCost = 0;

    return this.getSnapshot();
  }

  public updateConfig(partial: Partial<EnvConfig>, regenerateMap = false): EnvSnapshot {
    const sizeChanged = partial.gridSize !== undefined && partial.gridSize !== this.config.gridSize;
    this.config = { ...this.config, ...partial };
    if (sizeChanged || regenerateMap) {
      return this.reset(undefined, partial.seed);
    }
    return this.reset(this.map);
  }

  public getLasersRuntime(atTick = this.tick): LaserRuntimeState[] {
    return this.map.lasers.map((l) => ({
      ...l,
      active: isLaserActiveAtTick(l, atTick),
      ticksToToggle: laserTicksToToggle(l, atTick),
    }));
  }

  public isGuardActive(): boolean {
    return this.config.stage >= 2;
  }

  /** Omniscient observation for Planner */
  public getPlannerObs(): PlannerObs {
    return {
      size: this.map.size,
      grid: this.map.grid,
      runnerPos: { ...this.runnerPos },
      guardPos: this.isGuardActive() ? { ...this.guardPos } : null,
      lootPos: { ...this.map.lootPos },
      exitPos: { ...this.map.exitPos },
      hasLoot: this.hasLoot,
      lasers: this.getLasersRuntime(this.tick),
      tick: this.tick,
      maxSteps: this.maxSteps,
      lastMsg: this.latchedMsg,
      runnerBump: this.runnerBump,
    };
  }

  /** Strictly Map-Blind observation for Runner: ZERO (x, y) coords, ZERO local tile vision */
  public getRunnerObs(): RunnerObs {
    return {
      msg: this.latchedMsg,
      lastAction: this.lastAction,
      bumpFlag: this.runnerBump,
      hasLoot: this.hasLoot,
      tick: this.tick,
      isStart: this.latchedMsg === START_TOKEN,
    };
  }

  /** Guard sees static walls/lasers, own (x, y), 3x3 local sight (Chebyshev <= 1), and intercepted msg */
  public getGuardObs(): GuardObs {
    const dx = Math.abs(this.runnerPos.x - this.guardPos.x);
    const dy = Math.abs(this.runnerPos.y - this.guardPos.y);
    const visible = Math.max(dx, dy) <= 1;

    return {
      size: this.map.size,
      staticGrid: this.map.grid,
      laserPositions: this.map.lasers.map((l) => ({ x: l.x, y: l.y })),
      guardPos: { ...this.guardPos },
      visibleRunnerPos: visible ? { ...this.runnerPos } : null,
      msg: this.latchedMsg,
      tick: this.tick,
      lasers: this.getLasersRuntime(this.tick),
    };
  }

  public getSnapshot(): EnvSnapshot {
    return {
      map: this.map,
      config: { ...this.config },
      tick: this.tick,
      maxSteps: this.maxSteps,
      runnerPos: { ...this.runnerPos },
      guardPos: { ...this.guardPos },
      hasLoot: this.hasLoot,
      latchedMsg: this.latchedMsg,
      lastAction: this.lastAction,
      runnerBump: this.runnerBump,
      outcome: this.outcome,
      totalReward: this.totalReward,
      totalMessageCost: this.totalMessageCost,
      lasers: this.getLasersRuntime(this.tick),
    };
  }

  private tryMove(pos: Pos, action: Action): { next: Pos; bumped: boolean } {
    const delta = ACTION_DELTAS[action] ?? ACTION_DELTAS[ACTION_STAY];
    const nx = pos.x + delta.dx;
    const ny = pos.y + delta.dy;
    const size = this.map.size;
    if (nx < 0 || ny < 0 || nx >= size || ny >= size || this.map.grid[ny][nx] === 1) {
      return { next: { ...pos }, bumped: action !== ACTION_STAY };
    }
    return { next: { x: nx, y: ny }, bumped: false };
  }

  /**
   * Exact Deterministic 5-Step Resolution Order (1-Tick Radio Latency):
   * 1. Movement (wall collisions cancel move & set runnerBump = true)
   * 2. Capture Check (same-tile OR head-on tile swap -> immediate Capture)
   * 3. Hazards & Objectives (ACTIVE laser -> Laser loss; Loot pickup +0.5; Exit w/ hasLoot -> +2.0 Win)
   * 4. World Tick (advance tick & periodic laser phases; check timeout)
   * 5. Comms Buffer Latch (latch plannerMsg into obs_{t+1} & apply efficiency/message shaping)
   */
  public step(runnerAction: Action, guardAction: Action, plannerMsg: number): StepEvent {
    const receivedMsg = this.latchedMsg;
    const clampedMsg = Math.max(0, Math.min(this.config.vocabSize - 1, Math.floor(plannerMsg)));

    if (this.outcome !== 'ongoing') {
      return {
        tick: this.tick,
        runnerPrev: { ...this.runnerPos },
        runnerNext: { ...this.runnerPos },
        guardPrev: { ...this.guardPos },
        guardNext: { ...this.guardPos },
        runnerAction,
        guardAction,
        emittedMsg: clampedMsg,
        receivedMsg,
        runnerBump: false,
        bumpDir: null,
        justCollectedLoot: false,
        hasLoot: this.hasLoot,
        outcome: this.outcome,
        stepReward: 0,
        messageCostPaid: 0,
        lasersToggled: false,
      };
    }

    const runnerPrev = { ...this.runnerPos };
    const guardPrev = { ...this.guardPos };

    // --- STEP 1: Movement ---
    const runnerMove = this.tryMove(runnerPrev, runnerAction);
    const effectiveGuardAction = this.isGuardActive() ? guardAction : ACTION_STAY;
    const guardMove = this.tryMove(guardPrev, effectiveGuardAction);

    const runnerNext = runnerMove.next;
    const guardNext = guardMove.next;
    const runnerBump = runnerMove.bumped;
    const bumpDir = runnerBump ? { ...ACTION_DELTAS[runnerAction] } : null;

    this.runnerPos = runnerNext;
    this.guardPos = guardNext;
    this.runnerBump = runnerBump;
    this.lastAction = runnerAction;

    // Efficiency & message cost shaping
    let stepReward = -0.01;
    const msgCost = clampedMsg > 0 ? this.config.messageCost : 0.0;
    stepReward -= msgCost;
    this.totalMessageCost += msgCost;

    let justCollectedLoot = false;
    let terminated = false;

    // --- STEP 2: Capture Check (same-tile OR head-on swap) ---
    if (this.isGuardActive()) {
      const sameTile = runnerNext.x === guardNext.x && runnerNext.y === guardNext.y;
      const headOnSwap =
        runnerNext.x === guardPrev.x &&
        runnerNext.y === guardPrev.y &&
        guardNext.x === runnerPrev.x &&
        guardNext.y === runnerPrev.y;

      if (sameTile || headOnSwap) {
        this.outcome = 'captured';
        stepReward -= 2.0;
        terminated = true;
      }
    }

    // --- STEP 3: Hazards & Objectives (evaluated against current tick t laser phase) ---
    if (!terminated) {
      const hitLaser = this.map.lasers.some(
        (l) => l.x === runnerNext.x && l.y === runnerNext.y && isLaserActiveAtTick(l, this.tick),
      );
      if (hitLaser) {
        this.outcome = 'laser';
        stepReward -= 2.0;
        terminated = true;
      } else {
        if (!this.hasLoot && runnerNext.x === this.map.lootPos.x && runnerNext.y === this.map.lootPos.y) {
          this.hasLoot = true;
          justCollectedLoot = true;
          stepReward += 0.5;
        }
        if (this.hasLoot && runnerNext.x === this.map.exitPos.x && runnerNext.y === this.map.exitPos.y) {
          this.outcome = 'extracted';
          stepReward += 2.0;
          terminated = true;
        }
      }
    }

    // --- STEP 4: World Tick (advance lasers & check maxSteps timeout) ---
    const prevLaserStates = this.map.lasers.map((l) => isLaserActiveAtTick(l, this.tick));
    this.tick += 1;
    const nextLaserStates = this.map.lasers.map((l) => isLaserActiveAtTick(l, this.tick));
    const lasersToggled = prevLaserStates.some((state, i) => state !== nextLaserStates[i]);

    if (!terminated && this.tick >= this.maxSteps) {
      this.outcome = 'timeout';
      stepReward -= 2.0;
    }

    // --- STEP 5: Comms Buffer Latch (1-tick radio latency for obs_{t+1}) ---
    this.latchedMsg = clampedMsg;
    this.totalReward += stepReward;

    return {
      tick: this.tick,
      runnerPrev,
      runnerNext,
      guardPrev,
      guardNext,
      runnerAction,
      guardAction: effectiveGuardAction,
      emittedMsg: clampedMsg,
      receivedMsg,
      runnerBump,
      bumpDir,
      justCollectedLoot,
      hasLoot: this.hasLoot,
      outcome: this.outcome,
      stepReward,
      messageCostPaid: msgCost,
      lasersToggled,
    };
  }
}
