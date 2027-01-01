import { Customer, Transaction } from '../types';

const SCRIPT_URL = (import.meta as any).env?.VITE_APP_SCRIPT_URL || '';
const REQUEST_TIMEOUT_MS = 20000;
const PING_TIMEOUT_MS = 8000;

let activeSessionToken: string | null = null;
let unauthorizedHandler: (() => void) | null = null;

export const setSessionToken = (token: string | null) => {
  activeSessionToken = token && token.trim() ? token.trim() : null;
};

export const getSessionToken = (): string | null => activeSessionToken;

export const setUnauthorizedHandler = (handler: (() => void) | null) => {
  unauthorizedHandler = handler;
};

export const isApiConfigured = (): boolean =>
  Boolean(SCRIPT_URL && !SCRIPT_URL.includes('YOUR_GOOGLE_APPS_SCRIPT_URL_HERE'));

interface ApiResult<T = any> {
  status: 'success' | 'error';
  code?: string;
  message?: string;
  data?: T;
  [key: string]: any;
}

const callApi = async (
  action: string,
  payload?: Record<string, any>,
  options?: { timeoutMs?: number; skipAuth?: boolean; suppressUnauthorized?: boolean }
): Promise<ApiResult> => {
  if (!isApiConfigured()) {
    return {
      status: 'error',
      code: 'NOT_CONFIGURED',
      message: 'لم يتم إعداد رابط الخادم (VITE_APP_SCRIPT_URL) بعد.',
    };
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      status: 'error',
      code: 'OFFLINE',
      message: 'لا يوجد اتصال بالإنترنت حاليًا.',
    };
  }

  const controller = new AbortController();
  const timeoutMs = options?.timeoutMs ?? REQUEST_TIMEOUT_MS;
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const bodyObj: Record<string, any> = { action, ...(payload || {}) };
    if (!options?.skipAuth && activeSessionToken) {
      bodyObj.sessionToken = activeSessionToken;
    }

    const response = await fetch(SCRIPT_URL, {
      method: 'POST',
      mode: 'cors',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(bodyObj),
      signal: controller.signal,
    });

    if (!response.ok) {
      return {
        status: 'error',
        code: 'HTTP_ERROR',
        message: `تعذر الاتصال بالخادم (رمز ${response.status}).`,
      };
    }

    const text = await response.text();
    let result: ApiResult;
    try {
      result = JSON.parse(text);
    } catch {
      return {
        status: 'error',
        code: 'INVALID_RESPONSE',
        message: 'استجابة غير صالحة من الخادم.',
      };
    }

    if (
      result?.status === 'error' &&
      result?.code === 'UNAUTHORIZED' &&
      !options?.skipAuth &&
      !options?.suppressUnauthorized
    ) {
      unauthorizedHandler?.();
    }

    return result;
  } catch (error: any) {
    if (error?.name === 'AbortError') {
      return {
        status: 'error',
        code: 'TIMEOUT',
        message: 'انتهت مهلة الاتصال بالخادم. تحقق من الإنترنت وحاول مرة أخرى.',
      };
    }
    return {
      status: 'error',
      code: 'NETWORK_ERROR',
      message: 'تعذر الوصول إلى الخادم. تحقق من اتصال الإنترنت.',
    };
  } finally {
    clearTimeout(timeoutId);
  }
};

export const apiService = {
  ping: async () => {
    return await callApi('ping', {}, { timeoutMs: PING_TIMEOUT_MS, skipAuth: true });
  },

  login: async (id: string, pass: string) => {
    return await callApi('login', { id: String(id), password: pass }, { skipAuth: true });
  },

  logout: async (token?: string | null) => {
    const tokenToRevoke = token ?? activeSessionToken;
    if (!tokenToRevoke) return { status: 'success' as const };
    return await callApi(
      'logout',
      { sessionToken: tokenToRevoke },
      { timeoutMs: PING_TIMEOUT_MS, skipAuth: true, suppressUnauthorized: true }
    );
  },

  fetchInitialData: async () => {
    return await callApi('getData');
  },

  addTransaction: async (transaction: Transaction) => {
    let action = 'expense';
    const payload: Record<string, any> = {
      userId: transaction.userId,
      amount: transaction.amount,
      description: transaction.description || '',
      requestId: transaction.id,
    };

    if (transaction.type === 'collection') {
      action = 'collect';
      payload.customerId = transaction.customerId;
      payload.collectorId = transaction.userId;
    } else if (transaction.type === 'handover') {
      action = 'settle';
      payload.leaderId = transaction.userId;
      const match = transaction.description?.match(/\|COL:(.*)/);
      payload.collectorId = match ? match[1] : '';
    } else if (transaction.type === 'add_cash') {
      action = 'addCash';
    } else if (transaction.type === 'topup') {
      action = 'topUpDebt';
      payload.customerId = transaction.customerId;
      payload.originalAmount = transaction.meta?.originalAmount;
      payload.interestRate = transaction.meta?.interestRate;
    } else if (transaction.type === 'full_settlement') {
      action = 'fullSettlement';
      payload.customerId = transaction.customerId;
    } else if ((transaction.type as string) === 'undo') {
      action = 'undoTransaction';
      payload.customerId = transaction.customerId;
      if (transaction.meta?.expectedTxId) {
        payload.expectedTxId = transaction.meta.expectedTxId;
      }
    } else if (transaction.type === 'dead_income') {
      action = 'addDeadIncome';
      payload.groupName = transaction.customerId;
    } else if (transaction.type === 'dead_expense') {
      action = 'addDeadExpense';
      payload.caseId = transaction.customerId;
    }

    const result = await callApi(action, payload);
    if (result.status === 'error') {
      throw new Error(result.message || 'تعذر تنفيذ العملية على الخادم.');
    }
    return result;
  },

  createCustomer: async (
    customer: Customer,
    leaderId: string,
    interestRate: number,
    requestId: string
  ) => {
    const result = await callApi('addCustomer', {
      name: customer.name,
      originalAmount: customer.originalAmount,
      interestRate,
      collectorIds: customer.collectorIds,
      userId: leaderId,
      requestId,
    });
    if (result.status === 'error') {
      throw new Error(result.message || 'تعذر إضافة العميل.');
    }
    return result;
  },

  deleteCustomer: async (customerId: string, userId: string, requestId?: string) => {
    const result = await callApi('deleteCustomer', { customerId, userId, requestId });
    if (result.status === 'error') {
      throw new Error(result.message || 'تعذر حذف العميل.');
    }
    return result;
  },

  resetDailyStatus: async () => {
    const result = await callApi('resetDaily');
    if (result.status === 'error') {
      throw new Error(result.message || 'تعذر إعادة ضبط الحالة اليومية.');
    }
    return result;
  },

  updateCustomerName: async (customerId: string, newName: string, requestId?: string) => {
    const result = await callApi('updateCustomerName', { customerId, newName, requestId });
    if (result.status === 'error') {
      throw new Error(result.message || 'تعذر تحديث الاسم.');
    }
    return result;
  },

  updateCustomerCollectors: async (customerId: string, collectorIds: string[]) => {
    const result = await callApi('updateCustomerCollectors', { customerId, collectorIds });
    if (result.status === 'error') {
      throw new Error(result.message || 'تعذر تحديث المحصلين.');
    }
    return result;
  },

  pollChanges: async (clientVersion: number) => {
    return await callApi('pollChanges', { clientVersion }, { timeoutMs: 12000 });
  },

  getReport: async (month: number, year: number, collectorId: string) => {
    return await callApi('getReport', { month, year, collectorId });
  },

  getComprehensiveReport: async () => {
    return await callApi('getComprehensiveReport', {}, { timeoutMs: 40000 });
  },

  updateCustomerDebt: async (
    customerId: string,
    newOriginalAmount: number,
    userId: string,
    requestId?: string
  ) => {
    const result = await callApi('updateCustomerDebt', {
      customerId,
      newOriginalAmount,
      userId,
      requestId,
    });
    if (result.status === 'error') {
      throw new Error(result.message || 'تعذر تعديل المديونية.');
    }
    return result;
  },

  getCustomerTransactions: async (customerId: string) => {
    return await callApi('getCustomerTransactions', { customerId });
  },

  getYearExpenses: async () => {
    return await callApi('getYearExpenses', {});
  },

  addDeadCase: async (name: string, userId: string, requestId?: string) => {
    const result = await callApi('addDeadCase', { name, userId, requestId });
    if (result.status === 'error') {
      throw new Error(result.message || 'تعذر إضافة الحالة.');
    }
    return result;
  },
};