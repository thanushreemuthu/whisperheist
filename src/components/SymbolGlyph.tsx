import React from 'react';
import { getSymbolDef } from '../engine/symbols';

interface SymbolGlyphProps {
  token: number;
  size?: number;
  className?: string;
  strokeColor?: string;
}

/**
 * Crisp inline SVG carved clay symbol glyph matching the 3D wax-seal tokens 1-to-1.
 */
export const SymbolGlyph: React.FC<SymbolGlyphProps> = ({
  token,
  size = 24,
  className = '',
  strokeColor,
}) => {
  const sym = getSymbolDef(token);
  const color = strokeColor ?? (token === 0 ? '#7A7167' : '#3A261B');

  const renderShape = () => {
    switch (token) {
      case 0:
        return (
          <circle
            cx="12"
            cy="12"
            r="7.4"
            fill="none"
            stroke={color}
            strokeWidth="1.9"
            strokeDasharray="2.4 2.4"
            strokeLinecap="round"
          />
        );
      case 1:
        return (
          <g fill="none" stroke={color} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5.5 13 L12 6.5 L18.5 13" />
            <path d="M7 18 L12 13 L17 18" />
          </g>
        );
      case 2:
        return (
          <path
            d="M12 12 C12 10.6, 13.7 10.4, 14 12 C14.5 14.3, 11.4 15.6, 9.6 14 C7.4 12, 8.2 7.8, 11.4 6.8 C15.2 5.6, 18.6 8.8, 17.8 13.4 C17.1 17.2, 13.3 19.2, 9.4 18.2"
            fill="none"
            stroke={color}
            strokeWidth="1.95"
            strokeLinecap="round"
          />
        );
      case 3:
        return (
          <g fill="none" stroke={color} strokeWidth="1.9" strokeLinecap="round">
            <circle cx="12" cy="12" r="2.6" />
            <line x1="12" y1="4.2" x2="12" y2="7.2" />
            <line x1="12" y1="16.8" x2="12" y2="19.8" />
            <line x1="4.2" y1="12" x2="7.2" y2="12" />
            <line x1="16.8" y1="12" x2="19.8" y2="12" />
            <line x1="6.5" y1="6.5" x2="8.6" y2="8.6" />
            <line x1="15.4" y1="15.4" x2="17.5" y2="17.5" />
            <line x1="17.5" y1="6.5" x2="15.4" y2="8.6" />
            <line x1="8.6" y1="15.4" x2="6.5" y2="17.5" />
          </g>
        );
      case 4:
        return (
          <g fill="none" stroke={color} strokeWidth="2.0" strokeLinecap="round" strokeLinejoin="round">
            <path d="M6.2 18.2 L6.2 11.5 A5.8 5.8 0 0 1 17.8 11.5 L17.8 18.2" />
            <line x1="4.5" y1="18.2" x2="19.5" y2="18.2" />
          </g>
        );
      case 5:
        return (
          <g fill="none" stroke={color} strokeWidth="2.0" strokeLinecap="round">
            <line x1="12" y1="4.5" x2="12" y2="19.5" />
            <line x1="5.8" y1="9.6" x2="18.2" y2="9.6" />
            <line x1="7.8" y1="14.8" x2="16.2" y2="14.8" />
          </g>
        );
      case 6:
        return (
          <path
            d="M16.2 6.2 A6.8 6.8 0 1 0 16.2 17.8 A5.1 5.1 0 1 1 16.2 6.2 Z"
            fill="none"
            stroke={color}
            strokeWidth="2.0"
            strokeLinejoin="round"
          />
        );
      case 7:
        return (
          <g fill="none" stroke={color} strokeWidth="2.0" strokeLinecap="round">
            <path d="M4.6 9.3 Q8.3 6.2, 12 9.3 T19.4 9.3" />
            <path d="M4.6 15.1 Q8.3 12.0, 12 15.1 T19.4 15.1" />
          </g>
        );
      case 8:
        return (
          <g stroke={color} strokeWidth="2.0" strokeLinejoin="round">
            <polygon points="12,4.5 18.5,12 12,19.5 5.5,12" fill="none" />
            <circle cx="12" cy="12" r="1.6" fill={color} stroke="none" />
          </g>
        );
      case 9:
        return (
          <g fill="none" stroke={color} strokeWidth="1.95">
            <ellipse cx="9.4" cy="12" rx="3.7" ry="5.6" transform="rotate(14 9.4 12)" />
            <ellipse cx="14.6" cy="12" rx="3.7" ry="5.6" transform="rotate(-14 14.6 12)" />
          </g>
        );
      case 10:
        return (
          <g fill="none" stroke={color} strokeWidth="1.9" strokeLinecap="round">
            <line x1="8.6" y1="5" x2="8.6" y2="19" />
            <line x1="15.4" y1="5" x2="15.4" y2="19" />
            <line x1="5" y1="8.6" x2="19" y2="8.6" />
            <line x1="5" y1="15.4" x2="19" y2="15.4" />
          </g>
        );
      case 11:
      default:
        return (
          <g fill="none" stroke={color} strokeWidth="2.0" strokeLinecap="round" strokeLinejoin="round">
            <line x1="12" y1="4.5" x2="12" y2="19.5" />
            <path d="M6.4 7.5 L6.4 13.4 L17.6 13.4 L17.6 7.5" />
          </g>
        );
    }
  };

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      className={className}
      aria-label={sym.name}
      role="img"
    >
      {renderShape()}
    </svg>
  );
};
