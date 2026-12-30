import React from 'react';
import { EpisodeOutcome } from '../engine/types';

interface StatusModalProps {
  kind: 'paused' | 'gameover';
  outcome: EpisodeOutcome;
  tick: number;
  maxSteps: number;
  hasLoot: boolean;
  totalMessageCost: number;
  guardAccuracy: number;
  onResume: () => void;
  onPlayAgain: () => void;
  onNewVault: () => void;
  onReturnTitle: () => void;
}

export const StatusModal: React.FC<StatusModalProps> = ({
  kind,
  outcome,
  tick,
  maxSteps,
  hasLoot,
  totalMessageCost,
  guardAccuracy,
  onResume,
  onPlayAgain,
  onNewVault,
  onReturnTitle,
}) => {
  const isVictory = kind === 'gameover' && outcome === 'extracted';

  const title =
    kind === 'paused'
      ? 'Simulation Paused'
      : isVictory
        ? 'Relic Extracted'
        : outcome === 'captured'
          ? 'Intercepted by Clank'
          : outcome === 'laser'
            ? 'Tripped Vault Laser'
            : 'Vault Lockdown';

  const subtitle =
    kind === 'paused'
      ? 'The miniature vault is frozen on its workbench.'
      : isVictory
        ? 'Bramble decoded Pip’s seals, secured the golden relic, and slipped through the brass hatch.'
        : outcome === 'captured'
          ? 'Clank triangulated the radio transmissions and cornered Bramble in the corridor.'
          : outcome === 'laser'
            ? 'Bramble stepped into an active incandescent ruby-coral beam.'
            : 'Time expired before Bramble reached the unlocked submarine hatch.';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-[#14100D]/65 p-4"
    >
      <div className="parchment-card rounded-2xl w-full max-w-[400px] p-6 space-y-5">
        <div>
          <h2 className="font-display text-2xl font-semibold text-[#262320] leading-tight">
            {title}
          </h2>
          <p className="text-sm text-[#5C544B] mt-1.5 leading-relaxed">{subtitle}</p>
        </div>

        {/* 3 Tabular Stat Tiles */}
        <div className="grid grid-cols-3 divide-x divide-[#D8CFC0] border-y border-[#D8CFC0] py-3">
          <div className="pr-2">
            <div className="text-[11px] text-[#655C53]">Ticks</div>
            <div className="font-mono-tabular text-lg font-semibold text-[#262320]">
              {tick}/{maxSteps}
            </div>
          </div>
          <div className="px-3">
            <div className="text-[11px] text-[#655C53]">Relic</div>
            <div className="font-mono-tabular text-lg font-semibold text-[#262320]">
              {hasLoot ? 'Secured' : 'Vaulted'}
            </div>
          </div>
          <div className="pl-3">
            <div className="text-[11px] text-[#655C53]">
              {kind === 'paused' ? 'Guard Acc' : 'Msg Cost'}
            </div>
            <div className="font-mono-tabular text-lg font-semibold text-[#262320]">
              {kind === 'paused'
                ? `${Math.round(guardAccuracy)}%`
                : totalMessageCost.toFixed(2)}
            </div>
          </div>
        </div>

        {/* Primary Actions */}
        <div className="flex flex-wrap items-center gap-2.5">
          {kind === 'paused' ? (
            <button
              type="button"
              onClick={onResume}
              className="flex-1 py-2.5 px-4 rounded-lg bg-[#262320] text-[#F6F1E7] text-sm font-medium hover:bg-[#3A3530] transition-colors cursor-pointer"
            >
              Resume
            </button>
          ) : (
            <button
              type="button"
              data-start="true"
              onClick={onPlayAgain}
              className="flex-1 py-2.5 px-4 rounded-lg bg-[#C86446] text-[#FBF7F0] text-sm font-medium hover:bg-[#B25337] transition-colors cursor-pointer"
            >
              {isVictory ? 'Next Heist' : 'Try Again'}
            </button>
          )}
          <button
            type="button"
            onClick={onNewVault}
            className="py-2.5 px-4 rounded-lg bg-[#E9DFCD] text-[#262320] border border-[#D4C7B2] text-sm font-medium hover:bg-[#DFD2BC] transition-colors cursor-pointer"
          >
            New Vault
          </button>
          <button
            type="button"
            onClick={onReturnTitle}
            className="py-2.5 px-3 rounded-lg text-[#655C53] hover:text-[#262320] text-sm font-medium transition-colors cursor-pointer"
          >
            Title
          </button>
        </div>
      </div>
    </div>
  );
};
