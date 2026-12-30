export type Action = 0 | 1 | 2 | 3 | 4;

export const ACTION_UP: Action = 0;
export const ACTION_DOWN: Action = 1;
export const ACTION_LEFT: Action = 2;
export const ACTION_RIGHT: Action = 3;
export const ACTION_STAY: Action = 4;

export const ACTION_NAMES: readonly string[] = ['UP', 'DOWN', 'LEFT', 'RIGHT', 'STAY'];

export const ACTION_DELTAS: readonly { dx: number; dy: number }[] = [
  { dx: 0, dy: -1 }, // UP (north, -z in 3D)
  { dx: 0, dy: 1 },  // DOWN (south, +z in 3D)
  { dx: -1, dy: 0 }, // LEFT (west, -x in 3D)
  { dx: 1, dy: 0 },  // RIGHT (east, +x in 3D)
  { dx: 0, dy: 0 },  // STAY
];

export type GridSize = 7 | 9 | 11;
export type CurriculumStage = 1 | 2 | 3;
export type VocabSize = 5 | 8 | 10 | 12;
export type PlayMode = 'spectate' | 'runner' | 'planner' | 'ablation';
export type EpisodeOutcome = 'ongoing' | 'extracted' | 'captured' | 'laser' | 'timeout';

export interface Pos {
  x: number;
  y: number;
}

export interface LaserGate {
  id: number;
  x: number;
  y: number;
  orientation: 'h' | 'v';
  phaseOffset: number;
}

export interface LaserRuntimeState extends LaserGate {
  active: boolean;
  ticksToToggle: number;
}

export interface VaultMap {
  size: GridSize;
  seed: number;
  /** 0 = floor, 1 = wall */
  grid: number[][];
  startPos: Pos;
  lootPos: Pos;
  exitPos: Pos;
  guardStartPos: Pos;
  guardPatrolPath: Pos[];
  lasers: LaserGate[];
  optimalSteps: number;
}

export interface EnvConfig {
  gridSize: GridSize;
  stage: CurriculumStage;
  vocabSize: VocabSize;
  messageCost: number;
  seed?: number;
}

export const START_TOKEN = -1;

export interface PlannerObs {
  size: GridSize;
  grid: number[][];
  runnerPos: Pos;
  guardPos: Pos | null;
  lootPos: Pos;
  exitPos: Pos;
  hasLoot: boolean;
  lasers: LaserRuntimeState[];
  tick: number;
  maxSteps: number;
  lastMsg: number;
  runnerBump: boolean;
}

/** Strictly map-blind observation for the Runner: ZERO (x, y) coords, ZERO tile vision */
export interface RunnerObs {
  msg: number;
  lastAction: Action;
  bumpFlag: boolean;
  hasLoot: boolean;
  tick: number;
  isStart: boolean;
}

/** Guard sees static walls/lasers, own position, 3x3 local sight radius, and intercepted token */
export interface GuardObs {
  size: GridSize;
  staticGrid: number[][];
  laserPositions: Pos[];
  guardPos: Pos;
  visibleRunnerPos: Pos | null;
  msg: number;
  tick: number;
  lasers: LaserRuntimeState[];
}

export interface StepEvent {
  tick: number;
  runnerPrev: Pos;
  runnerNext: Pos;
  guardPrev: Pos;
  guardNext: Pos;
  runnerAction: Action;
  guardAction: Action;
  emittedMsg: number;
  receivedMsg: number;
  runnerBump: boolean;
  bumpDir: { dx: number; dy: number } | null;
  justCollectedLoot: boolean;
  hasLoot: boolean;
  outcome: EpisodeOutcome;
  stepReward: number;
  messageCostPaid: number;
  lasersToggled: boolean;
}

export interface EnvSnapshot {
  map: VaultMap;
  config: EnvConfig;
  tick: number;
  maxSteps: number;
  runnerPos: Pos;
  guardPos: Pos;
  hasLoot: boolean;
  latchedMsg: number;
  lastAction: Action;
  runnerBump: boolean;
  outcome: EpisodeOutcome;
  totalReward: number;
  totalMessageCost: number;
  lasers: LaserRuntimeState[];
}

export interface CommsTapeEntry {
  id: number;
  tick: number;
  token: number;
  hasLoot: boolean;
  runnerAction: Action;
  guardPredicted: Action | null;
  guardCorrect: boolean | null;
  keyPhase: number;
}

export interface EpisodeMetricPoint {
  episode: number;
  winRate: number;        // rolling 0..100
  guardAccuracy: number;  // rolling 0..100
  mutualInfo: number;     // bits
  sparsity: number;       // 0..100 (% silence)
  topoSim: number;        // 0..1
  stage: CurriculumStage;
  encryptionActive: boolean;
}

export type SituationCategory =
  | 'UP'
  | 'DOWN'
  | 'LEFT'
  | 'RIGHT'
  | 'STAY'
  | 'WAIT-LASER'
  | 'POST-LOOT';

export const SITUATION_CATEGORIES: readonly SituationCategory[] = [
  'UP',
  'DOWN',
  'LEFT',
  'RIGHT',
  'STAY',
  'WAIT-LASER',
  'POST-LOOT',
];
