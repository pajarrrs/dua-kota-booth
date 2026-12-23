import {
  analyzeFrameLighting,
  applyNaturalGradeToPixels,
  type FrameLightingStats,
} from '../domain/colorPipeline';
import { computeStripGeometry, PAPER_TONES, STRIP_LAYOUTS } from '../domain/stripLayout';
import { formatCityClock, formatStripDate, formatTimeDifference } from '../domain/timezone';
import type {
  CapturedPair,
  CityProfile,
  NaturalFilterId,
  PaperToneId,
  StripLayoutId,
  ToneAdjustments,
} from '../domain/types';

export interface CaptureGradeOptions {
  filterId: NaturalFilterId;
  adjustments: ToneAdjustments;
  mirror: boolean;
  seed?: number;
}

function getSourceDimensions(source: HTMLVideoElement | HTMLImageElement) {
  if (source instanceof HTMLVideoElement) {
    return {
      width: source.videoWidth || 1280,
      height: source.videoHeight || 720,
    };
  }
  return {
    width: source.naturalWidth || source.width || 1280,
    height: source.naturalHeight || source.height || 720,
  };
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  srcWidth: number,
  srcHeight: number,
  destX: number,
  destY: number,
  destWidth: number,
  destHeight: number,
  mirror = false
) {
  if (srcWidth === 0 || srcHeight === 0 || destWidth === 0 || destHeight === 0) return;

  const srcRatio = srcWidth / srcHeight;
  const destRatio = destWidth / destHeight;

  let sx = 0;
  let sy = 0;
  let sWidth = srcWidth;
  let sHeight = srcHeight;

  if (srcRatio > destRatio) {
    sWidth = srcHeight * destRatio;
    sx = (srcWidth - sWidth) / 2;
  } else {
    sHeight = srcWidth / destRatio;
    sy = (srcHeight - sHeight) / 2;
  }

  ctx.save();
  if (mirror) {
    ctx.translate(destX + destWidth, destY);
    ctx.scale(-1, 1);
    ctx.drawImage(source, sx, sy, sWidth, sHeight, 0, 0, destWidth, destHeight);
  } else {
    ctx.drawImage(source, sx, sy, sWidth, sHeight, destX, destY, destWidth, destHeight);
  }
  ctx.restore();
}

export function captureGradedDataUrl(
  source: HTMLVideoElement | HTMLImageElement,
  targetWidth: number,
  targetHeight: number,
  options: CaptureGradeOptions
): string {
  const { width: srcWidth, height: srcHeight } = getSourceDimensions(source);
  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return '';
  }

  drawCoverImage(
    ctx,
    source,
    srcWidth,
    srcHeight,
    0,
    0,
    targetWidth,
    targetHeight,
    options.mirror
  );

  const imageData = ctx.getImageData(0, 0, targetWidth, targetHeight);
  applyNaturalGradeToPixels(
    imageData.data,
    options.filterId,
    options.adjustments,
    options.seed ?? 23
  );
  ctx.putImageData(imageData, 0, 0);

  return canvas.toDataURL('image/jpeg', 0.93);
}

export function sampleSourceLighting(
  source: HTMLVideoElement | HTMLImageElement
): FrameLightingStats | null {
  const { width: srcWidth, height: srcHeight } = getSourceDimensions(source);
  if (srcWidth === 0 || srcHeight === 0) return null;

  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  drawCoverImage(ctx, source, srcWidth, srcHeight, 0, 0, 64, 64, false);
  const imageData = ctx.getImageData(0, 0, 64, 64);
  return analyzeFrameLighting(imageData.data);
}

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Gagal memuat gambar'));
    img.src = src;
  });
}

export interface RenderStripOptions {
  layoutId: StripLayoutId;
  paperToneId: PaperToneId;
  seamlessCenter: boolean;
  frames: CapturedPair[];
  leftCity: CityProfile;
  rightCity: CityProfile;
  note: string;
  captureDate: Date;
}

function drawRoundedSlot(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radii: [number, number, number, number],
  image: HTMLImageElement | null,
  slotBackground: string,
  borderColor: string,
  emptyLabel: string,
  mutedColor: string
) {
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, radii);
  ctx.clip();

  if (image) {
    drawCoverImage(
      ctx,
      image,
      image.naturalWidth || image.width,
      image.naturalHeight || image.height,
      x,
      y,
      width,
      height,
      false
    );
  } else {
    ctx.fillStyle = slotBackground;
    ctx.fillRect(x, y, width, height);
    ctx.fillStyle = mutedColor;
    ctx.font = '500 22px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(emptyLabel, x + width / 2, y + height / 2);
  }
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, radii);
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();
}

export async function renderPrintedPhotostrip(
  options: RenderStripOptions
): Promise<HTMLCanvasElement> {
  const layout = STRIP_LAYOUTS[options.layoutId];
  const tone = PAPER_TONES[options.paperToneId];
  const rects = computeStripGeometry(options.layoutId, options.seamlessCenter);

  const canvas = document.createElement('canvas');
  canvas.width = layout.canvasWidth;
  canvas.height = layout.canvasHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  // Base archival paper tone
  ctx.fillStyle = tone.background;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle paper fiber dot texture (very light, organic tactile feel)
  ctx.save();
  ctx.fillStyle = tone.ink;
  ctx.globalAlpha = 0.018;
  for (let y = 0; y < canvas.height; y += 6) {
    for (let x = (y % 12 === 0 ? 0 : 3); x < canvas.width; x += 6) {
      if (((x * 37 + y * 17) % 11) === 0) {
        ctx.fillRect(x, y, 1.5, 1.5);
      }
    }
  }
  ctx.restore();

  // Preload all captured image data URLs in parallel
  const loadedImages = await Promise.all(
    rects.map(async (rect) => {
      const pair = options.frames[rect.index];
      const [leftImg, rightImg] = await Promise.all([
        pair?.leftDataUrl ? loadImageElement(pair.leftDataUrl).catch(() => null) : null,
        pair?.rightDataUrl ? loadImageElement(pair.rightDataUrl).catch(() => null) : null,
      ]);
      return { rect, leftImg, rightImg };
    })
  );

  const r = layout.frameRadius;
  const leftRadii: [number, number, number, number] = options.seamlessCenter
    ? [r, 0, 0, r]
    : [r, r, r, r];
  const rightRadii: [number, number, number, number] = options.seamlessCenter
    ? [0, r, r, 0]
    : [r, r, r, r];

  for (const item of loadedImages) {
    const { rect, leftImg, rightImg } = item;
    const frameNum = String(rect.index + 1).padStart(2, '0');

    drawRoundedSlot(
      ctx,
      rect.leftRect.x,
      rect.leftRect.y,
      rect.leftRect.width,
      rect.leftRect.height,
      leftRadii,
      leftImg,
      tone.slotBackground,
      tone.border,
      `${frameNum}A`,
      tone.muted
    );

    drawRoundedSlot(
      ctx,
      rect.rightRect.x,
      rect.rightRect.y,
      rect.rightRect.width,
      rect.rightRect.height,
      rightRadii,
      rightImg,
      tone.slotBackground,
      tone.border,
      `${frameNum}B`,
      tone.muted
    );
  }

  // Signature two-city timezone footer rule
  const footerTop = layout.canvasHeight - layout.footerHeight + 24;
  const leftEdge = layout.paddingX;
  const rightEdge = layout.canvasWidth - layout.paddingX;
  const centerX = layout.canvasWidth / 2;

  ctx.save();
  ctx.strokeStyle = tone.border;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(leftEdge, footerTop);
  ctx.lineTo(rightEdge, footerTop);
  ctx.stroke();

  const leftTime = formatCityClock(options.captureDate, options.leftCity.timeZone);
  const rightTime = formatCityClock(options.captureDate, options.rightCity.timeZone);
  const diffLabel = formatTimeDifference(
    options.leftCity.timeZone,
    options.rightCity.timeZone,
    options.captureDate
  );
  const dateLabel = formatStripDate(options.captureDate, options.leftCity.timeZone);

  const row1Y = footerTop + 44;
  ctx.fillStyle = tone.ink;
  ctx.font = '500 24px "Instrument Sans", sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(`${options.leftCity.label || 'Kota Kamu'}  ${leftTime}`, leftEdge, row1Y);

  ctx.textAlign = 'right';
  ctx.fillText(`${rightTime}  ${options.rightCity.label || 'Pasangan'}`, rightEdge, row1Y);

  // Center time difference marker
  ctx.fillStyle = tone.accentLine;
  ctx.fillRect(centerX - 18, row1Y - 10, 36, 2);

  ctx.fillStyle = tone.muted;
  ctx.font = '400 18px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.fillText(diffLabel, centerX, row1Y + 26);

  const row2Y = row1Y + 56;
  ctx.fillStyle = tone.muted;
  ctx.font = '400 19px "JetBrains Mono", monospace';
  ctx.textAlign = 'left';
  ctx.fillText(dateLabel, leftEdge, row2Y);

  if (options.note.trim()) {
    ctx.fillStyle = tone.ink;
    ctx.font = '400 20px "Instrument Sans", sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(options.note.trim().slice(0, 42), rightEdge, row2Y);
  }

  ctx.restore();
  return canvas;
}
