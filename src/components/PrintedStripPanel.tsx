import { useEffect, useState } from 'react';
import { Check, Copy, Download, FileDown, Link2, RotateCcw, Share2 } from 'lucide-react';
import { renderPrintedPhotostrip } from '../canvas/renderPhotostrip';
import { STRIP_LAYOUTS } from '../domain/stripLayout';
import type {
  BoothMode,
  CapturedPair,
  CityProfile,
  PaperToneId,
  StripLayoutId,
} from '../domain/types';

interface PrintedStripPanelProps {
  mode: BoothMode;
  turnRole: 'sender' | 'recipient';
  layoutId: StripLayoutId;
  paperToneId: PaperToneId;
  seamlessCenter: boolean;
  frames: CapturedPair[];
  leftCity: CityProfile;
  rightCity: CityProfile;
  note: string;
  captureDate: Date;
  activeFrameIndex: number;
  onSelectFrameToRetake: (index: number) => void;
  onDownloadPng: () => void;
  onCopyImage: () => Promise<boolean>;
  onShareTurnLink: () => Promise<{ url: string | null; error?: string }>;
  onDownloadTurnFile: () => void;
  onResetFrames: () => void;
}

export function PrintedStripPanel({
  mode,
  turnRole,
  layoutId,
  paperToneId,
  seamlessCenter,
  frames,
  leftCity,
  rightCity,
  note,
  captureDate,
  activeFrameIndex,
  onSelectFrameToRetake,
  onDownloadPng,
  onCopyImage,
  onShareTurnLink,
  onDownloadTurnFile,
  onResetFrames,
}: PrintedStripPanelProps) {
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [copiedImage, setCopiedImage] = useState(false);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [shareError, setShareError] = useState<string | null>(null);
  const [isSharing, setIsSharing] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const layout = STRIP_LAYOUTS[layoutId];
  const leftCapturedCount = frames.filter((f) => Boolean(f.leftDataUrl)).length;
  const bothCapturedCount = frames.filter(
    (f) => Boolean(f.leftDataUrl) && Boolean(f.rightDataUrl)
  ).length;
  const anyCaptured = frames.some((f) => Boolean(f.leftDataUrl) || Boolean(f.rightDataUrl));

  useEffect(() => {
    let cancelled = false;
    const render = async () => {
      const canvas = await renderPrintedPhotostrip({
        layoutId,
        paperToneId,
        seamlessCenter,
        frames,
        leftCity,
        rightCity,
        note,
        captureDate,
      });
      if (!cancelled) {
        setPreviewUrl(canvas.toDataURL('image/png'));
      }
    };
    void render();
    return () => {
      cancelled = true;
    };
  }, [layoutId, paperToneId, seamlessCenter, frames, leftCity, rightCity, note, captureDate]);

  const handleCopyImage = async () => {
    const ok = await onCopyImage();
    if (ok) {
      setCopiedImage(true);
      setTimeout(() => setCopiedImage(false), 1800);
    }
  };

  const handleCreateTurnLink = async () => {
    setIsSharing(true);
    setShareError(null);
    const result = await onShareTurnLink();
    setIsSharing(false);
    if (result.url) {
      setShareUrl(result.url);
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(result.url).catch(() => {});
        setCopiedLink(true);
        setTimeout(() => setCopiedLink(false), 2000);
      }
    } else if (result.error) {
      setShareError(result.error);
    }
  };

  return (
    <aside className="flex w-full shrink-0 flex-col bg-[var(--bg-deep)] p-4 sm:p-5 lg:w-[320px] lg:border-l lg:border-[var(--hairline)]">
      {/* Header */}
      <div className="mb-4 flex items-center justify-between">
        <div>
          <h2 className="text-[14px] font-medium text-[var(--text-primary)]">Lembar cetak</h2>
          <p className="text-[12px] text-[var(--text-muted)]">{layout.label}</p>
        </div>
        <div className="flex items-center gap-2">
          <span className="font-mono-tabular text-[12px] text-[var(--text-secondary)]">
            {mode === 'turn' && turnRole === 'sender'
              ? `${leftCapturedCount}/${layout.frameCount} sisi`
              : `${bothCapturedCount}/${layout.frameCount} lengkap`}
          </span>
          {anyCaptured && (
            <button
              type="button"
              onClick={onResetFrames}
              title="Kosongkan semua frame"
              className="flex h-7 w-7 items-center justify-center rounded-[6px] border border-[var(--hairline)] bg-[var(--bg-card)] text-[var(--text-muted)] transition-colors duration-150 hover:text-[var(--text-primary)]"
            >
              <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.5} />
            </button>
          )}
        </div>
      </div>

      {/* Physical Printed Strip Sheet Moment */}
      <div className="flex min-h-0 flex-1 flex-col items-center justify-between gap-3 overflow-hidden rounded-[12px] border border-[var(--hairline)] bg-[#141311] p-4">
        {previewUrl ? (
          <div className="flex min-h-0 w-full flex-1 items-center justify-center overflow-hidden">
            <img
              src={previewUrl}
              alt="Pratinjau lembar cetak photostrip Dua Kota"
              className="max-h-[420px] w-auto max-w-full rounded-[4px] object-contain shadow-[0_12px_32px_rgba(0,0,0,0.48)] lg:max-h-full"
            />
          </div>
        ) : (
          <div className="flex min-h-[160px] w-full flex-1 items-center justify-center text-[13px] text-[var(--text-muted)]">
            Menyiapkan pratinjau
          </div>
        )}

        {/* Quick slot retouch bar */}
        <div className="w-full shrink-0">
          <div className="mb-1.5 flex items-center justify-between text-[12px] text-[var(--text-muted)]">
            <span>Pilih frame untuk ulang</span>
            <span className="font-mono-tabular">0{activeFrameIndex + 1}</span>
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {frames.map((pair, idx) => {
              const isSelected = activeFrameIndex === idx;
              const isFilled = Boolean(pair.leftDataUrl) && Boolean(pair.rightDataUrl);
              const isHalf = Boolean(pair.leftDataUrl) || Boolean(pair.rightDataUrl);
              return (
                <button
                  key={pair.index}
                  type="button"
                  onClick={() => onSelectFrameToRetake(idx)}
                  className={`flex h-8 items-center justify-center gap-1.5 rounded-[6px] border text-[12px] font-mono-tabular transition-[background-color,border-color,color] duration-150 ${
                    isSelected
                      ? 'border-[var(--accent)] bg-[var(--bg-raised)] text-[var(--text-primary)]'
                      : 'border-[var(--hairline)] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:border-[var(--hairline-strong)]'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      isFilled
                        ? 'bg-[var(--positive)]'
                        : isHalf
                          ? 'bg-[var(--accent)]'
                          : 'bg-[var(--text-muted)]/40'
                    }`}
                  />
                  <span>0{idx + 1}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Export / Share Actions */}
      <div className="mt-4 flex flex-col gap-2">
        {mode === 'turn' && turnRole === 'sender' && (
          <div className="mb-1 rounded-[10px] border border-[var(--hairline)] bg-[var(--bg-card)] p-3">
            <p className="mb-2 text-[12px] leading-relaxed text-[var(--text-secondary)]">
              Setelah sisi kiri terisi, buat tautan atau unduh berkas giliran agar pasangan bisa melengkapi sisi kanan.
            </p>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={handleCreateTurnLink}
                disabled={leftCapturedCount === 0 || isSharing}
                className="flex h-9 w-full items-center justify-center gap-2 rounded-[8px] bg-[var(--accent)] px-3 text-[13px] font-medium text-[#161513] transition-[background-color,opacity] duration-150 hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Share2 className="h-4 w-4" strokeWidth={1.5} />
                <span>{isSharing ? 'Menyimpan sesi...' : 'Buat tautan giliran'}</span>
              </button>

              <button
                type="button"
                onClick={onDownloadTurnFile}
                disabled={leftCapturedCount === 0}
                className="flex h-8 w-full items-center justify-center gap-2 rounded-[8px] border border-[var(--hairline)] bg-[var(--bg-raised)] px-3 text-[12px] font-medium text-[var(--text-primary)] transition-colors duration-150 hover:border-[var(--hairline-strong)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <FileDown className="h-3.5 w-3.5" strokeWidth={1.5} />
                <span>Unduh berkas .ldrbooth</span>
              </button>
            </div>

            {shareUrl && (
              <div className="mt-2.5 flex items-center gap-1.5 rounded-[6px] border border-[var(--hairline)] bg-[var(--bg-deep)] px-2.5 py-1.5">
                <Link2 className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" strokeWidth={1.5} />
                <input
                  type="text"
                  readOnly
                  value={shareUrl}
                  aria-label="Tautan giliran"
                  className="w-full bg-transparent font-mono-tabular text-[11px] text-[var(--text-secondary)] outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(shareUrl).catch(() => {});
                    setCopiedLink(true);
                    setTimeout(() => setCopiedLink(false), 1800);
                  }}
                  className="shrink-0 text-[11px] font-medium text-[var(--accent)]"
                >
                  {copiedLink ? 'Tersalin' : 'Salin'}
                </button>
              </div>
            )}

            {shareError && (
              <p className="mt-2 text-[12px] text-[var(--negative)]">{shareError}</p>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={onDownloadPng}
          disabled={!anyCaptured}
          className="flex h-10 w-full items-center justify-center gap-2 rounded-[8px] bg-[var(--text-primary)] px-4 text-[13px] font-medium text-[#161513] transition-[background-color,opacity,transform] duration-150 ease-[var(--ease-booth)] hover:bg-[#e5ded0] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Download className="h-4 w-4" strokeWidth={1.5} />
          <span>Unduh PNG resolusi penuh</span>
        </button>

        <button
          type="button"
          onClick={handleCopyImage}
          disabled={!anyCaptured}
          className="flex h-9 w-full items-center justify-center gap-2 rounded-[8px] border border-[var(--hairline)] bg-[var(--bg-card)] px-4 text-[13px] font-medium text-[var(--text-primary)] transition-colors duration-150 hover:bg-[var(--bg-raised)] disabled:cursor-not-allowed disabled:opacity-40"
        >
          {copiedImage ? (
            <>
              <Check className="h-4 w-4 text-[var(--positive)]" strokeWidth={1.5} />
              <span>Disalin ke papan klip</span>
            </>
          ) : (
            <>
              <Copy className="h-4 w-4 text-[var(--text-secondary)]" strokeWidth={1.5} />
              <span>Salin gambar ke papan klip</span>
            </>
          )}
        </button>
      </div>
    </aside>
  );
}
