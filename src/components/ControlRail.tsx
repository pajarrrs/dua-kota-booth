import { useRef } from 'react';
import {
  Camera,
  FlipHorizontal2,
  FolderOpen,
  Link2,
  Monitor,
  RefreshCw,
  SunMedium,
  Upload,
  Users,
} from 'lucide-react';
import { NATURAL_FILTERS } from '../domain/colorPipeline';
import { PAPER_TONES, STRIP_LAYOUTS } from '../domain/stripLayout';
import { CITY_PRESETS } from '../domain/timezone';
import type {
  BoothMode,
  CityProfile,
  NaturalFilterId,
  PaperToneId,
  StripLayoutId,
  ToneAdjustments,
} from '../domain/types';
import type { CameraStatus, VideoDeviceOption } from '../hooks/useCamera';
import type { LiveConnectionState } from '../services/roomClient';

interface ControlRailProps {
  mode: BoothMode;
  turnRole: 'sender' | 'recipient';
  onTurnRoleChange: (role: 'sender' | 'recipient') => void;
  cameraStatus: CameraStatus;
  cameraError: string | null;
  devices: VideoDeviceOption[];
  selectedDeviceId: string;
  onStartCamera: (deviceId?: string) => void;
  onStopCamera: () => void;
  mirrorSelf: boolean;
  onToggleMirror: () => void;
  onUploadSelfPhotos: (files: FileList) => void;
  onUploadPartnerPhotos: (files: FileList) => void;
  partnerStreamStatus: CameraStatus;
  onStartPartnerScreenCapture: () => void;
  onStopPartnerScreenCapture: () => void;
  onImportTurnFile: (file: File) => void;
  roomCode: string;
  onRoomCodeChange: (code: string) => void;
  liveState: LiveConnectionState;
  liveMessage: string | null;
  onJoinRoom: () => void;
  onLeaveRoom: () => void;
  onCopyRoomLink: () => void;
  filterId: NaturalFilterId;
  onFilterChange: (id: NaturalFilterId) => void;
  adjustments: ToneAdjustments;
  onAdjustmentsChange: (next: ToneAdjustments) => void;
  onResetAdjustments: () => void;
  onMatchPartnerLighting: () => void;
  canMatchLighting: boolean;
  matchStatusText: string | null;
  layoutId: StripLayoutId;
  onLayoutChange: (id: StripLayoutId) => void;
  paperToneId: PaperToneId;
  onPaperToneChange: (id: PaperToneId) => void;
  seamlessCenter: boolean;
  onToggleSeamlessCenter: () => void;
  leftCity: CityProfile;
  rightCity: CityProfile;
  onLeftCityChange: (city: CityProfile) => void;
  onRightCityChange: (city: CityProfile) => void;
  note: string;
  onNoteChange: (note: string) => void;
}

function findPresetIndex(city: CityProfile): string {
  const idx = CITY_PRESETS.findIndex(
    (item) => item.label === city.label && item.timeZone === city.timeZone
  );
  return idx >= 0 ? String(idx) : 'custom';
}

export function ControlRail({
  mode,
  turnRole,
  onTurnRoleChange,
  cameraStatus,
  cameraError,
  devices,
  selectedDeviceId,
  onStartCamera,
  onStopCamera,
  mirrorSelf,
  onToggleMirror,
  onUploadSelfPhotos,
  onUploadPartnerPhotos,
  partnerStreamStatus,
  onStartPartnerScreenCapture,
  onStopPartnerScreenCapture,
  onImportTurnFile,
  roomCode,
  onRoomCodeChange,
  liveState,
  liveMessage,
  onJoinRoom,
  onLeaveRoom,
  onCopyRoomLink,
  filterId,
  onFilterChange,
  adjustments,
  onAdjustmentsChange,
  onResetAdjustments,
  onMatchPartnerLighting,
  canMatchLighting,
  matchStatusText,
  layoutId,
  onLayoutChange,
  paperToneId,
  onPaperToneChange,
  seamlessCenter,
  onToggleSeamlessCenter,
  leftCity,
  rightCity,
  onLeftCityChange,
  onRightCityChange,
  note,
  onNoteChange,
}: ControlRailProps) {
  const selfInputRef = useRef<HTMLInputElement>(null);
  const partnerInputRef = useRef<HTMLInputElement>(null);
  const turnFileInputRef = useRef<HTMLInputElement>(null);

  const activePreset = NATURAL_FILTERS.find((item) => item.id === filterId) ?? NATURAL_FILTERS[0];

  const generateRandomCode = () => {
    const words = ['SENJA', 'HUJAN', 'MALAM', 'PAGI', 'TEMU', 'RINDU'];
    const word = words[Math.floor(Math.random() * words.length)];
    const num = String(10 + Math.floor(Math.random() * 89));
    onRoomCodeChange(`${word}-${num}`);
  };

  return (
    <aside className="flex w-full shrink-0 flex-col gap-6 border-b border-[var(--hairline)] bg-[var(--bg-deep)] p-5 lg:w-[300px] lg:overflow-y-auto lg:border-b-0 lg:border-r">
      {/* Hidden file inputs */}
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
      <input
        ref={turnFileInputRef}
        type="file"
        accept=".ldrbooth,.json,application/json"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            onImportTurnFile(file);
            e.target.value = '';
          }
        }}
      />

      {/* Section 1: Mode & Sources */}
      <section className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-[12px] font-medium text-[var(--text-muted)]">
            {mode === 'live'
              ? 'Ruang live berdua'
              : mode === 'turn'
                ? 'Giliran berdua'
                : 'Sumber kamera dan foto'}
          </h2>
        </div>

        {/* Live Room Controls */}
        {mode === 'live' && (
          <div className="flex flex-col gap-2 rounded-[10px] border border-[var(--hairline)] bg-[var(--bg-card)] p-3">
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={roomCode}
                onChange={(e) => onRoomCodeChange(e.target.value.toUpperCase())}
                placeholder="Kode ruang"
                aria-label="Kode ruang"
                className="h-8 w-full rounded-[6px] border border-[var(--hairline)] bg-[var(--bg-deep)] px-2.5 font-mono-tabular text-[13px] text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
              />
              <button
                type="button"
                onClick={generateRandomCode}
                title="Buat kode acak"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px] border border-[var(--hairline)] bg-[var(--bg-raised)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.5} />
              </button>
            </div>

            <div className="flex items-center gap-2">
              {liveState === 'waiting' || liveState === 'connected' || liveState === 'connecting' ? (
                <>
                  <button
                    type="button"
                    onClick={onLeaveRoom}
                    className="h-8 flex-1 rounded-[6px] border border-[var(--hairline)] bg-[var(--bg-raised)] text-[12px] font-medium text-[var(--text-primary)] hover:border-[var(--hairline-strong)]"
                  >
                    Keluar ruang
                  </button>
                  <button
                    type="button"
                    onClick={onCopyRoomLink}
                    className="flex h-8 items-center gap-1.5 rounded-[6px] border border-[var(--hairline)] bg-[var(--bg-card)] px-2.5 text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    <Link2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                    <span>Salin</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={onJoinRoom}
                  className="flex h-8 w-full items-center justify-center gap-1.5 rounded-[6px] bg-[var(--accent)] text-[12px] font-medium text-[#161513] hover:bg-[var(--accent-hover)]"
                >
                  <Users className="h-3.5 w-3.5" strokeWidth={1.5} />
                  <span>Masuk ruang live</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 text-[12px]">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  liveState === 'connected'
                    ? 'bg-[var(--positive)]'
                    : liveState === 'waiting'
                      ? 'bg-[var(--accent)]'
                      : liveState === 'error'
                        ? 'bg-[var(--negative)]'
                        : 'bg-[var(--text-muted)]/40'
                }`}
              />
              <span className="text-[var(--text-secondary)]">
                {liveState === 'connected'
                  ? 'Pasangan terhubung'
                  : liveState === 'waiting'
                    ? 'Menunggu pasangan masuk'
                    : liveState === 'connecting'
                      ? 'Menghubungkan ruang'
                      : liveState === 'error'
                        ? 'Koneksi ruang gagal'
                        : 'Belum masuk ruang'}
              </span>
            </div>

            {liveMessage && (
              <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">{liveMessage}</p>
            )}
          </div>
        )}

        {/* Turn Mode Controls */}
        {mode === 'turn' && (
          <div className="flex flex-col gap-2 rounded-[10px] border border-[var(--hairline)] bg-[var(--bg-card)] p-3">
            <div className="grid grid-cols-2 gap-1 rounded-[8px] bg-[var(--bg-deep)] p-1">
              <button
                type="button"
                onClick={() => onTurnRoleChange('sender')}
                className={`h-7 rounded-[5px] text-[12px] font-medium transition-colors ${
                  turnRole === 'sender'
                    ? 'bg-[var(--bg-raised)] text-[var(--text-primary)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
                }`}
              >
                Kirim sisi kiri
              </button>
              <button
                type="button"
                onClick={() => onTurnRoleChange('recipient')}
                className={`h-7 rounded-[5px] text-[12px] font-medium transition-colors ${
                  turnRole === 'recipient'
                    ? 'bg-[var(--bg-raised)] text-[var(--text-primary)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
                }`}
              >
                Lengkapi kanan
              </button>
            </div>

            <button
              type="button"
              onClick={() => turnFileInputRef.current?.click()}
              className="flex h-8 w-full items-center justify-center gap-2 rounded-[6px] border border-[var(--hairline)] bg-[var(--bg-raised)] text-[12px] font-medium text-[var(--text-primary)] hover:border-[var(--hairline-strong)]"
            >
              <FolderOpen className="h-3.5 w-3.5" strokeWidth={1.5} />
              <span>Buka berkas .ldrbooth</span>
            </button>
          </div>
        )}

        {/* Self Camera / Upload Controls */}
        <div className="flex flex-col gap-2 rounded-[10px] border border-[var(--hairline)] bg-[var(--bg-card)] p-3">
          <div className="flex items-center justify-between text-[12px]">
            <span className="font-medium text-[var(--text-primary)]">
              {mode === 'turn' && turnRole === 'recipient' ? 'Kamera kamu (kanan)' : 'Kamera kamu'}
            </span>
            <button
              type="button"
              onClick={onToggleMirror}
              className={`flex items-center gap-1 rounded-[5px] px-2 py-0.5 text-[11px] transition-colors ${
                mirrorSelf
                  ? 'bg-[var(--bg-raised)] text-[var(--text-primary)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
              }`}
            >
              <FlipHorizontal2 className="h-3 w-3" strokeWidth={1.5} />
              <span>Cermin</span>
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => (cameraStatus === 'active' ? onStopCamera() : onStartCamera())}
              className={`flex h-8 items-center justify-center gap-1.5 rounded-[6px] border text-[12px] font-medium transition-colors ${
                cameraStatus === 'active'
                  ? 'border-[var(--accent)] bg-[var(--bg-raised)] text-[var(--text-primary)]'
                  : 'border-[var(--hairline)] bg-[var(--bg-raised)] text-[var(--text-primary)] hover:border-[var(--hairline-strong)]'
              }`}
            >
              <Camera className="h-3.5 w-3.5" strokeWidth={1.5} />
              <span>{cameraStatus === 'active' ? 'Matikan' : 'Nyalakan'}</span>
            </button>

            <button
              type="button"
              onClick={() => selfInputRef.current?.click()}
              className="flex h-8 items-center justify-center gap-1.5 rounded-[6px] border border-[var(--hairline)] bg-[var(--bg-deep)] text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <Upload className="h-3.5 w-3.5" strokeWidth={1.5} />
              <span>Pilih foto</span>
            </button>
          </div>

          {devices.length > 1 && cameraStatus === 'active' && (
            <select
              value={selectedDeviceId}
              onChange={(e) => onStartCamera(e.target.value)}
              aria-label="Pilih perangkat kamera"
              className="h-8 w-full rounded-[6px] border border-[var(--hairline)] bg-[var(--bg-deep)] px-2 text-[12px] text-[var(--text-secondary)] outline-none"
            >
              {devices.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label}
                </option>
              ))}
            </select>
          )}

          {cameraError && (
            <p className="text-[11px] leading-relaxed text-[var(--negative)]">{cameraError}</p>
          )}
        </div>

        {/* Solo Partner Source */}
        {mode === 'solo' && (
          <div className="flex flex-col gap-2 rounded-[10px] border border-[var(--hairline)] bg-[var(--bg-card)] p-3">
            <span className="text-[12px] font-medium text-[var(--text-primary)]">
              Sisi pasangan (kanan)
            </span>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => partnerInputRef.current?.click()}
                className="flex h-8 items-center justify-center gap-1.5 rounded-[6px] border border-[var(--hairline)] bg-[var(--bg-raised)] text-[12px] font-medium text-[var(--text-primary)] hover:border-[var(--hairline-strong)]"
              >
                <Upload className="h-3.5 w-3.5" strokeWidth={1.5} />
                <span>Unggah foto</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  partnerStreamStatus === 'active'
                    ? onStopPartnerScreenCapture()
                    : onStartPartnerScreenCapture()
                }
                className={`flex h-8 items-center justify-center gap-1.5 rounded-[6px] border text-[12px] transition-colors ${
                  partnerStreamStatus === 'active'
                    ? 'border-[var(--accent)] bg-[var(--bg-raised)] text-[var(--text-primary)]'
                    : 'border-[var(--hairline)] bg-[var(--bg-deep)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Monitor className="h-3.5 w-3.5" strokeWidth={1.5} />
                <span>{partnerStreamStatus === 'active' ? 'Hentikan' : 'Layar call'}</span>
              </button>
            </div>
            <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">
              Pilih 1–4 foto pasangan sekaligus, atau tangkap jendela video call aktif.
            </p>
          </div>
        )}
      </section>

      {/* Section 2: Natural Filters & Lighting Harmony */}
      <section className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-[12px] font-medium text-[var(--text-muted)]">Filter natural</h2>
          <button
            type="button"
            onClick={onResetAdjustments}
            className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            Setel ulang
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          {NATURAL_FILTERS.map((preset) => {
            const active = preset.id === filterId;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => onFilterChange(preset.id)}
                className={`flex h-9 items-center justify-between gap-1.5 rounded-[8px] border px-2.5 text-left transition-[background-color,border-color] duration-150 ${
                  active
                    ? 'border-[var(--accent)] bg-[var(--bg-raised)] text-[var(--text-primary)]'
                    : 'border-[var(--hairline)] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:border-[var(--hairline-strong)] hover:text-[var(--text-primary)]'
                }`}
              >
                <span className="truncate text-[12px] font-medium">{preset.name}</span>
                <span className="flex shrink-0 items-center -space-x-0.5" aria-hidden="true">
                  {preset.swatches.map((hex, i) => (
                    <span
                      key={i}
                      className="h-2 w-2 rounded-full border border-black/30"
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </span>
              </button>
            );
          })}
        </div>

        <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">
          {activePreset.description}
        </p>

        {/* Fine-tune sliders */}
        <div className="flex flex-col gap-3 rounded-[10px] border border-[var(--hairline)] bg-[var(--bg-card)] p-3">
          <SliderRow
            label="Paparan"
            value={adjustments.exposure}
            min={-25}
            max={25}
            onChange={(val) => onAdjustmentsChange({ ...adjustments, exposure: val })}
          />
          <SliderRow
            label="Kehangatan"
            value={adjustments.warmth}
            min={-25}
            max={25}
            onChange={(val) => onAdjustmentsChange({ ...adjustments, warmth: val })}
          />
          <SliderRow
            label="Kelembutan bayangan"
            value={adjustments.softness}
            min={0}
            max={30}
            onChange={(val) => onAdjustmentsChange({ ...adjustments, softness: val })}
          />
          <SliderRow
            label="Serat film"
            value={adjustments.grain}
            min={0}
            max={30}
            onChange={(val) => onAdjustmentsChange({ ...adjustments, grain: val })}
          />

          <button
            type="button"
            onClick={onMatchPartnerLighting}
            disabled={!canMatchLighting}
            className="mt-1 flex h-8 w-full items-center justify-center gap-1.5 rounded-[6px] border border-[var(--hairline)] bg-[var(--bg-raised)] text-[12px] font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--hairline-strong)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <SunMedium className="h-3.5 w-3.5 text-[var(--accent)]" strokeWidth={1.5} />
            <span>Samakan cahaya dengan pasangan</span>
          </button>

          {matchStatusText && (
            <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
              {matchStatusText}
            </p>
          )}
        </div>
      </section>

      {/* Section 3: Layout & Paper */}
      <section className="flex flex-col gap-2.5">
        <h2 className="text-[12px] font-medium text-[var(--text-muted)]">Tata letak dan kertas</h2>

        <div className="grid grid-cols-2 gap-1.5">
          {Object.values(STRIP_LAYOUTS).map((spec) => {
            const active = spec.id === layoutId;
            return (
              <button
                key={spec.id}
                type="button"
                onClick={() => onLayoutChange(spec.id)}
                className={`flex h-8 items-center justify-between rounded-[8px] border px-2.5 text-[12px] transition-colors ${
                  active
                    ? 'border-[var(--accent)] bg-[var(--bg-raised)] text-[var(--text-primary)]'
                    : 'border-[var(--hairline)] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <span className="truncate">{spec.label}</span>
              </button>
            );
          })}
        </div>

        <label className="flex cursor-pointer items-center justify-between rounded-[8px] border border-[var(--hairline)] bg-[var(--bg-card)] px-3 py-2 text-[12px] text-[var(--text-secondary)]">
          <span>Satukan garis tengah</span>
          <input
            type="checkbox"
            checked={seamlessCenter}
            onChange={onToggleSeamlessCenter}
            className="h-4 w-4 accent-[#d97745]"
          />
        </label>

        <div className="grid grid-cols-4 gap-1.5">
          {Object.values(PAPER_TONES).map((tone) => {
            const active = tone.id === paperToneId;
            return (
              <button
                key={tone.id}
                type="button"
                onClick={() => onPaperToneChange(tone.id)}
                title={tone.label}
                aria-label={tone.label}
                className={`flex h-9 items-center justify-center rounded-[8px] border transition-colors ${
                  active
                    ? 'border-[var(--accent)]'
                    : 'border-[var(--hairline)] hover:border-[var(--hairline-strong)]'
                }`}
                style={{ backgroundColor: tone.background }}
              >
                <span
                  className="h-2.5 w-2.5 rounded-full border border-black/15"
                  style={{ backgroundColor: tone.ink }}
                />
              </button>
            );
          })}
        </div>
      </section>

      {/* Section 4: Cities & Note */}
      <section className="flex flex-col gap-2.5">
        <h2 className="text-[12px] font-medium text-[var(--text-muted)]">Dua kota dan catatan</h2>

        <div className="flex flex-col gap-2 rounded-[10px] border border-[var(--hairline)] bg-[var(--bg-card)] p-3">
          <div className="flex flex-col gap-1">
            <label htmlFor="left-city" className="text-[11px] text-[var(--text-muted)]">
              Kota sisi kiri
            </label>
            <select
              id="left-city"
              value={findPresetIndex(leftCity)}
              onChange={(e) => {
                const idx = Number(e.target.value);
                if (!Number.isNaN(idx) && CITY_PRESETS[idx]) {
                  onLeftCityChange(CITY_PRESETS[idx]);
                }
              }}
              className="h-8 rounded-[6px] border border-[var(--hairline)] bg-[var(--bg-deep)] px-2 text-[12px] text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
            >
              {CITY_PRESETS.map((city, i) => (
                <option key={`${city.label}-${i}`} value={i}>
                  {city.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="right-city" className="text-[11px] text-[var(--text-muted)]">
              Kota sisi kanan
            </label>
            <select
              id="right-city"
              value={findPresetIndex(rightCity)}
              onChange={(e) => {
                const idx = Number(e.target.value);
                if (!Number.isNaN(idx) && CITY_PRESETS[idx]) {
                  onRightCityChange(CITY_PRESETS[idx]);
                }
              }}
              className="h-8 rounded-[6px] border border-[var(--hairline)] bg-[var(--bg-deep)] px-2 text-[12px] text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
            >
              {CITY_PRESETS.map((city, i) => (
                <option key={`${city.label}-${i}`} value={i}>
                  {city.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="strip-note" className="text-[11px] text-[var(--text-muted)]">
              Catatan di strip
            </label>
            <input
              id="strip-note"
              type="text"
              maxLength={42}
              value={note}
              onChange={(e) => onNoteChange(e.target.value)}
              placeholder="Tulis catatan singkat"
              className="h-8 rounded-[6px] border border-[var(--hairline)] bg-[var(--bg-deep)] px-2.5 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent)]"
            />
          </div>
        </div>
      </section>
    </aside>
  );
}

interface SliderRowProps {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}

function SliderRow({ label, value, min, max, onChange }: SliderRowProps) {
  const display = value > 0 && min < 0 ? `+${value}` : String(value);
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between text-[12px]">
        <span className="text-[var(--text-secondary)]">{label}</span>
        <span className="font-mono-tabular text-[11px] text-[var(--text-muted)]">{display}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="booth-range"
      />
    </div>
  );
}
