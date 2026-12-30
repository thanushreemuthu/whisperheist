import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BarChart3,
  Eye,
  EyeOff,
  FastForward,
  Pause,
  Play,
  SkipForward,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { MarlEngine } from './ai/marlEngine';
import { foleyAudio } from './audio/foleyAudio';
import { AblationPanel } from './components/AblationPanel';
import { AnalyticsDrawer } from './components/AnalyticsDrawer';
import { StatusModal } from './components/StatusModal';
import { SymbolGlyph } from './components/SymbolGlyph';
import { TitleOverlay } from './components/TitleOverlay';
import { getSymbolDef } from './engine/symbols';
import {
  ACTION_DOWN,
  ACTION_LEFT,
  ACTION_NAMES,
  ACTION_RIGHT,
  ACTION_STAY,
  ACTION_UP,
  Action,
  CommsTapeEntry,
  CurriculumStage,
  EpisodeMetricPoint,
  EpisodeOutcome,
  GridSize,
  PlayMode,
  START_TOKEN,
  VocabSize,
} from './engine/types';
import { WhisperHeistEnv } from './engine/WhisperHeistEnv';
import { VaultDiorama } from './scene/vaultScene';

type GamePhase = 'title' | 'playing' | 'paused' | 'gameover';
type SimSpeed = 1 | 5 | 20;

interface HudSnapshot {
  tick: number;
  maxSteps: number;
  hasLoot: boolean;
  latchedMsg: number;
  runnerBump: boolean;
  outcome: EpisodeOutcome;
  totalMessageCost: number;
  episodeCount: number;
  winRate: number;
  guardAccuracy: number;
  guardConfidence: number;
  mutualInfo: number;
  sparsity: number;
  topoSim: number;
  encryptionActive: boolean;
  history: EpisodeMetricPoint[];
  heatmap: { counts: number[][]; normalized: number[][]; totals: number[] };
}

function createInitialSim() {
  const env = new WhisperHeistEnv({
    gridSize: 7,
    stage: 3,
    vocabSize: 10,
    messageCost: 0.02,
    seed: 202612,
  });
  const marl = new MarlEngine(10, 0.02, 3, 7, 202612);
  // Warm up 12 quick headless episodes (<5ms) so Pip & Bramble speak a grounded language
  // and Clank is actively beginning to eavesdrop on first load.
  marl.trainBurstEpisodes(env, 12);
  return { env, marl };
}

export default function App() {
  // Check ?autostart=1 for automated & direct-entry workflows
  const autoStart =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('autostart') === '1';

  const simRef = useRef<{ env: WhisperHeistEnv; marl: MarlEngine } | null>(null);
  if (!simRef.current) {
    simRef.current = createInitialSim();
  }

  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const dioramaRef = useRef<VaultDiorama | null>(null);
  const tapeIdRef = useRef(1);
  const autoRestartTimeoutRef = useRef<number | null>(null);

  // Core UI & Game State
  const [gamePhase, setGamePhase] = useState<GamePhase>(autoStart ? 'playing' : 'title');
  const [mode, setMode] = useState<PlayMode>('spectate');
  const [stage, setStage] = useState<CurriculumStage>(3);
  const [gridSize, setGridSize] = useState<GridSize>(7);
  const [vocabSize, setVocabSize] = useState<VocabSize>(10);
  const [messageCost, setMessageCost] = useState<number>(0.02);

  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [speed, setSpeed] = useState<SimSpeed>(1);
  const [muted, setMuted] = useState<boolean>(false);
  const [showBelief, setShowBelief] = useState<boolean>(false);
  const [peekMap, setPeekMap] = useState<boolean>(false);
  const [analyticsOpen, setAnalyticsOpen] = useState<boolean>(false);
  const [commsTape, setCommsTape] = useState<CommsTapeEntry[]>([]);
  const [episodeBanner, setEpisodeBanner] = useState<string | null>(null);

  const buildHudSnapshot = useCallback((): HudSnapshot => {
    const { env, marl } = simRef.current!;
    const snap = env.getSnapshot();
    return {
      tick: snap.tick,
      maxSteps: snap.maxSteps,
      hasLoot: snap.hasLoot,
      latchedMsg: snap.latchedMsg,
      runnerBump: snap.runnerBump,
      outcome: snap.outcome,
      totalMessageCost: snap.totalMessageCost,
      episodeCount: marl.episodeCount,
      winRate: marl.currentWinRate,
      guardAccuracy: marl.currentGuardAccuracy,
      guardConfidence: marl.currentGuardConfidence,
      mutualInfo: marl.currentMutualInfo,
      sparsity: marl.currentSparsity,
      topoSim: marl.currentTopoSim,
      encryptionActive: marl.encryptionStrength >= 0.3,
      history: [...marl.history],
      heatmap: marl.getSymbolSituationHeatmap(),
    };
  }, []);

  const [hud, setHud] = useState<HudSnapshot>(() => buildHudSnapshot());

  // Mirror state machine to document.body.dataset.state
  useEffect(() => {
    document.body.dataset.state = gamePhase;
  }, [gamePhase]);

  // Keep refs for event handlers so WebGL canvas & listeners never tear down
  const stateRef = useRef({
    gamePhase,
    mode,
    isPlaying,
    speed,
    showBelief,
    peekMap,
    vocabSize,
  });
  stateRef.current = { gamePhase, mode, isPlaying, speed, showBelief, peekMap, vocabSize };

  // Mount Three.js VaultDiorama ONCE
  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    const diorama = new VaultDiorama(mount);
    dioramaRef.current = diorama;

    const { env, marl } = simRef.current!;
    diorama.loadSnapshot(env.getSnapshot(), true);
    diorama.setTitleCameraMode(!autoStart);
    diorama.setGuardBeliefGrid(marl.guardBrain.belief, false, marl.currentGuardConfidence);

    return () => {
      if (autoRestartTimeoutRef.current !== null) {
        clearTimeout(autoRestartTimeoutRef.current);
      }
      diorama.dispose();
      dioramaRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync diorama camera / fog / belief overlay flags
  useEffect(() => {
    const diorama = dioramaRef.current;
    if (!diorama || !simRef.current) return;
    diorama.setTitleCameraMode(gamePhase === 'title');
    diorama.setBlindFogMode(gamePhase === 'playing' && mode === 'runner' && !peekMap);
    diorama.setGuardBeliefGrid(
      simRef.current.marl.guardBrain.belief,
      showBelief,
      simRef.current.marl.currentGuardConfidence,
    );
  }, [gamePhase, mode, peekMap, showBelief]);

  const syncAfterReset = useCallback(
    (snapActors = true) => {
      const { env, marl } = simRef.current!;
      const snap = env.getSnapshot();
      dioramaRef.current?.loadSnapshot(snap, snapActors);
      dioramaRef.current?.setGuardBeliefGrid(
        marl.guardBrain.belief,
        stateRef.current.showBelief,
        marl.currentGuardConfidence,
      );
      setCommsTape([]);
      setEpisodeBanner(null);
      setHud(buildHudSnapshot());
    },
    [buildHudSnapshot],
  );

  // Execute one single simulation tick (AI or Human override)
  const runSingleTick = useCallback(
    (opts?: { humanRunnerAction?: Action; humanPlannerToken?: number; silentAudio?: boolean }) => {
      const { env, marl } = simRef.current!;
      if (env.outcome !== 'ongoing') {
        env.reset();
        marl.startEpisode(env);
        syncAfterReset(true);
        return;
      }

      const { event, guardPredicted, guardCorrect, keyPhase } = marl.stepEnvironment(env, {
        humanRunnerAction: opts?.humanRunnerAction,
        humanPlannerToken: opts?.humanPlannerToken,
        explore: stateRef.current.mode === 'spectate' || stateRef.current.mode === 'ablation',
        trainOnline: true,
      });

      const snap = env.getSnapshot();
      const playAudio = !opts?.silentAudio && stateRef.current.speed === 1;

      if (playAudio) {
        if (event.runnerBump) {
          foleyAudio.playWallBump();
        } else if (
          event.runnerPrev.x !== event.runnerNext.x ||
          event.runnerPrev.y !== event.runnerNext.y
        ) {
          foleyAudio.playFootstep();
        }
        foleyAudio.playTelegraphToken(event.emittedMsg);
        if (event.lasersToggled) foleyAudio.playLaserToggle();
        if (event.justCollectedLoot) foleyAudio.playLootPickup();
        if (event.outcome === 'extracted') foleyAudio.playExitVictory();
        else if (event.outcome === 'captured' || event.outcome === 'laser' || event.outcome === 'timeout') {
          foleyAudio.playDefeat();
        }
      }

      dioramaRef.current?.playStepEvent(event, snap);
      dioramaRef.current?.setGuardBeliefGrid(
        marl.guardBrain.belief,
        stateRef.current.showBelief,
        marl.currentGuardConfidence,
      );

      setCommsTape((prev) => {
        const entry: CommsTapeEntry = {
          id: tapeIdRef.current++,
          tick: event.tick,
          token: event.emittedMsg,
          hasLoot: event.hasLoot,
          runnerAction: event.runnerAction,
          guardPredicted,
          guardCorrect,
          keyPhase,
        };
        const next = [...prev, entry];
        return next.length > 8 ? next.slice(next.length - 8) : next;
      });

      setHud(buildHudSnapshot());

      // Handle Episode Termination
      if (event.outcome !== 'ongoing') {
        const currentMode = stateRef.current.mode;
        if (currentMode === 'runner' || currentMode === 'planner') {
          setGamePhase('gameover');
        } else {
          const label =
            event.outcome === 'extracted'
              ? `Extracted in ${event.tick} ticks`
              : event.outcome === 'captured'
                ? 'Intercepted by Clank'
                : event.outcome === 'laser'
                  ? 'Tripped Vault Laser'
                  : 'Vault Lockdown';
          setEpisodeBanner(label);

          if (autoRestartTimeoutRef.current !== null) {
            clearTimeout(autoRestartTimeoutRef.current);
          }
          const delayMs = stateRef.current.speed === 20 ? 140 : stateRef.current.speed === 5 ? 380 : 1050;
          autoRestartTimeoutRef.current = window.setTimeout(() => {
            if (stateRef.current.gamePhase !== 'playing') return;
            if (stateRef.current.mode === 'runner' || stateRef.current.mode === 'planner') return;
            env.reset();
            marl.startEpisode(env);
            syncAfterReset(true);
          }, delayMs);
        }
      }
    },
    [buildHudSnapshot, syncAfterReset],
  );

  // Automatic Simulation Ticker (Active in AI Spectate & Ablations when playing)
  useEffect(() => {
    if (gamePhase !== 'playing') return;
    if (!isPlaying) return;
    if (mode === 'runner' || mode === 'planner') return;

    const intervalMs = speed === 20 ? 45 : speed === 5 ? 160 : 620;
    const timer = window.setInterval(() => {
      const { env } = simRef.current!;
      if (env.outcome === 'ongoing') {
        runSingleTick({ silentAudio: speed > 1 });
      }
    }, intervalMs);

    return () => clearInterval(timer);
  }, [gamePhase, isPlaying, mode, speed, runSingleTick]);

  // Handlers
  const handleStartFromTitle = useCallback(
    (startMode: 'spectate' | 'runner' = 'spectate') => {
      foleyAudio.unlock();
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      setMode(startMode);
      setPeekMap(false);
      setIsPlaying(startMode === 'spectate');
      setGamePhase('playing');

      const { env, marl } = simRef.current!;
      env.reset(env.map);
      marl.startEpisode(env);
      syncAfterReset(true);
    },
    [syncAfterReset],
  );

  const handleModeSwitch = useCallback(
    (nextMode: PlayMode) => {
      foleyAudio.unlock();
      if (autoRestartTimeoutRef.current !== null) {
        clearTimeout(autoRestartTimeoutRef.current);
      }
      setMode(nextMode);
      setPeekMap(false);
      setGamePhase('playing');
      setIsPlaying(nextMode === 'spectate' || nextMode === 'ablation');

      dioramaRef.current?.setBlindFogMode(nextMode === 'runner');
      const { env, marl } = simRef.current!;
      env.reset(env.map);
      marl.startEpisode(env);
      syncAfterReset(true);
    },
    [syncAfterReset],
  );

  const handleStageChange = useCallback(
    (nextStage: CurriculumStage) => {
      foleyAudio.unlock();
      setStage(nextStage);
      const { env, marl } = simRef.current!;
      env.updateConfig({ stage: nextStage }, false);
      marl.reconfigure(vocabSize, messageCost, nextStage, gridSize, false);
      marl.startEpisode(env);
      syncAfterReset(true);
    },
    [gridSize, messageCost, syncAfterReset, vocabSize],
  );

  const handleMessageCostChange = useCallback(
    (cost: number) => {
      setMessageCost(cost);
      const { env, marl } = simRef.current!;
      env.updateConfig({ messageCost: cost }, false);
      marl.reconfigure(vocabSize, cost, stage, gridSize, false);
      marl.startEpisode(env);
      syncAfterReset(true);
    },
    [gridSize, stage, syncAfterReset, vocabSize],
  );

  const handleVocabChange = useCallback(
    (nextV: VocabSize) => {
      setVocabSize(nextV);
      const { env, marl } = simRef.current!;
      env.updateConfig({ vocabSize: nextV }, false);
      marl.reconfigure(nextV, messageCost, stage, gridSize, true);
      marl.trainBurstEpisodes(env, 12);
      syncAfterReset(true);
    },
    [gridSize, messageCost, stage, syncAfterReset],
  );

  const handleGridSizeChange = useCallback(
    (nextG: GridSize) => {
      setGridSize(nextG);
      const { env, marl } = simRef.current!;
      env.updateConfig({ gridSize: nextG }, true);
      marl.reconfigure(vocabSize, messageCost, stage, nextG, false);
      marl.startEpisode(env);
      syncAfterReset(true);
    },
    [messageCost, stage, syncAfterReset, vocabSize],
  );

  const handleNewVault = useCallback(() => {
    foleyAudio.unlock();
    if (autoRestartTimeoutRef.current !== null) {
      clearTimeout(autoRestartTimeoutRef.current);
    }
    const { env, marl } = simRef.current!;
    env.reset();
    marl.startEpisode(env);
    setGamePhase('playing');
    syncAfterReset(true);
  }, [syncAfterReset]);

  const handleResetTraining = useCallback(() => {
    const { env, marl } = simRef.current!;
    marl.reconfigure(vocabSize, messageCost, stage, gridSize, true);
    env.reset();
    marl.startEpisode(env);
    syncAfterReset(true);
  }, [gridSize, messageCost, stage, syncAfterReset, vocabSize]);

  const handleTrainBurst = useCallback(() => {
    foleyAudio.unlock();
    const { env, marl } = simRef.current!;
    marl.trainBurstEpisodes(env, 50);
    setAnalyticsOpen(true);
    syncAfterReset(true);
  }, [syncAfterReset]);

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      foleyAudio.setMuted(next);
      return next;
    });
  }, []);

  // Global Keyboard Listeners (Title Start, Pause, Blind Runner WASD/Arrows/Space, Planner 0-9)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }

      const cur = stateRef.current;

      // Title screen Start handshake: Enter or Space
      if (cur.gamePhase === 'title') {
        if (e.code === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          handleStartFromTitle('spectate');
        }
        return;
      }

      // Pause toggle via Escape or P
      if (e.code === 'Escape' || e.key === 'p' || e.key === 'P') {
        e.preventDefault();
        setGamePhase((prev) => (prev === 'playing' ? 'paused' : prev === 'paused' ? 'playing' : prev));
        return;
      }

      // Mute toggle via M
      if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        handleToggleMute();
        return;
      }

      if (cur.gamePhase !== 'playing') return;

      // Human Blind Runner controls: WASD / Arrows + Space (STAY)
      if (cur.mode === 'runner') {
        let act: Action | null = null;
        if (e.code === 'KeyW' || e.code === 'ArrowUp') act = ACTION_UP;
        else if (e.code === 'KeyS' || e.code === 'ArrowDown') act = ACTION_DOWN;
        else if (e.code === 'KeyA' || e.code === 'ArrowLeft') act = ACTION_LEFT;
        else if (e.code === 'KeyD' || e.code === 'ArrowRight') act = ACTION_RIGHT;
        else if (e.code === 'Space') act = ACTION_STAY;

        if (act !== null) {
          e.preventDefault();
          foleyAudio.unlock();
          runSingleTick({ humanRunnerAction: act });
        }
        return;
      }

      // Human Planner controls: keys 0..9 (and A/B if V=12)
      if (cur.mode === 'planner') {
        let tok: number | null = null;
        if (e.key >= '0' && e.key <= '9') {
          tok = parseInt(e.key, 10);
        } else if (e.key === 'a' || e.key === 'A') {
          tok = 10;
        } else if (e.key === 'b' || e.key === 'B') {
          tok = 11;
        }
        if (tok !== null && tok < cur.vocabSize) {
          e.preventDefault();
          foleyAudio.unlock();
          runSingleTick({ humanPlannerToken: tok });
        }
        return;
      }

      // Spectate / Ablations: Space steps once when paused
      if (e.code === 'Space') {
        e.preventDefault();
        foleyAudio.unlock();
        setIsPlaying(false);
        runSingleTick();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleStartFromTitle, handleToggleMute, runSingleTick]);

  const incomingSym = getSymbolDef(hud.latchedMsg === START_TOKEN ? 0 : hud.latchedMsg);

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#1E1916]">
      {/* Isolated Full-Viewport 3D Clay Diorama Canvas Mount */}
      <div
        ref={canvasMountRef}
        data-testid="vault-canvas"
        className="absolute inset-0 w-full h-full"
      />

      {/* Title Screen Overlay */}
      {gamePhase === 'title' && <TitleOverlay onStart={handleStartFromTitle} />}

      {/* Active Gameplay / Lab Editorial HUD */}
      {gamePhase !== 'title' && (
        <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between p-3">
          {/* TOP STRIP: Minimal Title, Mode Switcher, Stage Selector, Play/Step/Train Controls */}
          <div className="pointer-events-auto mx-auto w-full max-w-[1380px] parchment-card rounded-xl px-3.5 py-2 flex flex-wrap items-center justify-between gap-2.5">
            {/* Brand Title + Quiet Mode Switcher */}
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setGamePhase('title')}
                className="font-display text-lg font-semibold text-[#262320] tracking-tight whitespace-nowrap shrink-0 hover:text-[#B25337] transition-colors cursor-pointer"
              >
                Whisper Heist
              </button>

              <div className="h-4 w-px bg-[#D8CFC0] hidden sm:block" aria-hidden="true" />

              <div
                role="tablist"
                aria-label="Play Mode"
                className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#EAE0CF]"
              >
                {(
                  [
                    { id: 'spectate', label: 'AI Spectate' },
                    { id: 'runner', label: 'Blind Runner' },
                    { id: 'planner', label: 'Planner' },
                    { id: 'ablation', label: 'Ablations' },
                  ] as const
                ).map((item) => {
                  const active = mode === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={(e) => {
                        e.currentTarget.blur();
                        handleModeSwitch(item.id);
                      }}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'bg-[#262320] text-[#F6F1E7]'
                          : 'text-[#4F473F] hover:text-[#262320]'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Curriculum Stage Selector */}
            <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#EAE0CF]">
              {([1, 2, 3] as CurriculumStage[]).map((st) => {
                const active = stage === st;
                const label = st === 1 ? 'Stg 1: Solo' : st === 2 ? 'Stg 2: Probe' : 'Stg 3: Cipher';
                return (
                  <button
                    key={st}
                    type="button"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      handleStageChange(st);
                    }}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-[#C86446] text-[#FBF7F0]'
                        : 'text-[#4F473F] hover:text-[#262320]'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>

            {/* Step / Play / Speed / Train +50 / Analytics / Mute */}
            <div className="flex items-center gap-1.5">
              {(mode === 'spectate' || mode === 'ablation') && (
                <>
                  <button
                    type="button"
                    tabIndex={-1}
                    aria-label={isPlaying ? 'Pause simulation' : 'Play simulation'}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      foleyAudio.unlock();
                      setIsPlaying((p) => !p);
                    }}
                    className="p-1.5 rounded-lg bg-[#EAE0CF] text-[#262320] hover:bg-[#DFD2BC] transition-colors cursor-pointer"
                  >
                    {isPlaying ? <Pause size={15} /> : <Play size={15} />}
                  </button>

                  <button
                    type="button"
                    tabIndex={-1}
                    aria-label="Step one tick"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      foleyAudio.unlock();
                      setIsPlaying(false);
                      runSingleTick();
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-[#EAE0CF] text-[#262320] hover:bg-[#DFD2BC] text-xs font-medium flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <SkipForward size={13} />
                    Step
                  </button>

                  <button
                    type="button"
                    tabIndex={-1}
                    aria-label={`Simulation speed ${speed}x`}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      setSpeed((s) => (s === 1 ? 5 : s === 5 ? 20 : 1));
                    }}
                    className="px-2 py-1.5 rounded-lg bg-[#EAE0CF] text-[#262320] hover:bg-[#DFD2BC] text-xs font-mono-tabular font-medium flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <FastForward size={13} />
                    {speed}x
                  </button>
                </>
              )}

              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  handleTrainBurst();
                }}
                className="px-2.5 py-1.5 rounded-lg bg-[#262320] text-[#F6F1E7] hover:bg-[#3A3530] text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Sparkles size={13} />
                Train +50
              </button>

              <button
                type="button"
                tabIndex={-1}
                aria-expanded={analyticsOpen}
                onClick={(e) => {
                  e.currentTarget.blur();
                  setAnalyticsOpen((o) => !o);
                }}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  analyticsOpen
                    ? 'bg-[#3A506B] text-[#F6F1E7]'
                    : 'bg-[#EAE0CF] text-[#262320] hover:bg-[#DFD2BC]'
                }`}
              >
                <BarChart3 size={13} />
                Analytics
              </button>

              <button
                type="button"
                tabIndex={-1}
                aria-label={muted ? 'Unmute foley audio' : 'Mute foley audio'}
                onClick={(e) => {
                  e.currentTarget.blur();
                  handleToggleMute();
                }}
                className="p-1.5 rounded-lg bg-[#EAE0CF] text-[#262320] hover:bg-[#DFD2BC] transition-colors cursor-pointer"
              >
                {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
              </button>
            </div>
          </div>

          {/* Non-blocking Episode Outcome Toast in Spectate Mode */}
          {episodeBanner && (mode === 'spectate' || mode === 'ablation') && (
            <div className="pointer-events-none mx-auto mt-2">
              <div className="parchment-card rounded-lg px-4 py-1.5 text-xs font-medium text-[#262320]">
                {episodeBanner}
              </div>
            </div>
          )}

          {/* Mid-Viewport Left Panel ONLY when Ablations Mode is active */}
          {mode === 'ablation' && (
            <AblationPanel
              messageCost={messageCost}
              vocabSize={vocabSize}
              stage={stage}
              gridSize={gridSize}
              onChangeMessageCost={handleMessageCostChange}
              onChangeVocabSize={handleVocabChange}
              onChangeStage={handleStageChange}
              onChangeGridSize={handleGridSizeChange}
              onNewVault={handleNewVault}
              onResetTraining={handleResetTraining}
            />
          )}

          {/* Collapsible Right-Side Research Analytics Drawer */}
          <AnalyticsDrawer
            open={analyticsOpen}
            onClose={() => setAnalyticsOpen(false)}
            history={hud.history}
            episodeCount={hud.episodeCount}
            winRate={hud.winRate}
            guardAccuracy={hud.guardAccuracy}
            mutualInfo={hud.mutualInfo}
            sparsity={hud.sparsity}
            topoSim={hud.topoSim}
            encryptionActive={hud.encryptionActive}
            vocabSize={vocabSize}
            heatmap={hud.heatmap}
            onTrainBurst={handleTrainBurst}
          />

          {/* BOTTOM COMMS TAPE & INTERACTIVE PLAY CONTROLS */}
          <div className="pointer-events-auto mx-auto w-full max-w-[940px] flex flex-col items-center gap-2">
            {/* Mode-Specific Interactive Bar: Blind Runner D-Pad + Seal Readout OR Planner Stamp Bar */}
            {mode === 'runner' && (
              <div className="parchment-card rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-4 w-full">
                {/* Incoming Radio Seal from Pip */}
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-full bg-[#EFE3CC] border-2 border-[#C86446] flex items-center justify-center shrink-0">
                    <SymbolGlyph
                      token={hud.latchedMsg === START_TOKEN ? 0 : hud.latchedMsg}
                      size={26}
                    />
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-[#262320]">
                      {hud.latchedMsg === START_TOKEN
                        ? 'Awaiting Pip’s First Seal'
                        : `Pip Sent: ${incomingSym.name}`}
                    </div>
                    <div className="text-[11px] text-[#655C53] font-mono-tabular">
                      {hud.runnerBump ? 'Wall Bump Felt!' : 'Listen & step via WASD / Arrows'}
                      {' · '}
                      {hud.hasLoot ? 'Satchel: Relic Inside' : 'Satchel: Empty'}
                    </div>
                  </div>
                </div>

                {/* Tactile Directional Controls + Peek Map */}
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-label="Move Up"
                    onClick={() => {
                      foleyAudio.unlock();
                      runSingleTick({ humanRunnerAction: ACTION_UP });
                    }}
                    className="p-2 rounded-lg bg-[#EAE0CF] hover:bg-[#DFD2BC] text-[#262320] cursor-pointer"
                  >
                    <ArrowUp size={15} />
                  </button>
                  <button
                    type="button"
                    aria-label="Move Left"
                    onClick={() => {
                      foleyAudio.unlock();
                      runSingleTick({ humanRunnerAction: ACTION_LEFT });
                    }}
                    className="p-2 rounded-lg bg-[#EAE0CF] hover:bg-[#DFD2BC] text-[#262320] cursor-pointer"
                  >
                    <ArrowLeft size={15} />
                  </button>
                  <button
                    type="button"
                    aria-label="Move Down"
                    onClick={() => {
                      foleyAudio.unlock();
                      runSingleTick({ humanRunnerAction: ACTION_DOWN });
                    }}
                    className="p-2 rounded-lg bg-[#EAE0CF] hover:bg-[#DFD2BC] text-[#262320] cursor-pointer"
                  >
                    <ArrowDown size={15} />
                  </button>
                  <button
                    type="button"
                    aria-label="Move Right"
                    onClick={() => {
                      foleyAudio.unlock();
                      runSingleTick({ humanRunnerAction: ACTION_RIGHT });
                    }}
                    className="p-2 rounded-lg bg-[#EAE0CF] hover:bg-[#DFD2BC] text-[#262320] cursor-pointer"
                  >
                    <ArrowRight size={15} />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      foleyAudio.unlock();
                      runSingleTick({ humanRunnerAction: ACTION_STAY });
                    }}
                    className="px-3 py-2 rounded-lg bg-[#262320] text-[#F6F1E7] text-xs font-medium hover:bg-[#3A3530] cursor-pointer whitespace-nowrap"
                  >
                    Stay
                  </button>
                  <button
                    type="button"
                    onClick={() => setPeekMap((p) => !p)}
                    className={`px-3 py-2 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                      peekMap
                        ? 'bg-[#C86446] text-[#FBF7F0]'
                        : 'bg-[#EAE0CF] text-[#262320] hover:bg-[#DFD2BC]'
                    }`}
                  >
                    {peekMap ? <EyeOff size={14} /> : <Eye size={14} />}
                    {peekMap ? 'Hide Map' : 'Peek Map'}
                  </button>
                </div>
              </div>
            )}

            {mode === 'planner' && (
              <div className="parchment-card rounded-xl px-4 py-2.5 w-fit max-w-full">
                <div className="flex items-center justify-between gap-6 mb-2">
                  <span className="text-xs font-semibold text-[#262320]">
                    Stamp Clay Radio Seal (Keys 0–{vocabSize <= 10 ? vocabSize - 1 : '9/A/B'})
                  </span>
                  <span className="text-[11px] font-mono-tabular text-[#655C53]">
                    1-tick radio lag · Silence costs 0.00
                  </span>
                </div>
                <div className="flex items-center justify-center gap-1.5 overflow-x-auto pb-0.5">
                  {Array.from({ length: vocabSize }, (_, tok) => {
                    const sym = getSymbolDef(tok);
                    return (
                      <button
                        key={tok}
                        type="button"
                        onClick={() => {
                          foleyAudio.unlock();
                          runSingleTick({ humanPlannerToken: tok });
                        }}
                        className="flex flex-col items-center justify-center w-[66px] px-2 py-1.5 rounded-lg bg-[#EFE6D6] border border-[#D4C7B2] hover:bg-[#E5D5BC] hover:border-[#B69F7D] transition-colors cursor-pointer shrink-0"
                        title={`Transmit ${sym.name} (${sym.shortCode})`}
                      >
                        <SymbolGlyph token={tok} size={20} />
                        <span className="text-[10px] font-medium text-[#262320] mt-0.5 leading-none">
                          {sym.name}
                        </span>
                        <span className="text-[9.5px] font-mono-tabular text-[#756A5E]">
                          [{sym.shortCode}]
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Tactile Scrolling Paper-Tape Comms Ribbon */}
            <div className="parchment-card rounded-xl px-3.5 py-2 w-full flex flex-wrap items-center justify-between gap-3">
              {/* Last 8 Transmitted Carved Clay Stamps */}
              <div className="flex items-center gap-2 overflow-x-auto">
                <span className="text-[11px] font-medium text-[#655C53] whitespace-nowrap shrink-0">
                  Comms Tape
                </span>
                <div className="flex items-center gap-1.5">
                  {commsTape.length === 0 ? (
                    <span className="text-xs text-[#7B7166] italic font-mono-tabular">
                      Awaiting transmission...
                    </span>
                  ) : (
                    commsTape.map((entry, idx) => {
                      const sym = getSymbolDef(entry.token);
                      const isLatest = idx === commsTape.length - 1;
                      return (
                        <div
                          key={entry.id}
                          title={`Tick ${entry.tick}: ${sym.name} · Bramble ${ACTION_NAMES[entry.runnerAction]}${
                            entry.guardPredicted !== null
                              ? ` · Clank guessed ${ACTION_NAMES[entry.guardPredicted]}`
                              : ''
                          }`}
                          className={`flex items-center gap-1 px-2 py-1 rounded-md border font-mono-tabular text-[10.5px] shrink-0 ${
                            isLatest
                              ? 'bg-[#F0E1C6] border-[#C86446] text-[#262320]'
                              : 'bg-[#EFE7D8] border-[#DBD1BF] text-[#5B5249]'
                          }`}
                        >
                          <SymbolGlyph token={entry.token} size={15} />
                          <span>t{entry.tick}</span>
                          {stage >= 2 && entry.guardCorrect !== null && (
                            <span
                              className={
                                entry.guardCorrect
                                  ? 'text-[#B84A35] font-semibold'
                                  : 'text-[#4B7354] font-semibold'
                              }
                            >
                              {entry.guardCorrect ? '!' : '·'}
                            </span>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Clean Unboxed Telemetry Metadata + Guard Belief Toggle */}
              <div className="flex items-center gap-3 text-xs font-mono-tabular text-[#4B443D] shrink-0">
                <span>
                  Tick <strong className="text-[#262320]">{hud.tick}/{hud.maxSteps}</strong>
                </span>
                <span aria-hidden="true" className="text-[#B8AC9B]">·</span>
                <span>
                  Relic:{' '}
                  <strong className={hud.hasLoot ? 'text-[#A66B1B]' : 'text-[#262320]'}>
                    {hud.hasLoot ? 'Carried' : 'Vaulted'}
                  </strong>
                </span>
                <span aria-hidden="true" className="text-[#B8AC9B]">·</span>
                <span>
                  Cost <strong className="text-[#262320]">{hud.totalMessageCost.toFixed(2)}</strong>
                </span>
                {stage >= 2 && (
                  <>
                    <span aria-hidden="true" className="text-[#B8AC9B]">·</span>
                    <button
                      type="button"
                      aria-pressed={showBelief}
                      onClick={(e) => {
                        e.currentTarget.blur();
                        setShowBelief((b) => !b);
                      }}
                      className={`px-2.5 py-1 rounded-md text-xs font-sans font-medium transition-colors whitespace-nowrap cursor-pointer ${
                        showBelief
                          ? 'bg-[#3A506B] text-[#F6F1E7]'
                          : 'bg-[#EAE0CF] text-[#262320] hover:bg-[#DFD2BC]'
                      }`}
                    >
                      Guard Belief {showBelief ? 'On' : 'Off'}
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Unified Pause / Victory / Defeat Modal */}
      {(gamePhase === 'paused' || gamePhase === 'gameover') && (
        <StatusModal
          kind={gamePhase}
          outcome={hud.outcome}
          tick={hud.tick}
          maxSteps={hud.maxSteps}
          hasLoot={hud.hasLoot}
          totalMessageCost={hud.totalMessageCost}
          guardAccuracy={hud.guardAccuracy}
          onResume={() => setGamePhase('playing')}
          onPlayAgain={() => {
            const { env, marl } = simRef.current!;
            env.reset(env.map);
            marl.startEpisode(env);
            setGamePhase('playing');
            syncAfterReset(true);
          }}
          onNewVault={handleNewVault}
          onReturnTitle={() => setGamePhase('title')}
        />
      )}
    </div>
  );
}
