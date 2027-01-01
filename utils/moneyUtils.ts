/**
 * Unified integer-only money math for الصنـدوق.
 * Mirrors backend/Code.gs `ceilMoney` exactly:
 * - Zero decimals anywhere in the app.
 * - Any positive fractional remainder (.01, .5, .9, etc.) rounds UP via Math.ceil.
 * - Includes 1e-9 IEEE-754 float noise protection (e.g., 100 * 1.14 === 114, not 115).
 */

export const DEFAULT_INTEREST_RATES = [
  { label: '12.5%', value: 0.125 },
  { label: '25%', value: 0.25 },
] as const;

export const DEFAULT_INTEREST_RATE = 0.125;
export const DEFAULT_INTEREST_RATE_TEXT = '12.5';

export function normalizeArabicDigits(input: string): string {
  return String(input ?? '').replace(/[٠١٢٣٤٥٦٧٨٩]/g, (d) =>
    String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))
  );
}

export function ceilMoney(val: unknown): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  if (n === 0) return 0;
  const sign = n < 0 ? -1 : 1;
  const abs = Math.abs(n);
  const rounded = Math.ceil(abs - 1e-9);
  return sign * (rounded === 0 ? 0 : rounded);
}

export function parsePositiveInt(raw: string | number): number | null {
  const normalized = typeof raw === 'string' ? normalizeArabicDigits(raw).trim() : raw;
  if (normalized === '' || normalized === null || normalized === undefined) return null;
  const num = Number(normalized);
  if (!Number.isFinite(num) || num <= 0) return null;
  return ceilMoney(num);
}

export function parseNonNegativeInt(raw: string | number): number | null {
  const normalized = typeof raw === 'string' ? normalizeArabicDigits(raw).trim() : raw;
  if (normalized === '' || normalized === null || normalized === undefined) return null;
  const num = Number(normalized);
  if (!Number.isFinite(num) || num < 0) return null;
  return ceilMoney(num);
}

export function parseInterestRateFromPercent(rawPercent: string | number): number | null {
  const normalized =
    typeof rawPercent === 'string' ? normalizeArabicDigits(rawPercent).trim() : rawPercent;
  if (normalized === '' || normalized === null || normalized === undefined) return null;
  const pct = Number(normalized);
  if (!Number.isFinite(pct) || pct < 0 || pct > 1000) return null;
  return pct / 100;
}

export function calculateProfit(originalAmount: number, interestRate: number): number {
  const safeOriginal = parsePositiveInt(originalAmount);
  if (safeOriginal === null) return 0;
  if (!Number.isFinite(interestRate) || interestRate < 0) return 0;
  return ceilMoney(safeOriginal * interestRate);
}

export function calculateLoanTotal(originalAmount: number, interestRate: number): number {
  const safeOriginal = parsePositiveInt(originalAmount);
  if (safeOriginal === null) return 0;
  return safeOriginal + calculateProfit(safeOriginal, interestRate);
}

export function formatMoney(val: unknown): string {
  return ceilMoney(val).toLocaleString('en-US');
}
