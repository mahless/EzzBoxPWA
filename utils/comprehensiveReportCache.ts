import { Customer } from '../types';
import { apiService } from '../services/apiService';
import { ceilMoney } from './moneyUtils';

export interface ComprehensiveReportCustomer extends Customer {
  prevPaymentAmount: number;
  prevPaymentDate: string;
}

export interface ComprehensiveFundSummary {
  cashBalance: number;
  deadBalance: number;
  collectorsWalletTotal: number;
  totalRemaining: number;
  totalFundValue: number;
}

export interface ComprehensiveReportPayload {
  customers: ComprehensiveReportCustomer[];
  totalRemaining: number;
  fundSummary: ComprehensiveFundSummary | null;
  generatedAt: string;
  version: number;
}

interface CacheEntry {
  userKey: string;
  version: number;
  payload: ComprehensiveReportPayload;
}

let cachedEntry: CacheEntry | null = null;
let inFlightUserKey: string | null = null;
let inFlightPromise: Promise<{
  ok: boolean;
  code?: string;
  message?: string;
  payload?: ComprehensiveReportPayload;
}> | null = null;

export const getCachedComprehensiveReport = (
  userKey: string,
  currentVersion: number
): ComprehensiveReportPayload | null => {
  if (!cachedEntry || !userKey) return null;
  if (cachedEntry.userKey !== userKey) return null;
  if (currentVersion > 0 && cachedEntry.version === currentVersion) {
    return cachedEntry.payload;
  }
  return null;
};

export const clearComprehensiveReportCache = () => {
  cachedEntry = null;
  inFlightUserKey = null;
  inFlightPromise = null;
};

export const fetchComprehensiveReportShared = (
  userKey: string,
  currentVersion: number,
  force = false
): Promise<{
  ok: boolean;
  code?: string;
  message?: string;
  payload?: ComprehensiveReportPayload;
}> => {
  if (!force) {
    const hit = getCachedComprehensiveReport(userKey, currentVersion);
    if (hit) {
      return Promise.resolve({ ok: true, payload: hit });
    }
    if (inFlightPromise && inFlightUserKey === userKey) {
      return inFlightPromise;
    }
  }

  inFlightUserKey = userKey;
  const req = apiService
    .getComprehensiveReport()
    .then((res) => {
      if (res?.status === 'success' && res.data && Array.isArray(res.data.customers)) {
        const mapped: ComprehensiveReportCustomer[] = res.data.customers.map((c: any) => ({
          id: String(c.id || ''),
          name: String(c.name || ''),
          totalDebt: ceilMoney(c.totalDebt || 0),
          originalAmount: ceilMoney(c.originalAmount || 0),
          collectorIds: Array.isArray(c.collectorIds) ? c.collectorIds : [],
          status: c.status || 'pending',
          lastPaymentAmount: ceilMoney(c.lastPaymentAmount || 0),
          lastPaymentDate: c.lastPaymentDate || '',
          prevPaymentAmount: ceilMoney(c.prevPaymentAmount || 0),
          prevPaymentDate: c.prevPaymentDate || '',
        }));
        const version = Number(res.data.version || currentVersion || 0);
        const payload: ComprehensiveReportPayload = {
          customers: mapped,
          totalRemaining: ceilMoney(res.data.totalRemaining || 0),
          fundSummary: res.data.fundSummary || null,
          generatedAt: res.data.generatedAt || new Date().toISOString(),
          version,
        };
        if (userKey && version > 0) {
          cachedEntry = { userKey, version, payload };
        }
        return { ok: true, payload };
      }
      return {
        ok: false,
        code: res?.code,
        message:
          res?.code === 'UNKNOWN_ACTION'
            ? 'الخادم يحتاج لإعادة نشر backend/Code.gs لعرض القسط قبل الأخير بدقة كاملة.'
            : res?.message || 'تعذر تحميل التقرير الشامل من الخادم.',
      };
    })
    .catch(() => ({
      ok: false,
      code: 'NETWORK_ERROR',
      message: 'تعذر الاتصال بالخادم. تأكد من الإنترنت وحاول مرة أخرى.',
    }))
    .finally(() => {
      if (inFlightPromise === req) {
        inFlightPromise = null;
        inFlightUserKey = null;
      }
    });

  inFlightPromise = req;
  return req;
};

export const prefetchComprehensiveReport = (userKey: string, currentVersion: number) => {
  if (!userKey) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  if (getCachedComprehensiveReport(userKey, currentVersion)) return;
  fetchComprehensiveReportShared(userKey, currentVersion, false).catch(() => {});
};
