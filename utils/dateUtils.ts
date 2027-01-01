/**
 * Date Utility for Africa/Cairo Timezone (DST-safe).
 * Safely parses space-separated timestamps on iOS Safari.
 */

const CAIRO_DATETIME_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Cairo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});

const CAIRO_YMD_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Cairo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

let cachedTodayYmd: { year: string; month: string; day: string; ts: number } | null = null;

export const parseCairoDateInput = (dateInput: string | Date): Date => {
  if (dateInput instanceof Date) return dateInput;
  const raw = String(dateInput ?? '').trim();
  if (!raw) return new Date(NaN);

  // Already ISO with timezone info or T separator
  if (/^\d{4}-\d{2}-\d{2}T/.test(raw)) {
    return new Date(raw);
  }

  // Space-separated "YYYY-MM-DD HH:mm:ss" -> treat as Cairo local date without throwing Invalid Date on iOS
  const normalized = raw.replace(' ', 'T');
  const parsed = new Date(normalized);
  if (!isNaN(parsed.getTime())) {
    return parsed;
  }

  return new Date(raw);
};

const getCairoYmdParts = (date: Date): { year: string; month: string; day: string } | null => {
  if (isNaN(date.getTime())) return null;
  const parts = CAIRO_YMD_FORMATTER.formatToParts(date);
  const day = parts.find((p) => p.type === 'day')?.value;
  const month = parts.find((p) => p.type === 'month')?.value;
  const year = parts.find((p) => p.type === 'year')?.value;
  if (!day || !month || !year) return null;
  return { year, month, day };
};

const getTodayCairoYmdParts = (): { year: string; month: string; day: string } | null => {
  const now = Date.now();
  if (cachedTodayYmd && now - cachedTodayYmd.ts < 30000) {
    return cachedTodayYmd;
  }
  const parts = getCairoYmdParts(new Date(now));
  if (parts) {
    cachedTodayYmd = { ...parts, ts: now };
  }
  return parts;
};

export const formatCairoDate = (dateString?: string | Date | null): string => {
  if (!dateString) return '';
  try {
    const date = parseCairoDateInput(dateString);
    if (isNaN(date.getTime())) return String(dateString);

    const parts = CAIRO_DATETIME_FORMATTER.formatToParts(date);
    const day = parts.find((p) => p.type === 'day')?.value;
    const month = parts.find((p) => p.type === 'month')?.value;
    const year = parts.find((p) => p.type === 'year')?.value;
    const hour = parts.find((p) => p.type === 'hour')?.value;
    const minute = parts.find((p) => p.type === 'minute')?.value;
    const dayPeriod = parts.find((p) => p.type === 'dayPeriod')?.value?.toUpperCase() === 'PM' ? 'م' : 'ص';

    return `${day}/${month}/${year} ${hour}:${minute} ${dayPeriod}`;
  } catch {
    return String(dateString);
  }
};

export const formatCairoShortDate = (dateString?: string | Date | null): string => {
  if (!dateString) return '-';
  try {
    const date = parseCairoDateInput(dateString);
    if (isNaN(date.getTime())) return '-';
    return date.toLocaleDateString('ar-EG-u-nu-latn', {
      timeZone: 'Africa/Cairo',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  } catch {
    return '-';
  }
};

export const getCairoCurrentYear = (): number => {
  const today = getTodayCairoYmdParts();
  return today ? Number(today.year) : new Date().getFullYear();
};

export const getCairoCurrentMonth = (): number => {
  const today = getTodayCairoYmdParts();
  return today ? Number(today.month) : new Date().getMonth() + 1;
};

export const getCairoFileDateStamp = (): string => {
  const today = getTodayCairoYmdParts();
  if (today) return `${today.year}-${today.month}-${today.day}`;
  return new Date().toISOString().slice(0, 10);
};

export const isCairoToday = (dateInput?: string | Date): boolean => {
  if (!dateInput) return false;
  try {
    const date = parseCairoDateInput(dateInput);
    const inputParts = getCairoYmdParts(date);
    const todayParts = getTodayCairoYmdParts();
    if (!inputParts || !todayParts) return false;

    return (
      inputParts.year === todayParts.year &&
      inputParts.month === todayParts.month &&
      inputParts.day === todayParts.day
    );
  } catch {
    return false;
  }
};

export const isCairoPaidThisMonth = (dateInput?: string | Date): boolean => {
  if (!dateInput) return false;
  try {
    const date = parseCairoDateInput(dateInput);
    const inputParts = getCairoYmdParts(date);
    const todayParts = getTodayCairoYmdParts();
    if (!inputParts || !todayParts) return false;

    return inputParts.month === todayParts.month && inputParts.year === todayParts.year;
  } catch {
    return false;
  }
};
