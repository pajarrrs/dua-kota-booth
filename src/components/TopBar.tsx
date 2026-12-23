import { Camera, Download, Radio, Send } from 'lucide-react';
import { formatCityClock, formatTimeDifference } from '../domain/timezone';
import type { BoothMode, CityProfile } from '../domain/types';

interface TopBarProps {
  mode: BoothMode;
  onModeChange: (mode: BoothMode) => void;
  leftCity: CityProfile;
  rightCity: CityProfile;
  now: Date;
  capturedCount: number;
  totalCount: number;
  onDownloadPng: () => void;
}

const MODE_OPTIONS: Array<{ id: BoothMode; label: string; shortLabel: string; icon: typeof Camera }> = [
  { id: 'solo', label: 'Studio Mandiri', shortLabel: 'Mandiri', icon: Camera },
  { id: 'turn', label: 'Kirim Giliran', shortLabel: 'Giliran', icon: Send },
  { id: 'live', label: 'Ruang Live', shortLabel: 'Ruang Live', icon: Radio },
];

export function TopBar({
  mode,
  onModeChange,
  leftCity,
  rightCity,
  now,
  capturedCount,
  totalCount,
  onDownloadPng,
}: TopBarProps) {
  const leftClock = formatCityClock(now, leftCity.timeZone);
  const rightClock = formatCityClock(now, rightCity.timeZone);
  const diff = formatTimeDifference(leftCity.timeZone, rightCity.timeZone, now);

  return (
    <header className="shrink-0 border-b border-[var(--hairline)] bg-[var(--bg-deep)]">
      <div className="flex h-14 items-center justify-between gap-2 px-3 sm:px-4 lg:px-6">
        {/* Brand mark: flat overlapping frames */}
        <div className="flex items-center gap-2.5">
          <svg
            width="24"
            height="20"
            viewBox="0 0 24 20"
            fill="none"
            aria-hidden="true"
            className="shrink-0"
          >
            <rect
              x="1.25"
              y="2.25"
              width="10.5"
              height="15.5"
              rx="2"
              stroke="#efe9de"
              strokeWidth="1.5"
            />
            <rect
              x="12.25"
              y="2.25"
              width="10.5"
              height="15.5"
              rx="2"
              stroke="#aaa398"
              strokeWidth="1.5"
            />
            <line x1="9" y1="10" x2="15" y2="10" stroke="#d97745" strokeWidth="1.5" />
          </svg>
          <div className="flex items-baseline gap-2">
            <span className="text-[15px] font-medium tracking-[-0.01em] text-[var(--text-primary)] sm:text-[16px]">
              Dua Kota
            </span>
            <span className="hidden text-[13px] text-[var(--text-muted)] sm:inline">
              Photobooth LDR
            </span>
          </div>
        </div>

        {/* Desktop Mode Switcher */}
        <nav
          aria-label="Mode photobooth"
          className="hidden items-center gap-1 rounded-[10px] border border-[var(--hairline)] bg-[var(--bg-card)] p-1 md:flex"
        >
          {MODE_OPTIONS.map((item) => {
            const Icon = item.icon;
            const active = mode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onModeChange(item.id)}
                className={`flex h-8 items-center gap-2 rounded-[6px] px-3 text-[13px] font-medium transition-[background-color,color,border-color] duration-150 ease-[var(--ease-booth)] ${
                  active
                    ? 'bg-[var(--bg-raised)] text-[var(--text-primary)] shadow-[inset_0_1px_0_rgba(239,233,222,0.10)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" strokeWidth={1.5} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Two-City Clock Signature + Export */}
        <div className="flex items-center gap-3">
          <div className="hidden items-center gap-2 text-[13px] text-[var(--text-secondary)] xl:flex">
            <span className="max-w-[96px] truncate">{leftCity.label}</span>
            <span className="font-mono-tabular text-[var(--text-primary)]">{leftClock}</span>
            <span className="h-[1px] w-4 bg-[var(--accent)]" aria-hidden="true" />
            <span className="font-mono-tabular text-[var(--text-primary)]">{rightClock}</span>
            <span className="max-w-[96px] truncate">{rightCity.label}</span>
            <span className="font-mono-tabular text-[12px] text-[var(--text-muted)]">({diff})</span>
          </div>

          <button
            type="button"
            onClick={onDownloadPng}
            disabled={capturedCount === 0}
            className="flex h-8 items-center gap-1.5 rounded-[8px] bg-[var(--text-primary)] px-3 text-[12px] font-medium text-[#161513] transition-[background-color,opacity,transform] duration-150 ease-[var(--ease-booth)] hover:bg-[#e5ded0] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 sm:h-9 sm:gap-2 sm:px-3.5 sm:text-[13px]"
          >
            <Download className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" strokeWidth={1.5} />
            <span>Unduh PNG</span>
            <span className="font-mono-tabular text-[11px] opacity-70 sm:text-[12px]">
              {capturedCount}/{totalCount}
            </span>
          </button>
        </div>
      </div>

      {/* Mobile Mode Switcher Row */}
      <nav
        aria-label="Mode photobooth ponsel"
        className="grid grid-cols-3 gap-1 border-t border-[var(--hairline)] bg-[var(--bg-deep)] px-3 py-2 md:hidden"
      >
        {MODE_OPTIONS.map((item) => {
          const Icon = item.icon;
          const active = mode === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onModeChange(item.id)}
              className={`flex h-8 items-center justify-center gap-1.5 rounded-[6px] text-[12px] font-medium transition-colors ${
                active
                  ? 'bg-[var(--bg-raised)] text-[var(--text-primary)] shadow-[inset_0_1px_0_rgba(239,233,222,0.10)]'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
              <span>{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>
    </header>
  );
}
