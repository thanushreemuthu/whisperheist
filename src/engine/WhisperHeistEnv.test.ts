import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateSolvableVault,
  isLaserActiveAtTick,
  validateVaultSolvability,
} from './mapGenerator';
import { WhisperHeistEnv } from './WhisperHeistEnv';
import {
  ACTION_DOWN,
  ACTION_LEFT,
  ACTION_RIGHT,
  ACTION_STAY,
  ACTION_UP,
  GridSize,
  START_TOKEN,
  VaultMap,
} from './types';

test('procedural map generator produces time-expanded BFS solvable vaults for 7x7, 9x9, 11x11', () => {
  const sizes: GridSize[] = [7, 9, 11];
  for (const size of sizes) {
    for (let s = 0; s < 5; s++) {
      const vault = generateSolvableVault(size, 9001 + size * 100 + s);
      assert.equal(vault.size, size);
      assert.ok(vault.lasers.length >= 2, `Expected >=2 lasers on ${size}x${size}`);
      const check = validateVaultSolvability(
        vault.grid,
        vault.lasers,
        vault.startPos,
        vault.lootPos,
        vault.exitPos,
      );
      assert.equal(check.solvable, true, `Vault seed ${vault.seed} (${size}x${size}) must be solvable`);
      assert.ok(
        check.totalSteps <= Math.floor(0.65 * 5 * size),
        `Optimal steps ${check.totalSteps} must be <= 0.65 * maxSteps`,
      );
    }
  }
});

function createControlledTestVault(): VaultMap {
  // Clean 7x7 test vault with known wall, laser, loot, exit, and guard positions
  const grid = Array.from({ length: 7 }, () => Array(7).fill(0));
  grid[1][2] = 1; // wall at (2, 1)
  return {
    size: 7,
    seed: 1,
    grid,
    startPos: { x: 1, y: 1 },
    lootPos: { x: 1, y: 2 },
    exitPos: { x: 1, y: 3 },
    guardStartPos: { x: 3, y: 1 },
    guardPatrolPath: [
      { x: 3, y: 1 },
      { x: 4, y: 1 },
    ],
    lasers: [{ id: 0, x: 1, y: 0, orientation: 'h', phaseOffset: 0 }], // active at tick 0,1; off at 2,3
    optimalSteps: 2,
  };
}

test('exact 5-step resolution: wall bump, 1-tick radio latency, loot pickup, exit gating, and message cost', () => {
  const map = createControlledTestVault();
  const env = new WhisperHeistEnv(
    { gridSize: 7, stage: 1, vocabSize: 10, messageCost: 0.02 },
    map,
  );

  // At t=0, Runner receives START_TOKEN (-1) and has zero coordinates in RunnerObs
  const obs0 = env.getRunnerObs();
  assert.equal(obs0.msg, START_TOKEN);
  assert.equal(obs0.isStart, true);
  assert.equal('x' in (obs0 as unknown as Record<string, unknown>), false);

  // Tick 0: Runner moves RIGHT into wall at (2,1) -> stays at (1,1), bumpFlag=true, Planner emits token 4
  const ev0 = env.step(ACTION_RIGHT, ACTION_STAY, 4);
  assert.deepEqual(ev0.runnerNext, { x: 1, y: 1 });
  assert.equal(ev0.runnerBump, true);
  assert.equal(ev0.messageCostPaid, 0.02);
  assert.equal(env.getRunnerObs().msg, 4, '1-tick radio lag latches token 4 into obs_1');

  // Tick 1: Runner moves DOWN onto Loot (1,2), Planner emits token 0 (SILENCE = 0.0 cost)
  const ev1 = env.step(ACTION_DOWN, ACTION_STAY, 0);
  assert.equal(ev1.justCollectedLoot, true);
  assert.equal(ev1.hasLoot, true);
  assert.equal(ev1.messageCostPaid, 0.0);
  assert.equal(ev1.outcome, 'ongoing');
  assert.equal(env.getRunnerObs().msg, 0);

  // Tick 2: Runner moves DOWN onto Exit (1,3) while hasLoot===true -> extracted (+2.0 win!)
  const ev2 = env.step(ACTION_DOWN, ACTION_STAY, 0);
  assert.equal(ev2.outcome, 'extracted');
  assert.ok(ev2.stepReward > 1.9);
});

test('exit does NOT trigger win before collecting Loot', () => {
  const map = createControlledTestVault();
  map.exitPos = { x: 0, y: 1 }; // directly left of start
  const env = new WhisperHeistEnv(
    { gridSize: 7, stage: 1, vocabSize: 10, messageCost: 0.02 },
    map,
  );

  const ev = env.step(ACTION_LEFT, ACTION_STAY, 1);
  assert.deepEqual(ev.runnerNext, { x: 0, y: 1 });
  assert.equal(ev.hasLoot, false);
  assert.equal(ev.outcome, 'ongoing');
});

test('head-on swap capture and active laser termination', () => {
  // 1. Head-on swap capture test
  const map = createControlledTestVault();
  map.startPos = { x: 2, y: 3 };
  map.guardStartPos = { x: 3, y: 3 };
  const envSwap = new WhisperHeistEnv(
    { gridSize: 7, stage: 3, vocabSize: 10, messageCost: 0.02 },
    map,
  );
  // Runner goes RIGHT (2,3 -> 3,3) while Guard goes LEFT (3,3 -> 2,3)
  const swapEv = envSwap.step(ACTION_RIGHT, ACTION_LEFT, 2);
  assert.equal(swapEv.outcome, 'captured');

  // 2. Active laser termination test (laser at (1,0) is active at tick 0)
  const mapLaser = createControlledTestVault();
  assert.equal(isLaserActiveAtTick(mapLaser.lasers[0], 0), true);
  const envLaser = new WhisperHeistEnv(
    { gridSize: 7, stage: 1, vocabSize: 10, messageCost: 0.02 },
    mapLaser,
  );
  const laserEv = envLaser.step(ACTION_UP, ACTION_STAY, 1);
  assert.equal(laserEv.outcome, 'laser');

  // 3. Guard 3x3 local sight asymmetry (cannot see Runner at distance 2)
  const mapSight = createControlledTestVault();
  mapSight.startPos = { x: 1, y: 4 };
  mapSight.guardStartPos = { x: 4, y: 4 };
  const envSight = new WhisperHeistEnv(
    { gridSize: 7, stage: 3, vocabSize: 10, messageCost: 0.02 },
    mapSight,
  );
  assert.equal(envSight.getGuardObs().visibleRunnerPos, null);
  envSight.step(ACTION_RIGHT, ACTION_LEFT, 0); // now at x=2 and x=3 (Chebyshev=1)
  assert.deepEqual(envSight.getGuardObs().visibleRunnerPos, { x: 2, y: 4 });
});
