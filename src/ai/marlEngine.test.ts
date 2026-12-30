import test from 'node:test';
import assert from 'node:assert/strict';
import { WhisperHeistEnv } from '../engine/WhisperHeistEnv';
import { MarlEngine } from './marlEngine';

test('MARL engine trains grounded Stage 1 communication with high win rate and positive Mutual Information', () => {
  const env = new WhisperHeistEnv({
    gridSize: 7,
    stage: 1,
    vocabSize: 10,
    messageCost: 0.02,
    seed: 12345,
  });
  const marl = new MarlEngine(10, 0.02, 1, 7, 12345);
  marl.trainBurstEpisodes(env, 30);

  assert.equal(marl.episodeCount, 30);
  assert.ok(marl.currentWinRate >= 60, `Expected strong Stage 1 win rate, got ${marl.currentWinRate}%`);
  assert.ok(marl.currentMutualInfo > 0.3, `Expected positive Mutual Information I(M;A), got ${marl.currentMutualInfo}`);
  assert.ok(marl.currentSparsity > 0, `Expected non-zero channel sparsity with messageCost=0.02`);
});

test('Stage 3 Adaptive Guard spikes decoding accuracy then crashes as Emergent Encryption engages', () => {
  const env = new WhisperHeistEnv({
    gridSize: 7,
    stage: 3,
    vocabSize: 10,
    messageCost: 0.02,
    seed: 7777,
  });
  const marl = new MarlEngine(10, 0.02, 3, 7, 7777);

  // Train 60 episodes in Stage 3 to observe the full crack -> encrypt -> recover cycle
  marl.trainBurstEpisodes(env, 60);

  assert.equal(marl.episodeCount, 60);
  assert.equal(marl.encryptionUnlocked, true, 'Emergent encryption should activate under Guard eavesdropping pressure');

  // Measure peak Guard accuracy during initial static-code window (episodes 8..22)
  const earlyWindow = marl.history.filter((h) => h.episode >= 8 && h.episode <= 22);
  const peakGuardAcc = Math.max(...earlyWindow.map((h) => h.guardAccuracy));

  // Measure late Guard accuracy after stateful encryption & key-rotation (episodes 45..60)
  const lateWindow = marl.history.filter((h) => h.episode >= 45);
  const avgLateGuardAcc =
    lateWindow.reduce((sum, h) => sum + h.guardAccuracy, 0) / lateWindow.length;

  const avgLateWinRate =
    lateWindow.reduce((sum, h) => sum + h.winRate, 0) / lateWindow.length;

  assert.ok(
    peakGuardAcc >= 55,
    `Expected Guard Eavesdropper to crack static protocol (peak >= 55%), got ${peakGuardAcc}%`,
  );
  assert.ok(
    avgLateGuardAcc < peakGuardAcc - 18,
    `Expected Emergent Encryption to crash Guard accuracy (peak ${peakGuardAcc}% -> late ${avgLateGuardAcc.toFixed(1)}%)`,
  );
  assert.ok(
    avgLateWinRate >= 45,
    `Expected Team Win Rate to recover strongly under encryption (>= 45%), got ${avgLateWinRate.toFixed(1)}%`,
  );

  // Verify Bayesian Guard belief map stays normalized to ~1.0
  marl.startEpisode(env);
  marl.stepEnvironment(env);
  const beliefSum = marl.guardBrain.belief.reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(beliefSum - 1.0) < 1e-4, `Guard belief must sum to 1.0, got ${beliefSum}`);

  // Verify heatmap dimensions match vocabSize x 7
  const hm = marl.getSymbolSituationHeatmap();
  assert.equal(hm.counts.length, 10);
  assert.equal(hm.counts[0].length, 7);
});
