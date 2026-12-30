import React from 'react';

interface TitleOverlayProps {
  onStart: (mode?: 'spectate' | 'runner') => void;
}

/**
 * Handcrafted wax-seal crest title lockup anchored in the left negative space
 * over the live rotating 3D stop-motion clay diorama.
 */
export const TitleOverlay: React.FC<TitleOverlayProps> = ({ onStart }) => {
  return (
    <div className="pointer-events-none fixed inset-0 z-30 flex flex-col justify-between p-6 md:p-10">
      {/* Upper-Left Wax-Seal Crest + Editorial Title Lockup */}
      <div className="pointer-events-auto max-w-[380px] parchment-card rounded-2xl p-6">
        <div className="flex items-center gap-3.5 mb-4">
          {/* Bespoke inline SVG carved clay wax-seal crest */}
          <svg
            width="48"
            height="48"
            viewBox="0 0 48 48"
            aria-hidden="true"
            className="shrink-0"
          >
            <path
              d="M24 3 C29 3, 33 5, 37 8 C41 11, 45 15, 45 21 C45 26, 43 31, 40 36 C37 40, 31 45, 25 45 C19 45, 13 43, 9 39 C5 35, 3 29, 3 23 C3 17, 6 12, 10 8 C14 5, 19 3, 24 3 Z"
              fill="#C86446"
              stroke="#8B3D26"
              strokeWidth="1.8"
            />
            <circle cx="24" cy="24" r="15.5" fill="none" stroke="#F6E5CE" strokeWidth="1.2" strokeDasharray="2.5 2" />
            {/* Carved owl-and-ear-horn cipher sigil */}
            <path
              d="M17 29 L17 22 A7 7 0 0 1 31 22 L31 29"
              fill="none"
              stroke="#FBF4E8"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
            <circle cx="24" cy="21" r="2.6" fill="#FBF4E8" />
            <line x1="14" y1="29.5" x2="34" y2="29.5" stroke="#FBF4E8" strokeWidth="2.2" strokeLinecap="round" />
          </svg>
          <div>
            <h1 className="font-display text-3xl font-semibold text-[#262320] tracking-tight leading-none">
              Whisper Heist
            </h1>
            <p className="text-xs text-[#655C53] mt-1.5">
              Emergent Language &amp; Encryption Diorama
            </p>
          </div>
        </div>

        <p className="text-sm text-[#4B443D] leading-relaxed mb-5">
          All-seeing <strong className="font-semibold text-[#262320]">Pip</strong> guides blind{' '}
          <strong className="font-semibold text-[#262320]">Bramble</strong> past periodic vault lasers
          using carved clay radio seals—while eavesdropping{' '}
          <strong className="font-semibold text-[#262320]">Clank</strong> decodes every signal,
          forcing stateful encryption to emerge.
        </p>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <button
            type="button"
            data-start="true"
            onClick={() => onStart('spectate')}
            className="flex-1 py-2.5 px-5 rounded-lg bg-[#262320] text-[#F6F1E7] text-sm font-medium hover:bg-[#3A3530] transition-colors cursor-pointer whitespace-nowrap"
          >
            Enter the Vault
          </button>
          <button
            type="button"
            onClick={() => onStart('runner')}
            className="py-2.5 px-4 rounded-lg bg-[#E9DFCD] text-[#262320] border border-[#D4C7B2] text-sm font-medium hover:bg-[#DFD2BC] transition-colors cursor-pointer whitespace-nowrap"
          >
            Play Blind Runner
          </button>
        </div>
      </div>

      {/* Bottom Safe-Margin Flat Control Hint */}
      <div className="flex justify-center">
        <p
          className="text-xs text-[#EFE5D5] tracking-wide font-mono-tabular"
          style={{ textShadow: '0 1px 6px rgba(16, 12, 9, 0.95), 0 0 12px rgba(16, 12, 9, 0.85)' }}
        >
          Drag to Orbit · Scroll to Zoom · WASD / Arrows Move · Space Stay · 0–9 Send Seal · P Pause
        </p>
      </div>
    </div>
  );
};
