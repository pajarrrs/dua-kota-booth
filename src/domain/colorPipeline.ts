import type { NaturalFilterId, ToneAdjustments } from './types';

export interface NaturalFilterPreset {
  id: NaturalFilterId;
  name: string;
  description: string;
  swatches: [string, string, string];
  base: {
    brightness: number; // 1.0 = neutral
    contrast: number; // 1.0 = neutral
    saturation: number; // 1.0 = neutral
    warmth: number; // -1..1
    fadeBlack: number; // 0..24 (lifted black point for film toe)
    monochrome: boolean;
    grain: number; // 0..20
  };
}

export const DEFAULT_ADJUSTMENTS: ToneAdjustments = {
  exposure: 0,
  warmth: 0,
  softness: 8,
  grain: 6,
};

export const NATURAL_FILTERS: NaturalFilterPreset[] = [
  {
    id: 'asli',
    name: 'Asli',
    description: 'Warna kamera apa adanya dengan bayangan bersih',
    swatches: ['#e8dfd3', '#b8ab9a', '#4a433c'],
    base: {
      brightness: 1.0,
      contrast: 1.02,
      saturation: 1.0,
      warmth: 0.0,
      fadeBlack: 2,
      monochrome: false,
      grain: 0,
    },
  },
  {
    id: 'cahaya-pagi',
    name: 'Cahaya Pagi',
    description: 'Sorot lembut cahaya jendela pagi dan warna kulit bersih',
    swatches: ['#f2e7d5', '#d6b99c', '#635347'],
    base: {
      brightness: 1.05,
      contrast: 0.96,
      saturation: 0.95,
      warmth: 0.14,
      fadeBlack: 10,
      monochrome: false,
      grain: 4,
    },
  },
  {
    id: 'kodak-200',
    name: 'Film 200',
    description: 'Nada hangat film daylight 35mm yang akrab dan jujur',
    swatches: ['#edd8b8', '#c68d63', '#3b332d'],
    base: {
      brightness: 1.02,
      contrast: 1.07,
      saturation: 1.04,
      warmth: 0.22,
      fadeBlack: 8,
      monochrome: false,
      grain: 9,
    },
  },
  {
    id: 'sore-teduh',
    name: 'Sore Teduh',
    description: 'Sorot keemasan senja dengan bayangan netral tenang',
    swatches: ['#e9cba7', '#b68a6a', '#473e3b'],
    base: {
      brightness: 0.99,
      contrast: 1.03,
      saturation: 0.92,
      warmth: 0.28,
      fadeBlack: 12,
      monochrome: false,
      grain: 7,
    },
  },
  {
    id: 'analog-redup',
    name: 'Analog Redup',
    description: 'Saturasi direndahkan sedikit untuk ruang dengan lampu redup',
    swatches: ['#ded8cf', '#9e9c90', '#353734'],
    base: {
      brightness: 1.01,
      contrast: 0.95,
      saturation: 0.82,
      warmth: 0.06,
      fadeBlack: 16,
      monochrome: false,
      grain: 11,
    },
  },
  {
    id: 'monokrom',
    name: 'Monokrom',
    description: 'Hitam putih kertas perak dengan gradasi kulit lembut',
    swatches: ['#ebe7e0', '#8f8b85', '#272523'],
    base: {
      brightness: 1.02,
      contrast: 1.08,
      saturation: 0,
      warmth: 0.05,
      fadeBlack: 10,
      monochrome: true,
      grain: 10,
    },
  },
];

export function getFilterPreset(filterId: NaturalFilterId): NaturalFilterPreset {
  return NATURAL_FILTERS.find((item) => item.id === filterId) ?? NATURAL_FILTERS[0];
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function resolveGradeParameters(
  filterId: NaturalFilterId,
  adjustments: ToneAdjustments
) {
  const preset = getFilterPreset(filterId);
  const exposureDelta = clamp(adjustments.exposure, -25, 25) / 100;
  const warmthDelta = clamp(adjustments.warmth, -25, 25) / 50;
  const softnessLift = clamp(adjustments.softness, 0, 30) * 0.45;
  const contrastOffset = -clamp(adjustments.softness, 0, 30) * 0.0025;

  const brightness = clamp(preset.base.brightness + exposureDelta, 0.72, 1.35);
  const contrast = clamp(preset.base.contrast + contrastOffset, 0.82, 1.25);
  const warmth = clamp(preset.base.warmth + warmthDelta, -0.55, 0.65);
  const fadeBlack = clamp(preset.base.fadeBlack + softnessLift, 0, 28);
  const grain = clamp(preset.base.grain + adjustments.grain * 0.6, 0, 32);

  return {
    brightness,
    contrast,
    saturation: preset.base.saturation,
    warmth,
    fadeBlack,
    monochrome: preset.base.monochrome,
    grain,
  };
}

export function buildCssFilterString(
  filterId: NaturalFilterId,
  adjustments: ToneAdjustments
): string {
  const params = resolveGradeParameters(filterId, adjustments);
  const parts: string[] = [];

  parts.push(`brightness(${params.brightness.toFixed(3)})`);
  parts.push(`contrast(${params.contrast.toFixed(3)})`);

  if (params.monochrome) {
    parts.push('grayscale(0.95)');
    if (params.warmth > 0) {
      parts.push(`sepia(${(params.warmth * 0.35).toFixed(3)})`);
    }
  } else {
    parts.push(`saturate(${params.saturation.toFixed(3)})`);
    if (params.warmth > 0) {
      parts.push(`sepia(${(params.warmth * 0.28).toFixed(3)})`);
    } else if (params.warmth < 0) {
      parts.push(`hue-rotate(${(params.warmth * 16).toFixed(1)}deg)`);
    }
  }

  return parts.join(' ');
}

function nextSeededRandom(state: number): number {
  let t = (state + 0x6d2b79f5) | 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function applyNaturalGradeToPixels(
  data: Uint8ClampedArray,
  filterId: NaturalFilterId,
  adjustments: ToneAdjustments,
  seed = 17
): void {
  const params = resolveGradeParameters(filterId, adjustments);
  const gain = params.brightness;
  const contrast = params.contrast;
  const sat = params.saturation;
  const warmth = params.warmth;
  const fade = params.fadeBlack;
  const grainAmp = params.grain * 0.55;

  let prng = seed | 0;

  for (let i = 0; i < data.length; i += 4) {
    let r = data[i];
    let g = data[i + 1];
    let b = data[i + 2];

    // 1. Exposure gain with gentle highlight roll-off
    r *= gain;
    g *= gain;
    b *= gain;

    // 2. Monochrome / saturation blend
    const luma = 0.299 * r + 0.587 * g + 0.114 * b;
    if (params.monochrome) {
      r = luma;
      g = luma;
      b = luma;
    } else if (sat !== 1) {
      r = luma + (r - luma) * sat;
      g = luma + (g - luma) * sat;
      b = luma + (b - luma) * sat;
    }

    // 3. Natural warmth shift (gentle amber highlights, preserves skin neutrality)
    if (warmth !== 0) {
      r += warmth * 18;
      g += warmth * 6;
      b -= warmth * 16;
    }

    // 4. Filmic contrast around 128 + lifted shadow black point
    r = (r - 128) * contrast + 128;
    g = (g - 128) * contrast + 128;
    b = (b - 128) * contrast + 128;

    if (fade > 0) {
      const floorScale = (255 - fade) / 255;
      r = r * floorScale + fade;
      g = g * floorScale + fade;
      b = b * floorScale + fade;
    }

    // 5. Subtle organic film grain
    if (grainAmp > 0) {
      prng = (prng + 1) | 0;
      const noise = (nextSeededRandom(prng) - 0.5) * grainAmp;
      r += noise;
      g += noise;
      b += noise;
    }

    data[i] = clamp(r, 0, 255);
    data[i + 1] = clamp(g, 0, 255);
    data[i + 2] = clamp(b, 0, 255);
  }
}

export interface FrameLightingStats {
  avgLuma: number;
  avgWarmth: number;
}

export function analyzeFrameLighting(data: Uint8ClampedArray): FrameLightingStats {
  if (data.length < 4) {
    return { avgLuma: 128, avgWarmth: 0 };
  }

  let lumaSum = 0;
  let warmthSum = 0;
  let pixelCount = 0;

  // Sample every 4th pixel for speed while remaining deterministic
  for (let i = 0; i < data.length; i += 16) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    lumaSum += 0.299 * r + 0.587 * g + 0.114 * b;
    warmthSum += r - b;
    pixelCount += 1;
  }

  return {
    avgLuma: lumaSum / pixelCount,
    avgWarmth: warmthSum / pixelCount,
  };
}

export function computeHarmonyAdjustment(
  targetStats: FrameLightingStats,
  sourceStats: FrameLightingStats
): Pick<ToneAdjustments, 'exposure' | 'warmth'> {
  const lumaDiff = targetStats.avgLuma - sourceStats.avgLuma;
  const warmthDiff = targetStats.avgWarmth - sourceStats.avgWarmth;

  // Gently nudge ~65% of the discrepancy so natural lighting differences remain believable
  const exposure = Math.round(clamp((lumaDiff / 255) * 65, -22, 22));
  const warmth = Math.round(clamp((warmthDiff / 60) * 18, -22, 22));

  return { exposure, warmth };
}
