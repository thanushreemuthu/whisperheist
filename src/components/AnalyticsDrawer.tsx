import React, { useState } from 'react';
import { X } from 'lucide-react';
import { getSymbolDef } from '../engine/symbols';
import {
  EpisodeMetricPoint,
  SITUATION_CATEGORIES,
  VocabSize,
} from '../engine/types';
import { SymbolGlyph } from './SymbolGlyph';

interface AnalyticsDrawerProps {
  open: boolean;
  onClose: () => void;
  history: EpisodeMetricPoint[];
  episodeCount: number;
  winRate: number;
  guardAccuracy: number;
  mutualInfo: number;
  sparsity: number;
  topoSim: number;
  encryptionActive: boolean;
  vocabSize: VocabSize;
  heatmap: {
    counts: number[][];
    normalized: number[][];
    totals: number[];
  };
  onTrainBurst: () => void;
}

const SHORT_SIT_LABELS: Record<string, string> = {
  UP: 'UP',
  DOWN: 'DN',
  LEFT: 'LT',
  RIGHT: 'RT',
  STAY: 'ST',
  'WAIT-LASER': 'LSR',
  'POST-LOOT': 'LOOT',
};

export const AnalyticsDrawer: React.FC<AnalyticsDrawerProps> = ({
  open,
  onClose,
  history,
  episodeCount,
  winRate,
  guardAccuracy,
  mutualInfo,
  sparsity,
  topoSim,
  encryptionActive,
  vocabSize,
  heatmap,
  onTrainBurst,
}) => {
  const [hoveredCell, setHoveredCell] = useState<{ r: number; c: number } | null>(null);

  if (!open) return null;

  // Dual-line SVG chart geometry
  const W = 336;
  const H = 148;
  const padL = 30;
  const padR = 10;
  const padT = 12;
  const padB = 22;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const pts = history.length > 0 ? history : [];
  const xForIdx = (i: number) =>
    pts.length <= 1 ? padL : padL + (i / (pts.length - 1)) * plotW;
  const yForPct = (pct: number) =>
    padT + (1 - Math.max(0, Math.min(100, pct)) / 100) * plotH;

  const winPath = pts
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xForIdx(i).toFixed(1)} ${yForPct(p.winRate).toFixed(1)}`)
    .join(' ');
  const guardPath = pts
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xForIdx(i).toFixed(1)} ${yForPct(p.guardAccuracy).toFixed(1)}`)
    .join(' ');

  const firstEncIdx = pts.findIndex((p) => p.encryptionActive);

  // Warm terracotta color scale for Symbol x Situation heatmap
  const cellBg = (norm: number) => {
    if (norm <= 0.001) return '#EFE7DA';
    if (norm < 0.25) return '#EAD2BE';
    if (norm < 0.5) return '#DDA684';
    if (norm < 0.78) return '#CE7B57';
    return '#A9492D';
  };

  return (
    <aside
      aria-label="Research Analytics Drawer"
      className="pointer-events-auto fixed top-[64px] right-4 bottom-[96px] z-20 w-[372px] max-w-[calc(100vw-2rem)] parchment-card rounded-xl flex flex-col overflow-hidden"
    >
      {/* Drawer Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-[#D8CFC0]">
        <div>
          <h2 className="font-display text-base font-semibold text-[#262320] leading-tight">
            Research Telemetry
          </h2>
          <p className="text-xs text-[#655C53] font-mono-tabular">
            Episode {episodeCount} · {encryptionActive ? 'Cipher Rotating' : 'Static Codebook'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onTrainBurst}
            className="px-2.5 py-1.5 text-xs font-medium rounded-md bg-[#C86446] text-[#FBF7F0] hover:bg-[#B25337] transition-colors cursor-pointer whitespace-nowrap"
          >
            +50 Eps
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Research Analytics"
            className="p-1.5 rounded-md text-[#655C53] hover:text-[#262320] hover:bg-[#E7DEC9] transition-colors cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>
      </div>

      {/* Scrollable Research Content */}
      <div className="flex-1 overflow-y-auto archivist-scroll px-4 py-3.5 space-y-5">
        {/* Section 1: Dual-Line Emergent Secrecy Curve */}
        <section>
          <div className="flex items-baseline justify-between mb-1.5">
            <h3 className="text-xs font-semibold text-[#262320] tracking-tight">
              Win Rate vs. Guard Decoding
            </h3>
            <div className="flex items-center gap-3 text-[11px] font-mono-tabular">
              <span className="text-[#456B4E] font-medium">Win {Math.round(winRate)}%</span>
              <span className="text-[#B84A35] font-medium">Guard {Math.round(guardAccuracy)}%</span>
            </div>
          </div>

          <div className="parchment-inset rounded-lg p-2">
            <svg
              viewBox={`0 0 ${W} ${H}`}
              className="w-full h-[142px] block"
              role="img"
              aria-label="Team Win Rate versus Guard Decoding Accuracy chart"
            >
              {/* Horizontal gridlines */}
              {[0, 25, 50, 75, 100].map((pct) => {
                const y = yForPct(pct);
                return (
                  <g key={pct}>
                    <line
                      x1={padL}
                      x2={W - padR}
                      y1={y}
                      y2={y}
                      stroke="#D5C9B6"
                      strokeWidth="1"
                      strokeDasharray={pct === 50 ? '3 3' : undefined}
                    />
                    <text
                      x={padL - 5}
                      y={y + 3.5}
                      textAnchor="end"
                      fontSize="9"
                      fill="#73695E"
                      fontFamily="IBM Plex Mono, monospace"
                    >
                      {pct}
                    </text>
                  </g>
                );
              })}

              {/* Shaded Emergent Encryption Region */}
              {firstEncIdx >= 0 && pts.length > 1 && (
                <g>
                  <rect
                    x={xForIdx(firstEncIdx)}
                    y={padT}
                    width={Math.max(0, W - padR - xForIdx(firstEncIdx))}
                    height={plotH}
                    fill="#C86446"
                    opacity="0.09"
                  />
                  <line
                    x1={xForIdx(firstEncIdx)}
                    x2={xForIdx(firstEncIdx)}
                    y1={padT}
                    y2={padT + plotH}
                    stroke="#C86446"
                    strokeWidth="1"
                    strokeDasharray="3 2"
                  />
                  <text
                    x={Math.min(W - padR - 4, xForIdx(firstEncIdx) + 4)}
                    y={padT + 10}
                    fontSize="8.5"
                    fill="#9D462C"
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    Encryption
                  </text>
                </g>
              )}

              {/* Team Win Rate Curve (Sage) */}
              {pts.length > 1 && (
                <path
                  d={winPath}
                  fill="none"
                  stroke="#4B7354"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}

              {/* Guard Decoding Accuracy Curve (Terracotta-Ruby) */}
              {pts.length > 1 && (
                <path
                  d={guardPath}
                  fill="none"
                  stroke="#C44E38"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}

              {/* Axis caption */}
              <text
                x={padL}
                y={H - 5}
                fontSize="9"
                fill="#73695E"
                fontFamily="IBM Plex Mono, monospace"
              >
                Ep {pts[0]?.episode ?? 1}
              </text>
              <text
                x={W - padR}
                y={H - 5}
                textAnchor="end"
                fontSize="9"
                fill="#73695E"
                fontFamily="IBM Plex Mono, monospace"
              >
                Ep {pts[pts.length - 1]?.episode ?? episodeCount}
              </text>
            </svg>
          </div>
        </section>

        {/* Section 2: Information-Theoretic Readouts (Clean unboxed hairline strip) */}
        <section className="grid grid-cols-3 divide-x divide-[#D8CFC0] border-y border-[#D8CFC0] py-2.5">
          <div className="pr-2">
            <div className="text-[11px] text-[#655C53]">Mutual Info</div>
            <div className="font-mono-tabular text-lg font-semibold text-[#262320] leading-snug">
              {mutualInfo.toFixed(2)}
              <span className="text-[11px] font-normal text-[#655C53] ml-0.5">b</span>
            </div>
          </div>
          <div className="px-3">
            <div className="text-[11px] text-[#655C53]">Sparsity</div>
            <div className="font-mono-tabular text-lg font-semibold text-[#262320] leading-snug">
              {Math.round(sparsity)}%
            </div>
          </div>
          <div className="pl-3">
            <div className="text-[11px] text-[#655C53]">Topo Sim</div>
            <div className="font-mono-tabular text-lg font-semibold text-[#262320] leading-snug">
              {topoSim.toFixed(2)}
            </div>
          </div>
        </section>

        {/* Section 3: Interactive Symbol x Situation Terracotta Heatmap */}
        <section>
          <div className="flex items-baseline justify-between mb-2">
            <h3 className="text-xs font-semibold text-[#262320]">
              Symbol × Situation Matrix
            </h3>
            <span className="text-[11px] font-mono-tabular text-[#655C53]">
              {hoveredCell
                ? `${getSymbolDef(hoveredCell.r).name} · ${SITUATION_CATEGORIES[hoveredCell.c]}: ${heatmap.counts[hoveredCell.r]?.[hoveredCell.c] ?? 0}`
                : 'Hover cell for count'}
            </span>
          </div>

          <div className="w-full overflow-x-auto">
            <table className="w-full border-collapse text-[10px] font-mono-tabular">
              <thead>
                <tr>
                  <th className="text-left font-normal text-[#655C53] pb-1.5 pr-1.5 w-[72px]">
                    Stamp
                  </th>
                  {SITUATION_CATEGORIES.map((sit) => (
                    <th
                      key={sit}
                      className="text-center font-medium text-[#655C53] pb-1.5 px-0.5"
                    >
                      {SHORT_SIT_LABELS[sit]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {Array.from({ length: vocabSize }, (_, tok) => {
                  const sym = getSymbolDef(tok);
                  return (
                    <tr key={tok}>
                      <td className="py-0.5 pr-1.5">
                        <div className="flex items-center gap-1.5">
                          <SymbolGlyph token={tok} size={14} />
                          <span className="text-[#3C3630] truncate max-w-[48px]">
                            {sym.name}
                          </span>
                        </div>
                      </td>
                      {SITUATION_CATEGORIES.map((sit, cIdx) => {
                        const norm = heatmap.normalized[tok]?.[cIdx] ?? 0;
                        const cnt = heatmap.counts[tok]?.[cIdx] ?? 0;
                        return (
                          <td key={sit} className="p-0.5">
                            <div
                              onMouseEnter={() => setHoveredCell({ r: tok, c: cIdx })}
                              onMouseLeave={() => setHoveredCell(null)}
                              style={{ backgroundColor: cellBg(norm) }}
                              className="h-5 rounded-[3px] flex items-center justify-center text-[9.5px] transition-colors"
                              title={`${sym.name} during ${sit}: ${cnt}`}
                            >
                              <span
                                className={
                                  norm >= 0.72
                                    ? 'text-[#FBF7F0] font-medium'
                                    : cnt > 0
                                      ? 'text-[#3A281E]'
                                      : 'text-transparent'
                                }
                              >
                                {cnt > 0 ? cnt : '0'}
                              </span>
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </aside>
  );
};
