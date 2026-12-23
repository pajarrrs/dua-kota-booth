import type { PaperToneId, StripLayoutId } from './types';

export interface StripLayoutSpec {
  id: StripLayoutId;
  label: string;
  frameCount: number;
  columns: number;
  rows: number;
  canvasWidth: number;
  canvasHeight: number;
  paddingX: number;
  paddingTop: number;
  footerHeight: number;
  rowGap: number;
  centerGap: number;
  frameRadius: number;
  pairAspectRatio: number; // width / height of a single [left + right] pair cell
}

export const STRIP_LAYOUTS: Record<StripLayoutId, StripLayoutSpec> = {
  'strip-4': {
    id: 'strip-4',
    label: 'Strip 4 Frame',
    frameCount: 4,
    columns: 1,
    rows: 4,
    canvasWidth: 960,
    canvasHeight: 2380,
    paddingX: 56,
    paddingTop: 56,
    footerHeight: 168,
    rowGap: 28,
    centerGap: 12,
    frameRadius: 10,
    pairAspectRatio: 1.65,
  },
  'strip-3': {
    id: 'strip-3',
    label: 'Strip 3 Dekat',
    frameCount: 3,
    columns: 1,
    rows: 3,
    canvasWidth: 960,
    canvasHeight: 1920,
    paddingX: 56,
    paddingTop: 56,
    footerHeight: 168,
    rowGap: 32,
    centerGap: 12,
    frameRadius: 12,
    pairAspectRatio: 1.58,
  },
  'grid-2x2': {
    id: 'grid-2x2',
    label: 'Kartu 2×2',
    frameCount: 4,
    columns: 2,
    rows: 2,
    canvasWidth: 1600,
    canvasHeight: 1320,
    paddingX: 64,
    paddingTop: 64,
    footerHeight: 156,
    rowGap: 28,
    centerGap: 8,
    frameRadius: 10,
    pairAspectRatio: 1.48,
  },
  'duet-1': {
    id: 'duet-1',
    label: 'Satu Bingkai',
    frameCount: 1,
    columns: 1,
    rows: 1,
    canvasWidth: 1200,
    canvasHeight: 1020,
    paddingX: 64,
    paddingTop: 64,
    footerHeight: 164,
    rowGap: 0,
    centerGap: 12,
    frameRadius: 14,
    pairAspectRatio: 1.42,
  },
};

export interface PaperToneSpec {
  id: PaperToneId;
  label: string;
  background: string;
  slotBackground: string;
  border: string;
  ink: string;
  muted: string;
  accentLine: string;
}

export const PAPER_TONES: Record<PaperToneId, PaperToneSpec> = {
  'kertas-hangat': {
    id: 'kertas-hangat',
    label: 'Kertas Hangat',
    background: '#f3ede2',
    slotBackground: '#e6dfd2',
    border: 'rgba(31, 27, 22, 0.10)',
    ink: '#1f1b16',
    muted: '#6c6358',
    accentLine: 'rgba(181, 93, 50, 0.45)',
  },
  'putih-mat': {
    id: 'putih-mat',
    label: 'Putih Mat',
    background: '#faf9f7',
    slotBackground: '#ecebe8',
    border: 'rgba(23, 23, 23, 0.09)',
    ink: '#171717',
    muted: '#6a6a6a',
    accentLine: 'rgba(23, 23, 23, 0.25)',
  },
  'gelap-kamar': {
    id: 'gelap-kamar',
    label: 'Ruang Gelap',
    background: '#171513',
    slotBackground: '#24211e',
    border: 'rgba(239, 233, 222, 0.11)',
    ink: '#efe9de',
    muted: '#9b9489',
    accentLine: 'rgba(217, 119, 69, 0.55)',
  },
  'sage-redup': {
    id: 'sage-redup',
    label: 'Sage Redup',
    background: '#e5eae3',
    slotBackground: '#d5ddd2',
    border: 'rgba(31, 38, 31, 0.10)',
    ink: '#1f261f',
    muted: '#5f695f',
    accentLine: 'rgba(72, 102, 76, 0.45)',
  },
};

export interface FrameRect {
  index: number;
  x: number;
  y: number;
  width: number;
  height: number;
  leftRect: { x: number; y: number; width: number; height: number };
  rightRect: { x: number; y: number; width: number; height: number };
}

export function computeStripGeometry(
  layoutId: StripLayoutId,
  seamlessCenter: boolean
): FrameRect[] {
  const spec = STRIP_LAYOUTS[layoutId];
  const innerWidth = spec.canvasWidth - spec.paddingX * 2;
  const columnGap = spec.columns > 1 ? 28 : 0;
  const pairWidth = (innerWidth - columnGap * (spec.columns - 1)) / spec.columns;
  const availableHeight =
    spec.canvasHeight - spec.paddingTop - spec.footerHeight - spec.rowGap * (spec.rows - 1);
  const pairHeight = Math.floor(availableHeight / spec.rows);
  const centerGap = seamlessCenter ? 0 : spec.centerGap;
  const halfWidth = (pairWidth - centerGap) / 2;

  const rects: FrameRect[] = [];
  for (let idx = 0; idx < spec.frameCount; idx += 1) {
    const row = Math.floor(idx / spec.columns);
    const col = idx % spec.columns;
    const x = Math.round(spec.paddingX + col * (pairWidth + columnGap));
    const y = Math.round(spec.paddingTop + row * (pairHeight + spec.rowGap));

    rects.push({
      index: idx,
      x,
      y,
      width: Math.round(pairWidth),
      height: Math.round(pairHeight),
      leftRect: {
        x,
        y,
        width: Math.round(halfWidth),
        height: Math.round(pairHeight),
      },
      rightRect: {
        x: Math.round(x + halfWidth + centerGap),
        y,
        width: Math.round(pairWidth - Math.round(halfWidth) - centerGap),
        height: Math.round(pairHeight),
      },
    });
  }

  return rects;
}
