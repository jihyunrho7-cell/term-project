import type { CSSProperties } from 'react';
import type { Orientation, PaperKind } from '../types';

export const PAPER_COLOR = '#faf7ea';

export const PAPERS: { key: PaperKind; label: string; group: 'basic' | 'study' }[] = [
  { key: 'blank', label: '백지', group: 'basic' },
  { key: 'dotted', label: '점선지', group: 'basic' },
  { key: 'lined-narrow', label: '줄친 종이 (좁은 간격)', group: 'basic' },
  { key: 'lined-wide', label: '줄친 종이 (넓은 간격)', group: 'basic' },
  { key: 'grid', label: '모눈 종이', group: 'basic' },
  { key: 'cornell', label: '코넬', group: 'study' },
  { key: 'legal', label: '법률', group: 'study' },
];

export function pageAspect(orientation: Orientation | undefined): number {
  return orientation === 'landscape' ? 1 / 1.414 : 1.414;
}

/**
 * 종이 무늬를 CSS 배경으로 만든다. width는 화면에 그려지는 쪽의 가로 픽셀 수.
 * 간격을 쪽 너비에 비례시켜서 확대·축소·썸네일에서도 같은 모양으로 보이게 한다.
 */
export function paperStyle(paper: PaperKind | undefined, width: number): CSSProperties {
  const unit = Math.max(width / 40, 6);
  const line = 'rgba(120, 130, 150, 0.28)';
  const faint = 'rgba(120, 130, 150, 0.18)';
  const base: CSSProperties = { backgroundColor: PAPER_COLOR };
  switch (paper) {
    case 'dotted':
      return {
        ...base,
        backgroundImage: `radial-gradient(circle, ${line} ${Math.max(0.8, unit / 12)}px, transparent ${Math.max(1, unit / 10)}px)`,
        backgroundSize: `${unit}px ${unit}px`,
        backgroundPosition: `${unit / 2}px ${unit / 2}px`,
      };
    case 'lined-narrow':
    case 'lined-wide': {
      const gap = paper === 'lined-narrow' ? unit * 1.1 : unit * 1.7;
      return {
        ...base,
        backgroundImage: `linear-gradient(to bottom, transparent ${gap - 1}px, ${line} ${gap - 1}px)`,
        backgroundSize: `100% ${gap}px`,
        backgroundPosition: `0 ${unit * 2}px`,
      };
    }
    case 'grid':
      return {
        ...base,
        backgroundImage: `linear-gradient(${faint} 1px, transparent 1px), linear-gradient(90deg, ${faint} 1px, transparent 1px)`,
        backgroundSize: `${unit}px ${unit}px`,
      };
    case 'cornell':
      return {
        ...base,
        backgroundImage: [
          `linear-gradient(90deg, transparent ${width * 0.28 - 1}px, ${line} ${width * 0.28 - 1}px, ${line} ${width * 0.28}px, transparent ${width * 0.28}px)`,
          `linear-gradient(to bottom, transparent ${unit * 1.4 - 1}px, ${faint} ${unit * 1.4 - 1}px)`,
        ].join(', '),
        backgroundSize: `100% 100%, 100% ${unit * 1.4}px`,
      };
    case 'legal':
      return {
        ...base,
        backgroundImage: [
          `linear-gradient(90deg, transparent ${width * 0.12 - 1}px, rgba(220, 80, 90, 0.5) ${width * 0.12 - 1}px, rgba(220, 80, 90, 0.5) ${width * 0.12 + 1}px, transparent ${width * 0.12 + 1}px)`,
          `linear-gradient(to bottom, transparent ${unit * 1.5 - 1}px, ${line} ${unit * 1.5 - 1}px)`,
        ].join(', '),
        backgroundSize: `100% 100%, 100% ${unit * 1.5}px`,
      };
    default:
      return base;
  }
}
