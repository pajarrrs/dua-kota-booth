import type { CityProfile } from './types';

export const CITY_PRESETS: CityProfile[] = [
  { label: 'Jakarta', timeZone: 'Asia/Jakarta' },
  { label: 'Bandung', timeZone: 'Asia/Jakarta' },
  { label: 'Yogyakarta', timeZone: 'Asia/Jakarta' },
  { label: 'Makassar', timeZone: 'Asia/Makassar' },
  { label: 'Bali', timeZone: 'Asia/Makassar' },
  { label: 'Jayapura', timeZone: 'Asia/Jayapura' },
  { label: 'Singapura', timeZone: 'Asia/Singapore' },
  { label: 'Kuala Lumpur', timeZone: 'Asia/Kuala_Lumpur' },
  { label: 'Tokyo', timeZone: 'Asia/Tokyo' },
  { label: 'Seoul', timeZone: 'Asia/Seoul' },
  { label: 'Melbourne', timeZone: 'Australia/Melbourne' },
  { label: 'Sydney', timeZone: 'Australia/Sydney' },
  { label: 'London', timeZone: 'Europe/London' },
  { label: 'Amsterdam', timeZone: 'Europe/Amsterdam' },
  { label: 'Berlin', timeZone: 'Europe/Berlin' },
  { label: 'New York', timeZone: 'America/New_York' },
  { label: 'San Francisco', timeZone: 'America/Los_Angeles' },
];

export function detectLocalCityProfile(): CityProfile {
  try {
    const resolved = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const match = CITY_PRESETS.find((city) => city.timeZone === resolved);
    if (match) return match;
    if (resolved) {
      const citySegment = resolved.split('/').pop()?.replace(/_/g, ' ') || 'Kota Kamu';
      return { label: citySegment, timeZone: resolved };
    }
  } catch {
    // Fallback to Jakarta when Intl timezone is unavailable
  }
  return CITY_PRESETS[0];
}

export function formatCityClock(date: Date, timeZone: string): string {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(date);

    const hour = parts.find((p) => p.type === 'hour')?.value ?? '00';
    const minute = parts.find((p) => p.type === 'minute')?.value ?? '00';
    return `${hour === '24' ? '00' : hour}:${minute}`;
  } catch {
    const hh = String(date.getHours()).padStart(2, '0');
    const mm = String(date.getMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
  }
}

export function getTimezoneOffsetMinutes(timeZone: string, date: Date): number {
  try {
    const utcDate = new Date(date.toLocaleString('en-US', { timeZone: 'UTC' }));
    const tzDate = new Date(date.toLocaleString('en-US', { timeZone }));
    return Math.round((tzDate.getTime() - utcDate.getTime()) / 60000);
  } catch {
    return -date.getTimezoneOffset();
  }
}

export function formatTimeDifference(
  leftTimeZone: string,
  rightTimeZone: string,
  date: Date
): string {
  const leftOffset = getTimezoneOffsetMinutes(leftTimeZone, date);
  const rightOffset = getTimezoneOffsetMinutes(rightTimeZone, date);
  const diffMinutes = rightOffset - leftOffset;

  if (diffMinutes === 0) {
    return 'Sama waktu';
  }

  const sign = diffMinutes > 0 ? '+' : '-';
  const absMinutes = Math.abs(diffMinutes);
  const hours = absMinutes / 60;
  const formatted = Number.isInteger(hours) ? String(hours) : hours.toFixed(1).replace('.', ',');
  return `${sign}${formatted} jam`;
}

const MONTHS_ID = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

export function formatStripDate(date: Date, timeZone?: string): string {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      day: 'numeric',
      month: 'numeric',
      year: 'numeric',
    }).formatToParts(date);

    const day = parts.find((p) => p.type === 'day')?.value ?? String(date.getDate());
    const monthNum = Number(parts.find((p) => p.type === 'month')?.value ?? date.getMonth() + 1);
    const year = parts.find((p) => p.type === 'year')?.value ?? String(date.getFullYear());
    const monthLabel = MONTHS_ID[Math.max(0, Math.min(11, monthNum - 1))];
    return `${day} ${monthLabel} ${year}`;
  } catch {
    return `${date.getDate()} ${MONTHS_ID[date.getMonth()]} ${date.getFullYear()}`;
  }
}
