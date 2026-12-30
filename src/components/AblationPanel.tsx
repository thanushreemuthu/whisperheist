import React from 'react';
import { RefreshCw, RotateCcw } from 'lucide-react';
import { CurriculumStage, GridSize, VocabSize } from '../engine/types';

interface AblationPanelProps {
  messageCost: number;
  vocabSize: VocabSize;
  stage: CurriculumStage;
  gridSize: GridSize;
  onChangeMessageCost: (cost: number) => void;
  onChangeVocabSize: (v: VocabSize) => void;
  onChangeStage: (s: CurriculumStage) => void;
  onChangeGridSize: (g: GridSize) => void;
  onNewVault: () => void;
  onResetTraining: () => void;
}

const MSG_COSTS = [0.0, 0.02, 0.05];
const VOCAB_SIZES: VocabSize[] = [5, 8, 10, 12];
const GRID_SIZES: GridSize[] = [7, 9, 11];
const STAGES: { id: CurriculumStage; label: string; detail: string }[] = [
  { id: 1, label: 'Stage 1', detail: 'No Guard' },
  { id: 2, label: 'Stage 2', detail: 'Patrol + Probe' },
  { id: 3, label: 'Stage 3', detail: 'Adaptive + Cipher' },
];

export const AblationPanel: React.FC<AblationPanelProps> = ({
  messageCost,
  vocabSize,
  stage,
  gridSize,
  onChangeMessageCost,
  onChangeVocabSize,
  onChangeStage,
  onChangeGridSize,
  onNewVault,
  onResetTraining,
}) => {
  return (
    <section
      aria-label="Ablation Sandbox Controls"
      className="pointer-events-auto fixed top-[64px] left-4 z-20 w-[308px] parchment-card rounded-xl p-4 space-y-4"
    >
      <div className="border-b border-[#D8CFC0] pb-2.5">
        <h2 className="font-display text-base font-semibold text-[#262320]">
          Ablation Sandbox
        </h2>
        <p className="text-xs text-[#655C53] mt-0.5">
          Perturb channel constraints live to observe language compression and encryption.
        </p>
      </div>

      {/* Message Cost */}
      <div>
        <div className="flex items-center justify-between text-xs mb-1.5">
          <span className="font-medium text-[#262320]">Message Cost</span>
          <span className="font-mono-tabular text-[#655C53]">
            -{messageCost.toFixed(2)} / token
          </span>
        </div>
        <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#EAE0CF]">
          {MSG_COSTS.map((c) => {
            const active = Math.abs(messageCost - c) < 0.001;
            return (
              <button
                key={c}
                type="button"
                onClick={() => onChangeMessageCost(c)}
                className={`py-1.5 text-xs font-mono-tabular font-medium rounded-md transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#262320] text-[#F6F1E7]'
                    : 'text-[#4F473F] hover:text-[#262320]'
                }`}
              >
                {c.toFixed(2)}
              </button>
            );
          })}
        </div>
      </div>

      {/* Vocabulary Size */}
      <div>
        <div className="flex items-center justify-between text-xs mb-1.5">
          <span className="font-medium text-[#262320]">Vocabulary Size (V)</span>
          <span className="font-mono-tabular text-[#655C53]">
            1 Silence + {vocabSize - 1} Seals
          </span>
        </div>
        <div className="grid grid-cols-4 gap-1 p-1 rounded-lg bg-[#EAE0CF]">
          {VOCAB_SIZES.map((v) => {
            const active = vocabSize === v;
            return (
              <button
                key={v}
                type="button"
                onClick={() => onChangeVocabSize(v)}
                className={`py-1.5 text-xs font-mono-tabular font-medium rounded-md transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#262320] text-[#F6F1E7]'
                    : 'text-[#4F473F] hover:text-[#262320]'
                }`}
              >
                {v}
              </button>
            );
          })}
        </div>
      </div>

      {/* Curriculum Stage */}
      <div>
        <div className="text-xs font-medium text-[#262320] mb-1.5">
          Curriculum Stage
        </div>
        <div className="space-y-1">
          {STAGES.map((st) => {
            const active = stage === st.id;
            return (
              <button
                key={st.id}
                type="button"
                onClick={() => onChangeStage(st.id)}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#262320] text-[#F6F1E7]'
                    : 'bg-[#EAE0CF] text-[#3E3831] hover:bg-[#E1D5C0]'
                }`}
              >
                <span className="font-medium">{st.label}</span>
                <span className={active ? 'text-[#D6C9B8]' : 'text-[#655C53]'}>
                  {st.detail}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Grid Size */}
      <div>
        <div className="flex items-center justify-between text-xs mb-1.5">
          <span className="font-medium text-[#262320]">Vault Grid Size</span>
          <span className="font-mono-tabular text-[#655C53]">
            Max {gridSize * 5} ticks
          </span>
        </div>
        <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#EAE0CF]">
          {GRID_SIZES.map((g) => {
            const active = gridSize === g;
            return (
              <button
                key={g}
                type="button"
                onClick={() => onChangeGridSize(g)}
                className={`py-1.5 text-xs font-mono-tabular font-medium rounded-md transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#262320] text-[#F6F1E7]'
                    : 'text-[#4F473F] hover:text-[#262320]'
                }`}
              >
                {g}×{g}
              </button>
            );
          })}
        </div>
      </div>

      {/* Actions */}
      <div className="pt-1 flex items-center gap-2">
        <button
          type="button"
          onClick={onNewVault}
          className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-medium bg-[#E8DEC9] text-[#262320] hover:bg-[#DDD0B6] transition-colors cursor-pointer"
        >
          <RefreshCw size={13} />
          New Vault
        </button>
        <button
          type="button"
          onClick={onResetTraining}
          className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-medium bg-[#C86446] text-[#FBF7F0] hover:bg-[#B25337] transition-colors cursor-pointer"
        >
          <RotateCcw size={13} />
          Reset MARL
        </button>
      </div>
    </section>
  );
};
