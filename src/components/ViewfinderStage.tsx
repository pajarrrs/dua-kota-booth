import { useRef, type RefObject } from 'react';
import {
  ArrowLeftRight,
  Camera,
  Monitor,
  Play,
  Timer,
  Upload,
} from 'lucide-react';
import { buildCssFilterString } from '../domain/colorPipeline';
import { formatCityClock } from '../domain/timezone';
import type {
  BoothMode,
  CapturedPair,
  CityProfile,
  GuideModeId,
  NaturalFilterId,
  ToneAdjustments,
} from '../domain/types';
import type { LiveConnectionState } from '../services/roomClient';
import { PoseGuidesOverlay } from './PoseGuidesOverlay';
import { StreamVideo } from './StreamVideo';

interface ViewfinderStageProps {
  mode: BoothMode;
  turnRole: 'sender' | 'recipient';
  selfStream: MediaStream | null;
  partnerStream: MediaStream | null;
  partnerPreviewUrl: string | null;
  selfVideoRef: RefObject<HTMLVideoElement | null>;
  partnerVideoRef: RefObject<HTMLVideoElement | null>;
  selfUploadedPhotos: string[];
  partnerUploadedPhotos: string[];
  frames: CapturedPair[];
  activeFrameIndex: number;
  totalFrames: number;
  mirrorSelf: boolean;
  seamlessCenter: boolean;
  filterId: NaturalFilterId;
  selfAdjustments: ToneAdjustments;
  partnerAdjustments: ToneAdjustments;
  guideMode: GuideModeId;
  onGuideModeChange: (mode: GuideModeId) => void;
  timerSeconds: 0 | 3 | 5;
  onTimerSecondsChange: (sec: 0 | 3 | 5) => void;
  countdownValue: number | null;
  isCapturingSequence: boolean;
  flashActive: boolean;
  leftCity: CityProfile;
  rightCity: CityProfile;
  now: Date;
  liveState: LiveConnectionState;
  roomCode: string;
  onStartCamera: () => void;
  onUploadSelfPhotos: (files: FileList) => void;
  onUploadPartnerPhotos: (files: FileList) => void;
  onStartPartnerScreenCapture: () => void;
  onSwapSides: () => void;
  onCaptureSingleFrame: () => void;
  onCaptureAllFrames: () => void;
}

const GUIDE_OPTIONS: Array<{ id: GuideModeId; label: string }> = [
  { id: 'none', label: 'Polos' },
  { id: 'center-line', label: 'Garis tengah' },
  { id: 'eye-level', label: 'Bahu sejajar' },
  { id: 'connect-hands', label: 'Tangan bertemu' },
];

export function ViewfinderStage({
  mode,
  turnRole,
  selfStream,
  partnerStream,
  partnerPreviewUrl,
  selfVideoRef,
  partnerVideoRef,
  selfUploadedPhotos,
  partnerUploadedPhotos,
  frames,
  activeFrameIndex,
  totalFrames,
  mirrorSelf,
  seamlessCenter,
  filterId,
  selfAdjustments,
  partnerAdjustments,
  guideMode,
  onGuideModeChange,
  timerSeconds,
  onTimerSecondsChange,
  countdownValue,
  isCapturingSequence,
  flashActive,
  leftCity,
  rightCity,
  now,
  liveState,
  roomCode,
  onStartCamera,
  onUploadSelfPhotos,
  onUploadPartnerPhotos,
  onStartPartnerScreenCapture,
  onSwapSides,
  onCaptureSingleFrame,
  onCaptureAllFrames,
}: ViewfinderStageProps) {
  const selfInputRef = useRef<HTMLInputElement>(null);
  const partnerInputRef = useRef<HTMLInputElement>(null);
  const selfFilterCss = buildCssFilterString(filterId, selfAdjustments);
  const partnerFilterCss = buildCssFilterString(filterId, partnerAdjustments);

  const selfUploadedUrl =
    selfUploadedPhotos[activeFrameIndex] ?? selfUploadedPhotos[0] ?? null;
  const partnerUploadedUrl =
    partnerUploadedPhotos[activeFrameIndex] ?? partnerUploadedPhotos[0] ?? null;
  const activePair = frames[activeFrameIndex];

  const isRecipientTurn = mode === 'turn' && turnRole === 'recipient';
  const isSenderTurn = mode === 'turn' && turnRole === 'sender';

  // Left half shows sender's locked frame when recipient is completing, otherwise user's camera/photo
  const leftClock = formatCityClock(now, leftCity.timeZone);
  const rightClock = formatCityClock(now, rightCity.timeZone);

  const renderSelfMedia = (side: 'left' | 'right') => {
    if (selfStream) {
      return (
        <StreamVideo
          videoRef={selfVideoRef}
          stream={selfStream}
          className="h-full w-full object-cover"
          style={{
            filter: selfFilterCss,
            transform: mirrorSelf ? 'scaleX(-1)' : undefined,
          }}
        />
      );
    }

    if (selfUploadedUrl) {
      return (
        <img
          src={selfUploadedUrl}
          alt={`Pratinjau foto sisi ${side === 'left' ? 'kiri' : 'kanan'}`}
          className="h-full w-full object-cover"
          style={{ filter: selfFilterCss }}
        />
      );
    }

    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-2.5 p-2.5 text-center sm:gap-3 sm:p-6">
        <div className="flex h-9 w-9 items-center justify-center rounded-[10px] border border-[var(--hairline)] bg-[var(--bg-card)] text-[var(--text-secondary)] sm:h-10 sm:w-10">
          <Camera className="h-4 w-4 sm:h-5 sm:w-5" strokeWidth={1.5} />
        </div>
        <div className="max-w-[200px]">
          <p className="text-[12px] font-medium text-[var(--text-primary)] sm:text-[13px]">
            Sisi kamu siap
          </p>
          <p className="mt-1 hidden text-[12px] text-[var(--text-muted)] sm:block">
            Nyalakan kamera atau pilih foto dari perangkat
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={onStartCamera}
            className="h-8 rounded-[8px] bg-[var(--text-primary)] px-2.5 text-[11px] font-medium text-[#161513] hover:bg-[#e5ded0] sm:px-3 sm:text-[12px]"
          >
            Nyalakan kamera
          </button>
          <button
            type="button"
            onClick={() => selfInputRef.current?.click()}
            className="h-8 rounded-[8px] border border-[var(--hairline)] bg-[var(--bg-card)] px-2.5 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] sm:px-3 sm:text-[12px]"
          >
            Pilih foto
          </button>
        </div>
      </div>
    );
  };

  const renderLeftSlot = () => {
    if (isRecipientTurn) {
      if (activePair?.leftDataUrl) {
        return (
          <img
            src={activePair.leftDataUrl}
            alt="Pose pengirim di sisi kiri"
            className="h-full w-full object-cover"
          />
        );
      }
      return (
        <div className="flex h-full w-full flex-col items-center justify-center p-6 text-center">
          <p className="text-[13px] font-medium text-[var(--text-primary)]">
            Belum ada foto pengirim
          </p>
          <p className="mt-1 max-w-[210px] text-[12px] text-[var(--text-muted)]">
            Buka tautan giliran dari pasangan atau muat berkas .ldrbooth
          </p>
        </div>
      );
    }

    return renderSelfMedia('left');
  };

  const renderRightSlot = () => {
    if (isRecipientTurn) {
      return renderSelfMedia('right');
    }

    if (isSenderTurn) {
      return (
        <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-6 text-center">
          <span className="font-mono-tabular text-[12px] text-[var(--text-muted)]">
            Slot 0{activeFrameIndex + 1}B
          </span>
          <p className="max-w-[200px] text-[13px] text-[var(--text-secondary)]">
            Diisi pasangan setelah tautan giliran dikirim
          </p>
        </div>
      );
    }

    if (mode === 'live') {
      if (partnerStream) {
        return (
          <StreamVideo
            videoRef={partnerVideoRef}
            stream={partnerStream}
            className="h-full w-full object-cover"
            style={{ filter: partnerFilterCss }}
          />
        );
      }
      if (partnerPreviewUrl) {
        return (
          <img
            src={partnerPreviewUrl}
            alt="Pratinjau kamera pasangan"
            className="h-full w-full object-cover"
            style={{ filter: partnerFilterCss }}
          />
        );
      }
      return (
        <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-3 text-center sm:p-6">
          <p className="text-[12px] font-medium text-[var(--text-primary)] sm:text-[13px]">
            {liveState === 'connected'
              ? 'Pasangan sudah terhubung'
              : liveState === 'waiting'
                ? `Menunggu di ruang ${roomCode}`
                : liveState === 'connecting'
                  ? 'Menghubungkan ruang...'
                  : 'Kamera pasangan'}
          </p>
          <p className="hidden max-w-[220px] text-[12px] text-[var(--text-muted)] sm:block">
            {liveState === 'connected'
              ? 'Menunggu pasangan menyalakan kamera, atau kamu bisa langsung jepret bersama'
              : liveState === 'waiting'
                ? 'Bagikan kode ruang atau salin tautan agar pasangan langsung bergabung'
                : 'Masuk ruang live untuk melihat kamera pasangan secara langsung'}
          </p>
        </div>
      );
    }

    // Solo mode partner side
    if (partnerStream) {
      return (
        <StreamVideo
          videoRef={partnerVideoRef}
          stream={partnerStream}
          className="h-full w-full object-cover"
          style={{ filter: partnerFilterCss }}
        />
      );
    }

    if (partnerUploadedUrl) {
      return (
        <img
          src={partnerUploadedUrl}
          alt="Foto pasangan di sisi kanan"
          className="h-full w-full object-cover"
          style={{ filter: partnerFilterCss }}
        />
      );
    }

    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-2.5 p-2.5 text-center sm:gap-3 sm:p-6">
        <div className="flex h-9 w-9 items-center justify-center rounded-[10px] border border-[var(--hairline)] bg-[var(--bg-card)] text-[var(--text-secondary)] sm:h-10 sm:w-10">
          <Upload className="h-4 w-4 sm:h-5 sm:w-5" strokeWidth={1.5} />
        </div>
        <div className="max-w-[210px]">
          <p className="text-[12px] font-medium text-[var(--text-primary)] sm:text-[13px]">
            Sisi pasangan
          </p>
          <p className="mt-1 hidden text-[12px] text-[var(--text-muted)] sm:block">
            Unggah 1–4 foto pasangan atau tangkap jendela video call
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => partnerInputRef.current?.click()}
            className="h-8 rounded-[8px] border border-[var(--hairline)] bg-[var(--bg-raised)] px-2.5 text-[11px] font-medium text-[var(--text-primary)] hover:border-[var(--hairline-strong)] sm:px-3 sm:text-[12px]"
          >
            Unggah foto
          </button>
          <button
            type="button"
            onClick={onStartPartnerScreenCapture}
            className="hidden h-8 items-center gap-1.5 rounded-[8px] border border-[var(--hairline)] bg-[var(--bg-card)] px-3 text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] sm:flex"
          >
            <Monitor className="h-3.5 w-3.5" strokeWidth={1.5} />
            <span>Layar call</span>
          </button>
        </div>
      </div>
    );
  };

  return (
    <main className="flex flex-1 flex-col items-center justify-start overflow-y-auto bg-[var(--bg-page)] px-3 py-4 sm:px-4 sm:py-6 lg:justify-center lg:px-6">
      <input
        ref={selfInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onUploadSelfPhotos(e.target.files);
            e.target.value = '';
          }
        }}
      />
      <input
        ref={partnerInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onUploadPartnerPhotos(e.target.files);
            e.target.value = '';
          }
        }}
      />
      <div className="flex w-full max-w-[780px] flex-col gap-4">
        {/* Viewfinder top toolbar: Pose Guides + Timer */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-0.5 rounded-[8px] border border-[var(--hairline)] bg-[var(--bg-card)] p-1">
            {GUIDE_OPTIONS.map((option) => {
              const active = guideMode === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => onGuideModeChange(option.id)}
                  className={`h-7 whitespace-nowrap rounded-[5px] px-2 text-[12px] transition-colors ${
                    active
                      ? 'bg-[var(--bg-raised)] text-[var(--text-primary)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5">
            <div className="flex items-center gap-0.5 rounded-[8px] border border-[var(--hairline)] bg-[var(--bg-card)] p-1">
              <Timer className="mx-1 h-3.5 w-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
              {([0, 3, 5] as const).map((sec) => {
                const active = timerSeconds === sec;
                return (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => onTimerSecondsChange(sec)}
                    className={`h-7 whitespace-nowrap rounded-[5px] px-2 font-mono-tabular text-[12px] transition-colors ${
                      active
                        ? 'bg-[var(--bg-raised)] text-[var(--text-primary)]'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
                    }`}
                  >
                    {sec === 0 ? 'Langsung' : `${sec}d`}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={onSwapSides}
              title="Tukar posisi kota kiri dan kanan"
              className="flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[8px] border border-[var(--hairline)] bg-[var(--bg-card)] px-2.5 text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" strokeWidth={1.5} />
              <span className="hidden xl:inline">Tukar</span>
            </button>
          </div>
        </div>

        {/* Optical Darkroom Viewfinder Frame */}
        <div className="relative overflow-hidden rounded-[16px] border border-[var(--hairline)] bg-[var(--bg-card)] p-2">
          {/* City Header inside Bezel */}
          <div className="mb-2 flex items-center justify-between px-2 pt-0.5 text-[12px]">
            <div className="flex items-center gap-2">
              <span className="font-medium text-[var(--text-primary)]">{leftCity.label}</span>
              <span className="font-mono-tabular text-[var(--text-muted)]">{leftClock}</span>
            </div>

            <span className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
              Frame 0{activeFrameIndex + 1} / 0{totalFrames}
            </span>

            <div className="flex items-center gap-2">
              <span className="font-mono-tabular text-[var(--text-muted)]">{rightClock}</span>
              <span className="font-medium text-[var(--text-primary)]">{rightCity.label}</span>
            </div>
          </div>

          {/* Dual-Camera Stage */}
          <div
            className={`relative grid aspect-[4/3] w-full grid-cols-2 overflow-hidden rounded-[8px] bg-[#11100e] sm:aspect-[16/10] ${
              seamlessCenter ? 'gap-0' : 'gap-1.5 sm:gap-2'
            }`}
          >
            <div className="relative h-full w-full overflow-hidden bg-[#171513]">
              {renderLeftSlot()}
            </div>
            <div className="relative h-full w-full overflow-hidden bg-[#171513]">
              {renderRightSlot()}
            </div>

            {/* Subtle pose alignment guide */}
            <PoseGuidesOverlay mode={guideMode} />

            {/* Countdown overlay */}
            {countdownValue !== null && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/30">
                <div className="flex h-20 w-20 items-center justify-center rounded-full border border-[var(--hairline-strong)] bg-[#161513]/85 font-mono-tabular text-[36px] font-medium text-[var(--text-primary)]">
                  {countdownValue}
                </div>
              </div>
            )}

            {/* Shutter flash */}
            {flashActive && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-[#f6f1e7] opacity-80 transition-opacity duration-150"
              />
            )}
          </div>
        </div>

        {/* Bottom Shutter Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[var(--hairline)] bg-[var(--bg-card)] px-4 py-3">
          <div className="flex flex-col">
            <span className="text-[13px] font-medium text-[var(--text-primary)]">
              {isCapturingSequence
                ? `Mengambil frame 0${activeFrameIndex + 1} dari 0${totalFrames}`
                : `Siap memotret frame 0${activeFrameIndex + 1}`}
            </span>
            <span className="text-[12px] text-[var(--text-muted)]">
              {mode === 'live'
                ? 'Tombol jepret menyinkronkan kedua layar secara bersamaan'
                : mode === 'turn' && turnRole === 'sender'
                  ? 'Mengisi sisi kiri terlebih dahulu sebelum dikirim ke pasangan'
                  : mode === 'turn' && turnRole === 'recipient'
                    ? 'Sesuaikan posisimu di sisi kanan mengikuti foto sisi kiri'
                    : 'Menggabungkan sisi kiri dan sisi kanan menjadi satu frame'}
            </span>
          </div>

          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:items-center">
            <button
              type="button"
              onClick={onCaptureSingleFrame}
              disabled={isCapturingSequence}
              className="flex h-10 items-center justify-center gap-2 rounded-[8px] border border-[var(--hairline-strong)] bg-[var(--bg-raised)] px-3 text-[13px] font-medium text-[var(--text-primary)] transition-[background-color,transform] duration-150 hover:bg-[#2e2b27] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 sm:px-4"
            >
              <Camera className="h-4 w-4" strokeWidth={1.5} />
              <span>Jepret 0{activeFrameIndex + 1}</span>
            </button>

            <button
              type="button"
              onClick={onCaptureAllFrames}
              disabled={isCapturingSequence}
              className="flex h-10 items-center justify-center gap-2 rounded-[8px] bg-[var(--accent)] px-3 text-[13px] font-medium text-[#161513] transition-[background-color,transform] duration-150 hover:bg-[var(--accent-hover)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 sm:px-4"
            >
              <Play className="h-4 w-4 fill-current" strokeWidth={1.5} />
              <span>
                {totalFrames === 1 ? 'Ambil foto' : `Ambil semua (${totalFrames})`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </main>
  );
}
