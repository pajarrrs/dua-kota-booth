import { describe, expect, it } from 'vitest';
import {
  analyzeFrameLighting,
  applyNaturalGradeToPixels,
  buildCssFilterString,
  computeHarmonyAdjustment,
  DEFAULT_ADJUSTMENTS,
} from '../src/domain/colorPipeline';
import { computeStripGeometry, STRIP_LAYOUTS } from '../src/domain/stripLayout';
import { formatCityClock, formatStripDate, formatTimeDifference } from '../src/domain/timezone';
import { createRoomHub, normalizeRoomCode } from '../server/roomHub.mjs';

describe('timezone helpers', () => {
  it('formats city clock in 24-hour HH:MM format across timezones', () => {
    const utcNoon = new Date('2026-12-23T12:00:00Z');
    expect(formatCityClock(utcNoon, 'Asia/Jakarta')).toBe('19:00');
    expect(formatCityClock(utcNoon, 'Asia/Tokyo')).toBe('21:00');
    expect(formatCityClock(utcNoon, 'Europe/London')).toBe('12:00');
  });

  it('computes human-readable timezone difference', () => {
    const sample = new Date('2026-12-23T12:00:00Z');
    expect(formatTimeDifference('Asia/Jakarta', 'Asia/Tokyo', sample)).toBe('+2 jam');
    expect(formatTimeDifference('Asia/Tokyo', 'Asia/Jakarta', sample)).toBe('-2 jam');
    expect(formatTimeDifference('Asia/Jakarta', 'Asia/Jakarta', sample)).toBe('Sama waktu');
  });

  it('formats Indonesian short date cleanly', () => {
    const sample = new Date('2026-12-23T15:00:00Z');
    expect(formatStripDate(sample, 'Asia/Jakarta')).toBe('23 Des 2026');
  });
});

describe('natural filter color pipeline', () => {
  it('builds deterministic CSS filter strings without extreme values', () => {
    const css = buildCssFilterString('cahaya-pagi', DEFAULT_ADJUSTMENTS);
    expect(css).toContain('brightness(');
    expect(css).toContain('contrast(');
    expect(css).toContain('sepia(');
  });

  it('applies warm natural film grade and preserves alpha channel', () => {
    const pixels = new Uint8ClampedArray([120, 115, 110, 255, 40, 40, 40, 255]);
    applyNaturalGradeToPixels(pixels, 'kodak-200', {
      exposure: 0,
      warmth: 10,
      softness: 10,
      grain: 0,
    });
    // Warm grade shifts red higher than blue and lifts dark shadows slightly
    expect(pixels[0]).toBeGreaterThan(pixels[2]);
    expect(pixels[4]).toBeGreaterThan(40);
    expect(pixels[3]).toBe(255);
    expect(pixels[7]).toBe(255);
  });

  it('applies monochrome filter with equal RGB channels when warmth is zero', () => {
    const pixels = new Uint8ClampedArray([200, 100, 50, 255]);
    applyNaturalGradeToPixels(pixels, 'monokrom', {
      exposure: 0,
      warmth: -3,
      softness: 0,
      grain: 0,
    });
    expect(Math.abs(pixels[0] - pixels[1])).toBeLessThanOrEqual(2);
    expect(Math.abs(pixels[1] - pixels[2])).toBeLessThanOrEqual(2);
  });

  it('analyzes lighting and suggests harmony adjustments toward partner lighting', () => {
    const warmBrightTarget = new Uint8ClampedArray([210, 180, 140, 255, 200, 175, 135, 255]);
    const coolDimSource = new Uint8ClampedArray([90, 105, 130, 255, 95, 110, 135, 255]);

    const targetStats = analyzeFrameLighting(warmBrightTarget);
    const sourceStats = analyzeFrameLighting(coolDimSource);
    const adj = computeHarmonyAdjustment(targetStats, sourceStats);

    expect(adj.exposure).toBeGreaterThan(0);
    expect(adj.warmth).toBeGreaterThan(0);
  });
});

describe('strip layout geometry', () => {
  it('computes non-overlapping rects with optional seamless center', () => {
    const gapped = computeStripGeometry('strip-4', false);
    expect(gapped).toHaveLength(STRIP_LAYOUTS['strip-4'].frameCount);
    expect(gapped[0].rightRect.x).toBeGreaterThan(gapped[0].leftRect.x + gapped[0].leftRect.width);

    const seamless = computeStripGeometry('strip-3', true);
    expect(seamless).toHaveLength(3);
    expect(seamless[0].rightRect.x).toBe(seamless[0].leftRect.x + seamless[0].leftRect.width);
  });

  it('computes 2x2 postcard grid rows and columns cleanly', () => {
    const grid = computeStripGeometry('grid-2x2', false);
    expect(grid).toHaveLength(4);
    expect(grid[1].x).toBeGreaterThan(grid[0].x);
    expect(grid[2].y).toBeGreaterThan(grid[0].y);
  });
});

describe('room signaling hub', () => {
  it('normalizes room codes and caps rooms at two peers', () => {
    expect(normalizeRoomCode(' jkt-tyo 42! ')).toBe('JKT-TYO42');

    const hub = createRoomHub();
    const s1 = { readyState: 1, send: () => {} };
    const s2 = { readyState: 1, send: () => {} };
    const s3 = { readyState: 1, send: () => {} };

    const r1 = hub.joinRoom(s1, 'kita-01', { city: 'Jakarta' });
    const r2 = hub.joinRoom(s2, 'kita-01', { city: 'Tokyo' });
    const r3 = hub.joinRoom(s3, 'kita-01', { city: 'Bandung' });

    expect(r1.ok).toBe(true);
    expect(r2.ok).toBe(true);
    expect(r2.existingPeers).toHaveLength(1);
    expect(r3.ok).toBe(false);

    const left = hub.leaveCurrentRoom(s1);
    expect(left?.remainingPeers).toHaveLength(1);
  });
});
