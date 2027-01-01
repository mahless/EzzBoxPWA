import type { Transaction } from '../types';

export const DUPLICATE_COLLECTION_WINDOW_MS = 2 * 60 * 1000; // دقيقتان

const CAIRO_PARTS_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Cairo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

/**
 * Parses either ISO timestamps (with Z/offset) or Cairo-local "YYYY-MM-DD HH:mm:ss" strings
 * into an accurate UTC epoch millisecond timestamp regardless of the device timezone.
 */
export function parseCairoTimestampMs(dateInput?: string | Date | null): number {
  if (!dateInput) return NaN;
  if (dateInput instanceof Date) return dateInput.getTime();

  const raw = String(dateInput).trim();
  if (!raw) return NaN;

  if (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(raw)) {
    return Date.parse(raw);
  }

  const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!m) {
    return Date.parse(raw.replace(' ', 'T'));
  }

  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const hour = Number(m[4]);
  const minute = Number(m[5]);
  const second = Number(m[6] || 0);

  // Convert Cairo wall-clock time to UTC using Intl offset at that instant (DST-safe)
  const utcGuess = Date.UTC(year, month - 1, day, hour, minute, second);
  const parts = CAIRO_PARTS_FORMATTER.formatToParts(new Date(utcGuess));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value || 0);
  const cairoHour = get('hour') === 24 ? 0 : get('hour');
  const cairoAsUtc = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    cairoHour,
    get('minute'),
    get('second')
  );
  const offsetMs = cairoAsUtc - utcGuess;
  return utcGuess - offsetMs;
}

export interface DuplicateCollectionMatch {
  tx: Transaction;
  secondsAgo: number;
  recordedAmount: number;
}

function getCollectionTotalPaid(tx: Transaction): number {
  const base = Number(tx.amount) || 0;
  const desc = String(tx.description || '');
  const m = desc.match(/Surplus:\s*(\d+)/i);
  const surplus = m ? Number(m[1]) || 0 : 0;
  return base + surplus;
}

/**
 * Checks whether a collection with the same customer & amount was recorded within the last 2 minutes.
 * Matches both normal collections and overpayments (paidToDebt + surplus).
 */
export function findRecentDuplicateCollection(
  transactions: Transaction[],
  customerId: string,
  amount: number,
  nowMs: number = Date.now(),
  windowMs: number = DUPLICATE_COLLECTION_WINDOW_MS
): DuplicateCollectionMatch | null {
  if (!customerId || !Number.isFinite(amount) || amount <= 0) return null;

  let best: DuplicateCollectionMatch | null = null;
  for (const tx of transactions) {
    if (tx.type !== 'collection') continue;
    if (String(tx.customerId || '').trim() !== String(customerId).trim()) continue;

    const baseAmt = Number(tx.amount) || 0;
    const totalPaid = getCollectionTotalPaid(tx);
    if (baseAmt !== amount && totalPaid !== amount) continue;

    const txMs = parseCairoTimestampMs(tx.date);
    if (!Number.isFinite(txMs)) continue;

    const diffMs = nowMs - txMs;
    if (diffMs < 0 || diffMs > windowMs) continue;

    const secondsAgo = Math.max(1, Math.floor(diffMs / 1000));
    if (!best || secondsAgo < best.secondsAgo) {
      best = { tx, secondsAgo, recordedAmount: totalPaid === amount ? totalPaid : baseAmt };
    }
  }

  return best;
}

export function formatElapsedArabic(secondsAgo: number): string {
  const s = Math.max(1, Math.floor(secondsAgo));
  if (s < 60) return `أقل من دقيقة (${s} ثانية)`;
  const mins = Math.floor(s / 60);
  if (mins === 1) return 'دقيقة تقريبًا';
  return 'دقيقتين تقريبًا';
}

export function formatDuplicateCollectionWarning(
  customerName: string,
  amountFormatted: string,
  secondsAgo: number
): string {
  return `تنبيه: تم تسجيل تحصيل مطابق بقيمة ${amountFormatted} للعميل «${customerName}» منذ ${formatElapsedArabic(secondsAgo)}. قد تكون العملية سُجّلت بالفعل أثناء ضعف الاتصال. هل أنت متأكد أنك تريد تسجيل دفعة جديدة؟`;
}
