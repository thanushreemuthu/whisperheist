export interface ClaySymbolDef {
  id: number;
  name: string;
  shortCode: string;
  cost: number;
  /** Audio base frequency in Hz for warm analog telegraph tone burst */
  freqHz: number;
  /** Accent tint for subtle editorial tags */
  accentHex: string;
}

export const CLAY_SYMBOLS: readonly ClaySymbolDef[] = [
  { id: 0, name: 'Silence', shortCode: '0', cost: 0.0, freqHz: 0, accentHex: '#7A7167' },
  { id: 1, name: 'Chevron', shortCode: '1', cost: 1, freqHz: 293.66, accentHex: '#B85A3D' },
  { id: 2, name: 'Spiral', shortCode: '2', cost: 1, freqHz: 329.63, accentHex: '#A66F2C' },
  { id: 3, name: 'Sunburst', shortCode: '3', cost: 1, freqHz: 369.99, accentHex: '#C2812E' },
  { id: 4, name: 'Arch', shortCode: '4', cost: 1, freqHz: 392.0, accentHex: '#4E6B53' },
  { id: 5, name: 'Crossbar', shortCode: '5', cost: 1, freqHz: 440.0, accentHex: '#3A506B' },
  { id: 6, name: 'Crescent', shortCode: '6', cost: 1, freqHz: 493.88, accentHex: '#8C4E3E' },
  { id: 7, name: 'Wave', shortCode: '7', cost: 1, freqHz: 523.25, accentHex: '#4A6878' },
  { id: 8, name: 'Diamond', shortCode: '8', cost: 1, freqHz: 587.33, accentHex: '#9A6331' },
  { id: 9, name: 'Knot', shortCode: '9', cost: 1, freqHz: 659.25, accentHex: '#6B5344' },
  { id: 10, name: 'Loom', shortCode: 'A', cost: 1, freqHz: 698.46, accentHex: '#596A4D' },
  { id: 11, name: 'Spire', shortCode: 'B', cost: 1, freqHz: 783.99, accentHex: '#7B4C48' },
];

export function getSymbolDef(token: number): ClaySymbolDef {
  if (token < 0 || token >= CLAY_SYMBOLS.length) {
    return CLAY_SYMBOLS[0];
  }
  return CLAY_SYMBOLS[token];
}

/**
 * Draw carved tactile clay symbol glyph onto a 2D canvas (used for 3D wax-seal tokens)
 * Matches the SVG glyph shapes in SymbolGlyph.tsx 1-to-1.
 */
export function drawClaySymbolOnCanvas(
  ctx: CanvasRenderingContext2D,
  token: number,
  size: number,
  strokeColor = '#3A281E',
): void {
  const cx = size * 0.5;
  const cy = size * 0.5;
  const r = size * 0.3;

  ctx.save();
  ctx.strokeStyle = strokeColor;
  ctx.fillStyle = strokeColor;
  ctx.lineWidth = Math.max(2.5, size * 0.068);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  switch (token) {
    case 0: {
      // Silence: dotted hollow circle
      ctx.setLineDash([size * 0.055, size * 0.065]);
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.92, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      break;
    }
    case 1: {
      // Chevron: double stacked carved V
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.85, cy + r * 0.15);
      ctx.lineTo(cx, cy - r * 0.72);
      ctx.lineTo(cx + r * 0.85, cy + r * 0.15);
      ctx.moveTo(cx - r * 0.65, cy + r * 0.75);
      ctx.lineTo(cx, cy + r * 0.08);
      ctx.lineTo(cx + r * 0.65, cy + r * 0.75);
      ctx.stroke();
      break;
    }
    case 2: {
      // Spiral: Archimedes carved clay coil
      ctx.beginPath();
      const turns = 2.25;
      const steps = 48;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const a = t * turns * Math.PI * 2 - Math.PI * 0.5;
        const rad = t * r * 0.98;
        const x = cx + Math.cos(a) * rad;
        const y = cy + Math.sin(a) * rad;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      break;
    }
    case 3: {
      // Sunburst: inner dot + 8 radial carved notches
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.32, 0, Math.PI * 2);
      ctx.stroke();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * r * 0.58, cy + Math.sin(a) * r * 0.58);
        ctx.lineTo(cx + Math.cos(a) * r * 1.02, cy + Math.sin(a) * r * 1.02);
        ctx.stroke();
      }
      break;
    }
    case 4: {
      // Arch: doorway dome with base sill
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.78, cy + r * 0.82);
      ctx.lineTo(cx - r * 0.78, cy - r * 0.08);
      ctx.arc(cx, cy - r * 0.08, r * 0.78, Math.PI, 0, false);
      ctx.lineTo(cx + r * 0.78, cy + r * 0.82);
      ctx.moveTo(cx - r * 0.98, cy + r * 0.82);
      ctx.lineTo(cx + r * 0.98, cy + r * 0.82);
      ctx.stroke();
      break;
    }
    case 5: {
      // Crossbar: double-barred rune cross
      ctx.beginPath();
      ctx.moveTo(cx, cy - r * 0.95);
      ctx.lineTo(cx, cy + r * 0.95);
      ctx.moveTo(cx - r * 0.82, cy - r * 0.28);
      ctx.lineTo(cx + r * 0.82, cy - r * 0.28);
      ctx.moveTo(cx - r * 0.55, cy + r * 0.38);
      ctx.lineTo(cx + r * 0.55, cy + r * 0.38);
      ctx.stroke();
      break;
    }
    case 6: {
      // Crescent: carved moon sickle
      ctx.beginPath();
      ctx.arc(cx + r * 0.1, cy, r * 0.85, Math.PI * 0.25, Math.PI * 1.75, false);
      ctx.quadraticCurveTo(cx - r * 0.15, cy, cx + r * 0.1 + Math.cos(Math.PI * 0.25) * r * 0.85, cy + Math.sin(Math.PI * 0.25) * r * 0.85);
      ctx.stroke();
      break;
    }
    case 7: {
      // Wave: double undulating water lines
      for (const offset of [-r * 0.36, r * 0.36]) {
        ctx.beginPath();
        ctx.moveTo(cx - r * 0.95, cy + offset);
        ctx.quadraticCurveTo(cx - r * 0.45, cy + offset - r * 0.42, cx, cy + offset);
        ctx.quadraticCurveTo(cx + r * 0.45, cy + offset + r * 0.42, cx + r * 0.95, cy + offset);
        ctx.stroke();
      }
      break;
    }
    case 8: {
      // Diamond: nested lozenge with center pip
      ctx.beginPath();
      ctx.moveTo(cx, cy - r * 0.95);
      ctx.lineTo(cx + r * 0.82, cy);
      ctx.lineTo(cx, cy + r * 0.95);
      ctx.lineTo(cx - r * 0.82, cy);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.2, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 9: {
      // Knot: interlocking figure-eight loop
      ctx.beginPath();
      ctx.ellipse(cx - r * 0.36, cy, r * 0.48, r * 0.72, Math.PI * 0.18, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(cx + r * 0.36, cy, r * 0.48, r * 0.72, -Math.PI * 0.18, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
    case 10: {
      // Loom: woven hash grid
      const d = r * 0.45;
      ctx.beginPath();
      ctx.moveTo(cx - d, cy - r * 0.88);
      ctx.lineTo(cx - d, cy + r * 0.88);
      ctx.moveTo(cx + d, cy - r * 0.88);
      ctx.lineTo(cx + d, cy + r * 0.88);
      ctx.moveTo(cx - r * 0.88, cy - d);
      ctx.lineTo(cx + r * 0.88, cy - d);
      ctx.moveTo(cx - r * 0.88, cy + d);
      ctx.lineTo(cx + r * 0.88, cy + d);
      ctx.stroke();
      break;
    }
    case 11:
    default: {
      // Spire: three-pronged trident crown
      ctx.beginPath();
      ctx.moveTo(cx, cy - r * 0.95);
      ctx.lineTo(cx, cy + r * 0.92);
      ctx.moveTo(cx - r * 0.72, cy - r * 0.55);
      ctx.lineTo(cx - r * 0.72, cy + r * 0.18);
      ctx.lineTo(cx + r * 0.72, cy + r * 0.18);
      ctx.lineTo(cx + r * 0.72, cy - r * 0.55);
      ctx.stroke();
      break;
    }
  }

  ctx.restore();
}
