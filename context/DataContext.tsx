import React, { createContext, useContext, useState, useEffect, useRef, useCallback, ReactNode } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { Customer, SystemState, Transaction, User, CollectorStats, DeadCase } from '../types';
import { apiService } from '../services/apiService';
import { useAuth } from './AuthContext';
import { ceilMoney, calculateProfit, parsePositiveInt, parseNonNegativeInt } from '../utils/moneyUtils';
import { createRequestId } from '../utils/requestId';

interface DataContextType {
  customers: Customer[];
  transactions: Transaction[];
  systemState: SystemState;
  users: User[];
  isLoading: boolean;
  isSubmitting: boolean;
  loadError: string | null;
  dataVersion: number;
  refreshData: () => Promise<void>;
  addExpense: (amount: number, description: string, userId: string, requestId?: string) => Promise<void>;
  addCash: (amount: number, description: string, userId: string, requestId?: string) => Promise<void>;
  receiveHandover: (collectorId: string, amount: number, leaderId: string, requestId?: string) => Promise<void>;
  collectDebt: (customerId: string, amount: number, collectorId: string, requestId?: string) => Promise<void>;
  addCustomer: (name: string, originalAmount: number, interestRate: number, collectorIds: string[], leaderId: string, requestId?: string) => Promise<void>;
  topUpDebt: (customerId: string, originalAmount: number, interestRate: number, userId: string, requestId?: string) => Promise<void>;
  fullSettlement: (customerId: string, receivedAmount: number, leaderId: string, requestId?: string) => Promise<void>;
  undoLastTransaction: (customerId: string, userId: string, requestId?: string, expectedTxId?: string) => Promise<void>;
  updateCustomerName: (customerId: string, newName: string, requestId?: string) => Promise<void>;
  updateCustomerCollectors: (customerId: string, collectorIds: string[]) => Promise<void>;
  deleteCustomer: (customerId: string, userId: string, requestId?: string) => Promise<void>;
  resetDailyStatus: () => Promise<void>;
  updateCustomerDebt: (customerId: string, newOriginalAmount: number, userId: string, requestId?: string) => Promise<void>;
  getCollectorStats: (collectorId: string) => CollectorStats;
  getAllCollectors: () => CollectorStats[];
  deadCases: DeadCase[];
  addDeadIncome: (amount: number, note: string, userId: string, requestId?: string) => Promise<void>;
  addDeadCase: (name: string, userId: string, requestId?: string) => Promise<void>;
  addDeadExpense: (amount: number, note: string, userId: string, requestId?: string) => Promise<void>;
}

const DEFAULT_SYSTEM_STATE: SystemState = {
  cashBalance: 0,
  marketDebt: 0,
  deadBalance: 0,
  deadSpent: 0,
  managerName: 'الحاج / محمد صبحي',
};

const DataContext = createContext<DataContextType | undefined>(undefined);

const ensureOnline = () => {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('لا يوجد اتصال بالإنترنت. يرجى المحاولة عند عودة الاتصال.');
  }
};

const NON_FINANCIAL_TX_TYPES = new Set([
  'update_name',
  'sys_error',
  'delete_customer',
  'surplus',
  'add_cash',
]);

const findLatestUndoableTxId = (txList: Transaction[], customerId: string): string | undefined => {
  const target = String(customerId || '').trim();
  if (!target) return undefined;
  for (let i = 0; i < txList.length; i++) {
    const tx = txList[i];
    if (NON_FINANCIAL_TX_TYPES.has(String(tx.type || ''))) continue;
    if (String(tx.customerId || '').trim() === target && tx.id) {
      return tx.id;
    }
  }
  return undefined;
};

export const DataProvider = ({ children }: { children?: ReactNode }) => {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [systemState, setSystemState] = useState<SystemState>(DEFAULT_SYSTEM_STATE);
  const [deadCases, setDeadCases] = useState<DeadCase[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [dataVersion, setDataVersion] = useState<number>(0);

  const { isAuthenticated, currentUser } = useAuth();

  const currentVersionRef = useRef<number>(0);
  const customersRef = useRef<Customer[]>([]);
  const usersRef = useRef<User[]>([]);
  const transactionsRef = useRef<Transaction[]>([]);
  const inFlightRef = useRef<boolean>(false);
  const isFetchingRef = useRef<boolean>(false);
  const isActiveRef = useRef<boolean>(typeof document !== 'undefined' ? !document.hidden : true);

  const acquireWriteLock = useCallback(() => {
    if (inFlightRef.current) {
      throw new Error('جاري تنفيذ عملية أخرى بالفعل، يرجى الانتظار لحظة.');
    }
    inFlightRef.current = true;
    setIsSubmitting(true);
  }, []);

  const releaseWriteLock = useCallback(() => {
    inFlightRef.current = false;
    setIsSubmitting(false);
  }, []);

  useEffect(() => {
    customersRef.current = customers;
  }, [customers]);

  useEffect(() => {
    usersRef.current = users;
  }, [users]);

  useEffect(() => {
    transactionsRef.current = transactions;
  }, [transactions]);

  const syncVersionAfterWrite = useCallback((res: any) => {
    if (res && typeof res.version === 'number') {
      if (typeof res.prevVersion !== 'number' || res.prevVersion <= currentVersionRef.current) {
        currentVersionRef.current = res.version;
        setDataVersion(res.version);
      }
    }
  }, []);

  const loadData = useCallback(async (silent = false): Promise<number> => {
    if (isFetchingRef.current) return currentVersionRef.current;
    isFetchingRef.current = true;
    if (!silent) {
      setIsLoading(true);
      setLoadError(null);
    }
    try {
      const res = await apiService.fetchInitialData();
      if (res?.status === 'success' && res.data) {
        const data = res.data;
        const nextUsers = data.users || [];
        const nextCustomers = data.customers || [];

        usersRef.current = nextUsers;
        customersRef.current = nextCustomers;

        setUsers(nextUsers);
        setCustomers(nextCustomers);
        setTransactions(data.transactions || []);
        setSystemState({
          cashBalance: ceilMoney(data.cashBalance),
          marketDebt: ceilMoney(data.marketDebt),
          deadBalance: ceilMoney(data.deadBalance),
          deadSpent: ceilMoney(data.deadSpent),
          managerName: data.managerName || 'الحاج / محمد صبحي',
        });
        setDeadCases(data.deadCases || []);
        setLoadError(null);
        if (typeof res.version === 'number') {
          currentVersionRef.current = res.version;
          setDataVersion(res.version);
        }
        return res.version || currentVersionRef.current;
      }
      if (!silent && res?.message) {
        setLoadError(res.message);
      }
    } catch (error: any) {
      if (!silent) {
        setLoadError(error?.message || 'تعذر تحميل البيانات من الخادم.');
      }
    } finally {
      isFetchingRef.current = false;
      if (!silent) setIsLoading(false);
    }
    return currentVersionRef.current;
  }, []);

  const refreshData = useCallback(async () => {
    await loadData(true);
  }, [loadData]);

  const addExpense = useCallback(
    async (amount: number, description: string, userId: string, requestId?: string) => {
      ensureOnline();
      const safeAmount = parsePositiveInt(amount);
      if (!safeAmount) throw new Error('يرجى إدخال مبلغ صحيح أكبر من صفر.');
      const cleanDesc = description.trim();
      if (!cleanDesc) throw new Error('يرجى إدخال وصف المصروف.');
      if (safeAmount > systemState.cashBalance) {
        throw new Error(`رصيد الخزينة غير كافٍ لتسجيل المصروف (المتاح: ${systemState.cashBalance.toLocaleString('en-US')}).`);
      }

      acquireWriteLock();
      const prevSystemState = systemState;
      const prevTransactions = transactions;
      const id = requestId || createRequestId('exp');

      try {
        setSystemState((prev) => ({ ...prev, cashBalance: prev.cashBalance - safeAmount }));
        const newTx: Transaction = {
          id,
          type: 'expense',
          amount: safeAmount,
          date: new Date().toISOString(),
          userId,
          description: cleanDesc,
        };
        setTransactions((prev) => [newTx, ...prev]);
        const res = await apiService.addTransaction(newTx);
        if (res?.txId && res.txId !== id) {
          setTransactions((prev) => prev.map((t) => (t.id === id ? { ...t, id: res.txId } : t)));
        }
        syncVersionAfterWrite(res);
      } catch (error) {
        setSystemState(prevSystemState);
        setTransactions(prevTransactions);
        throw error;
      } finally {
        releaseWriteLock();
      }
    },
    [systemState, transactions, syncVersionAfterWrite, acquireWriteLock, releaseWriteLock]
  );

  const addCash = useCallback(
    async (amount: number, description: string, userId: string, requestId?: string) => {
      ensureOnline();
      const safeAmount = parsePositiveInt(amount);
      if (!safeAmount) throw new Error('يرجى إدخال مبلغ صحيح أكبر من صفر.');

      acquireWriteLock();
      const prevSystemState = systemState;
      const prevTransactions = transactions;
      const id = requestId || createRequestId('cash');

      try {
        setSystemState((prev) => ({ ...prev, cashBalance: prev.cashBalance + safeAmount }));
        const newTx: Transaction = {
          id,
          type: 'add_cash',
          amount: safeAmount,
          date: new Date().toISOString(),
          userId,
          description: `Add Cash: ${description.trim() || 'بدون وصف'}`,
        };
        setTransactions((prev) => [newTx, ...prev]);
        const res = await apiService.addTransaction(newTx);
        if (res?.txId && res.txId !== id) {
          setTransactions((prev) => prev.map((t) => (t.id === id ? { ...t, id: res.txId } : t)));
        }
        syncVersionAfterWrite(res);
      } catch (error) {
        setSystemState(prevSystemState);
        setTransactions(prevTransactions);
        throw error;
      } finally {
        releaseWriteLock();
      }
    },
    [systemState, transactions, syncVersionAfterWrite, acquireWriteLock, releaseWriteLock]
  );

  const receiveHandover = useCallback(
    async (collectorId: string, amount: number, leaderId: string, requestId?: string) => {
      ensureOnline();
      const safeAmount = parsePositiveInt(amount);
      if (!safeAmount) throw new Error('مبلغ التوريد يجب أن يكون أكبر من صفر.');
      const collectorWallet = usersRef.current.find((u) => u.id === collectorId)?.walletBalance || 0;
      if (safeAmount > collectorWallet) {
        throw new Error(`المبلغ المطلوب توريده أكبر من عهدة المحصل (${collectorWallet.toLocaleString('en-US')}).`);
      }

      acquireWriteLock();
      const prevSystemState = systemState;
      const prevTransactions = transactions;
      const prevUsers = usersRef.current;
      const id = requestId || createRequestId('handover');

      try {
        const collectorName = usersRef.current.find((u) => u.id === collectorId)?.name || collectorId;
        setSystemState((prev) => ({ ...prev, cashBalance: prev.cashBalance + safeAmount }));
        const newTx: Transaction = {
          id,
          type: 'handover',
          amount: safeAmount,
          date: new Date().toISOString(),
          userId: leaderId,
          description: `Handover from ${collectorName}|COL:${collectorId}`,
        };
        setTransactions((prev) => [newTx, ...prev]);
        setUsers((prev) =>
          prev.map((u) =>
            u.id === collectorId ? { ...u, walletBalance: (u.walletBalance || 0) - safeAmount } : u
          )
        );
        const res = await apiService.addTransaction(newTx);
        if (res?.txId && res.txId !== id) {
          setTransactions((prev) => prev.map((t) => (t.id === id ? { ...t, id: res.txId } : t)));
        }
        syncVersionAfterWrite(res);
      } catch (error) {
        setSystemState(prevSystemState);
        setTransactions(prevTransactions);
        setUsers(prevUsers);
        throw error;
      } finally {
        releaseWriteLock();
      }
    },
    [systemState, transactions, syncVersionAfterWrite, acquireWriteLock, releaseWriteLock]
  );

  const collectDebt = useCallback(
    async (customerId: string, amount: number, collectorId: string, requestId?: string) => {
      ensureOnline();
      const safeAmount = parsePositiveInt(amount);
      if (!safeAmount) throw new Error('يرجى إدخال مبلغ تحصيل صحيح أكبر من صفر.');
      const targetCustomer = customersRef.current.find((c) => c.id === customerId);
      if (!targetCustomer) throw new Error('العميل غير موجود.');
      if (targetCustomer.totalDebt <= 0) {
        throw new Error('تم سداد مديونية هذا العميل بالكامل بالفعل.');
      }

      const paidToDebt = Math.min(safeAmount, targetCustomer.totalDebt);
      const surplus = safeAmount - paidToDebt;

      acquireWriteLock();
      const now = new Date().toISOString();
      const user = usersRef.current.find((u) => u.id === collectorId);
      const isLeader = user?.role === 'leader';
      const id = requestId || createRequestId('col');

      const prevCustomers = [...customersRef.current];
      const prevSystemState = { ...systemState };
      const prevTransactions = [...transactions];
      const prevUsers = [...usersRef.current];

      setCustomers((prev) =>
        prev.map((c) => {
          if (c.id === customerId) {
            const newDebt = c.totalDebt - paidToDebt;
            return {
              ...c,
              totalDebt: newDebt,
              status: newDebt === 0 ? 'done' : 'pending',
              lastPaymentAmount: paidToDebt,
              lastPaymentDate: now,
            };
          }
          return c;
        })
      );

      setSystemState((prev) => ({
        ...prev,
        marketDebt: prev.marketDebt - paidToDebt,
        cashBalance: isLeader ? prev.cashBalance + safeAmount : prev.cashBalance,
      }));

      const apiTx: Transaction = {
        id,
        type: 'collection',
        amount: safeAmount,
        date: now,
        userId: collectorId,
        customerId,
        description: 'Collection',
      };

      const optimisticTx: Transaction = {
        ...apiTx,
        amount: paidToDebt,
        description: surplus > 0 ? `Collection (Surplus: ${surplus})` : 'Collection',
      };

      const extraTxs: Transaction[] = [];
      if (surplus > 0) {
        extraTxs.push({
          id: `${id}S`,
          type: isLeader ? 'add_cash' : 'surplus',
          amount: surplus,
          date: now,
          userId: collectorId,
          customerId,
          description: isLeader
            ? `فائض/إكرامية سداد من العميل: ${targetCustomer.name} (المتبقي: ${targetCustomer.totalDebt}، المدفوع: ${safeAmount})`
            : `فائض/إكرامية سداد من العميل: ${targetCustomer.name} (ضمن عهدة المحصل — المتبقي: ${targetCustomer.totalDebt}، المدفوع: ${safeAmount})`,
        });
      }

      setTransactions((prev) => [...extraTxs, optimisticTx, ...prev]);

      if (user && !isLeader) {
        setUsers((prev) =>
          prev.map((u) =>
            u.id === collectorId
              ? {
                  ...u,
                  walletBalance: (u.walletBalance || 0) + safeAmount,
                  monthlyCollected: (u.monthlyCollected || 0) + paidToDebt,
                }
              : u
          )
        );
      }

      try {
        const res = await apiService.addTransaction(apiTx);
        if (res?.txId && res.txId !== id) {
          const nextSurplusId = res.surplusTxId || `${res.txId}S`;
          setTransactions((prev) =>
            prev.map((t) => {
              if (t.id === id) return { ...t, id: res.txId };
              if (t.id === `${id}S`) return { ...t, id: nextSurplusId };
              return t;
            })
          );
        }
        syncVersionAfterWrite(res);
      } catch (error) {
        setCustomers(prevCustomers);
        setSystemState(prevSystemState);
        setTransactions(prevTransactions);
        setUsers(prevUsers);
        throw error;
      } finally {
        releaseWriteLock();
      }
    },
    [systemState, transactions, syncVersionAfterWrite, acquireWriteLock, releaseWriteLock]
  );

  const addCustomer = useCallback(
    async (
      name: string,
      originalAmount: number,
      interestRate: number,
      collectorIds: string[],
      leaderId: string,
      requestId?: string
    ) => {
      ensureOnline();
      const safeName = name.trim();
      const ceiledAmount = parsePositiveInt(originalAmount);
      if (!safeName) throw new Error('يرجى إدخال اسم العميل.');
      if (!ceiledAmount) throw new Error('يرجى إدخال مبلغ صحيح أكبر من صفر.');
      if (!collectorIds.length) throw new Error('يرجى اختيار محصل واحد على الأقل.');
      if (!Number.isFinite(interestRate) || interestRate < 0) {
        throw new Error('نسبة الفائدة غير صالحة.');
      }
      if (ceiledAmount > systemState.cashBalance) {
        throw new Error(`رصيد الخزينة غير كافٍ لصرف السلفة (المتاح: ${systemState.cashBalance.toLocaleString('en-US')}).`);
      }

      acquireWriteLock();
      const prevCustomers = customersRef.current;
      const prevSystemState = systemState;
      const prevTransactions = transactions;
      const id = requestId || createRequestId('cust');

      try {
        const profit = calculateProfit(ceiledAmount, interestRate);
        const totalDebt = ceiledAmount + profit;

        setSystemState((prev) => ({
          ...prev,
          cashBalance: prev.cashBalance - ceiledAmount,
          marketDebt: prev.marketDebt + totalDebt,
        }));

        const newCustomer: Customer = {
          id,
          name: safeName,
          originalAmount: ceiledAmount,
          totalDebt,
          collectorIds,
          status: 'pending',
          lastPaymentAmount: 0,
        };
        setCustomers((prev) => [newCustomer, ...prev]);

        const newTx: Transaction = {
          id: `${id}_tx`,
          type: 'new_customer',
          amount: totalDebt,
          date: new Date().toISOString(),
          userId: leaderId,
          customerId: newCustomer.id,
          description: `New Loan (Int: ${interestRate * 100}%)`,
          meta: { originalAmount: ceiledAmount, interestRate, profit },
        };
        setTransactions((prev) => [newTx, ...prev]);

        const res = await apiService.createCustomer(newCustomer, leaderId, interestRate, id);
        if (res?.newId && res.newId !== id) {
          setCustomers((prev) =>
            prev.map((c) => (c.id === id ? { ...c, id: res.newId } : c))
          );
        }
        if ((res?.newId && res.newId !== id) || res?.txId) {
          setTransactions((prev) =>
            prev.map((t) =>
              t.id === `${id}_tx`
                ? {
                    ...t,
                    id: res.txId || t.id,
                    customerId: res.newId || t.customerId,
                  }
                : t
            )
          );
        }
        syncVersionAfterWrite(res);
        await loadData(true);
      } catch (error) {
        setCustomers(prevCustomers);
        setSystemState(prevSystemState);
        setTransactions(prevTransactions);
        throw error;
      } finally {
        releaseWriteLock();
      }
    },
    [systemState, transactions, syncVersionAfterWrite, loadData, acquireWriteLock, releaseWriteLock]
  );

  const topUpDebt = useCallback(
    async (
      customerId: string,
      originalAmount: number,
      interestRate: number,
      userId: string,
      requestId?: string
    ) => {
      ensureOnline();
      const ceiledAmount = parsePositiveInt(originalAmount);
      if (!ceiledAmount) throw new Error('يرجى إدخال مبلغ صحيح أكبر من صفر.');
      if (!Number.isFinite(interestRate) || interestRate < 0) {
        throw new Error('نسبة الفائدة غير صالحة.');
      }
      if (ceiledAmount > systemState.cashBalance) {
        throw new Error(`رصيد الخزينة غير كافٍ لصرف الزيادة (المتاح: ${systemState.cashBalance.toLocaleString('en-US')}).`);
      }

      acquireWriteLock();
      const id = requestId || createRequestId('topup');
      const prevCustomers = [...customersRef.current];
      const prevSystemState = { ...systemState };
      const prevTransactions = [...transactions];

      try {
        const profit = calculateProfit(ceiledAmount, interestRate);
        const totalNewDebt = ceiledAmount + profit;

        setSystemState((prev) => ({
          ...prev,
          cashBalance: prev.cashBalance - ceiledAmount,
          marketDebt: prev.marketDebt + totalNewDebt,
        }));
        setCustomers((prev) =>
          prev.map((c) => {
            if (c.id === customerId) {
              return {
                ...c,
                totalDebt: c.totalDebt + totalNewDebt,
                originalAmount: c.originalAmount + ceiledAmount,
                status: 'pending',
              };
            }
            return c;
          })
        );
        const newTx: Transaction = {
          id,
          type: 'topup',
          amount: totalNewDebt,
          date: new Date().toISOString(),
          userId,
          customerId,
          description: `Top Up (Int: ${interestRate * 100}%)`,
          meta: { originalAmount: ceiledAmount, interestRate, profit },
        };
        setTransactions((prev) => [newTx, ...prev]);
        const res = await apiService.addTransaction(newTx);
        if (res?.txId && res.txId !== id) {
          setTransactions((prev) => prev.map((t) => (t.id === id ? { ...t, id: res.txId } : t)));
        }
        syncVersionAfterWrite(res);
      } catch (error) {
        setCustomers(prevCustomers);
        setSystemState(prevSystemState);
        setTransactions(prevTransactions);
        throw error;
      } finally {
        releaseWriteLock();
      }
    },
    [systemState, transactions, syncVersionAfterWrite, acquireWriteLock, releaseWriteLock]
  );

  const fullSettlement = useCallback(
    async (customerId: string, receivedAmount: number, leaderId: string, requestId?: string) => {
      ensureOnline();
      if (currentUser?.role !== 'leader') {
        throw new Error('التسوية الكلية متاحة للمدير فقط.');
      }
      const safeReceived = parseNonNegativeInt(receivedAmount);
      if (safeReceived === null) throw new Error('يرجى إدخال مبلغ صحيح.');

      const customer = customersRef.current.find((c) => c.id === customerId);
      if (!customer) throw new Error('العميل غير موجود.');
      if (safeReceived > customer.totalDebt) {
        throw new Error('المبلغ المستلم لا يمكن أن يتجاوز إجمالي المديونية.');
      }

      acquireWriteLock();
      const id = requestId || createRequestId('settle');
      const prevCustomers = [...customersRef.current];
      const prevSystemState = { ...systemState };
      const prevTransactions = [...transactions];

      try {
        const oldTotalDebt = customer.totalDebt;
        const discount = Math.max(0, oldTotalDebt - safeReceived);

        setSystemState((prev) => ({
          ...prev,
          cashBalance: prev.cashBalance + safeReceived,
          marketDebt: prev.marketDebt - oldTotalDebt,
        }));
        setCustomers((prev) =>
          prev.map((c) =>
            c.id === customerId
              ? {
                  ...c,
                  totalDebt: 0,
                  status: 'settled',
                  lastPaymentAmount: safeReceived,
                  lastPaymentDate: new Date().toISOString(),
                }
              : c
          )
        );
        const newTx: Transaction = {
          id,
          type: 'full_settlement',
          amount: safeReceived,
          date: new Date().toISOString(),
          userId: leaderId,
          customerId,
          description: `Full Settlement (Disc: ${discount})`,
        };
        setTransactions((prev) => [newTx, ...prev]);
        const res = await apiService.addTransaction(newTx);
        if (res?.txId && res.txId !== id) {
          setTransactions((prev) => prev.map((t) => (t.id === id ? { ...t, id: res.txId } : t)));
        }
        syncVersionAfterWrite(res);
      } catch (error) {
        setCustomers(prevCustomers);
        setSystemState(prevSystemState);
        setTransactions(prevTransactions);
        throw error;
      } finally {
        releaseWriteLock();
      }
    },
    [systemState, transactions, syncVersionAfterWrite, currentUser?.role, acquireWriteLock, releaseWriteLock]
  );

  const undoLastTransaction = useCallback(
    async (customerId: string, userId: string, requestId?: string, expectedTxId?: string) => {
      ensureOnline();
      acquireWriteLock();
      const id = requestId || createRequestId('undo');
      const targetExpectedTxId =
        expectedTxId || findLatestUndoableTxId(transactionsRef.current, customerId);
      try {
        await apiService.addTransaction({
          id,
          type: 'undo' as any,
          amount: 0,
          date: new Date().toISOString(),
          customerId,
          userId,
          meta: targetExpectedTxId ? { expectedTxId: targetExpectedTxId } : undefined,
        });
        await loadData(true);
      } finally {
        releaseWriteLock();
      }
    },
    [loadData, acquireWriteLock, releaseWriteLock]
  );

  const updateCustomerName = useCallback(
    async (customerId: string, newName: string, requestId?: string) => {
      ensureOnline();
      const safeName = newName.trim();
      if (!safeName) throw new Error('يرجى إدخال اسم صحيح.');

      acquireWriteLock();
      const prevCustomers = customersRef.current;
      const id = requestId || createRequestId('rename');
      try {
        setCustomers((prev) =>
          prev.map((c) => (c.id === customerId ? { ...c, name: safeName } : c))
        );
        const res = await apiService.updateCustomerName(customerId, safeName, id);
        syncVersionAfterWrite(res);
      } catch (error) {
        setCustomers(prevCustomers);
        throw error;
      } finally {
        releaseWriteLock();
      }
    },
    [syncVersionAfterWrite, acquireWriteLock, releaseWriteLock]
  );

  const updateCustomerCollectors = useCallback(
    async (customerId: string, collectorIds: string[]) => {
      ensureOnline();
      if (!collectorIds.length) throw new Error('يرجى اختيار محصل واحد على الأقل.');

      acquireWriteLock();
      const prevCustomers = customersRef.current;
      try {
        setCustomers((prev) =>
          prev.map((c) => (c.id === customerId ? { ...c, collectorIds } : c))
        );
        const res = await apiService.updateCustomerCollectors(customerId, collectorIds);
        syncVersionAfterWrite(res);
      } catch (error) {
        setCustomers(prevCustomers);
        throw error;
      } finally {
        releaseWriteLock();
      }
    },
    [syncVersionAfterWrite, acquireWriteLock, releaseWriteLock]
  );

  const deleteCustomer = useCallback(
    async (customerId: string, userId: string, requestId?: string) => {
      ensureOnline();
      const customer = customersRef.current.find((c) => c.id === customerId);
      if (customer && customer.totalDebt > 0) {
        throw new Error('لا يمكن حذف عميل عليه مديونية متبقية.');
      }

      acquireWriteLock();
      const id = requestId || createRequestId('del');
      const prevCustomers = [...customersRef.current];
      const prevSystemState = { ...systemState };

      try {
        setCustomers((prev) => prev.filter((c) => c.id !== customerId));
        const res = await apiService.deleteCustomer(customerId, userId, id);
        syncVersionAfterWrite(res);
      } catch (error) {
        setCustomers(prevCustomers);
        setSystemState(prevSystemState);
        throw error;
      } finally {
        releaseWriteLock();
      }
    },
    [systemState, syncVersionAfterWrite, acquireWriteLock, releaseWriteLock]
  );

  const resetDailyStatus = useCallback(async () => {
    ensureOnline();
    acquireWriteLock();
    const prevCustomers = customersRef.current;
    try {
      setCustomers((prev) =>
        prev.map((c) => (c.totalDebt > 0 ? { ...c, status: 'pending' } : c))
      );
      const res = await apiService.resetDailyStatus();
      syncVersionAfterWrite(res);
    } catch (error) {
      setCustomers(prevCustomers);
      throw error;
    } finally {
      releaseWriteLock();
    }
  }, [syncVersionAfterWrite, acquireWriteLock, releaseWriteLock]);

  const updateCustomerDebt = useCallback(
    async (customerId: string, newOriginalAmount: number, userId: string, requestId?: string) => {
      ensureOnline();
      const ceiledAmount = parsePositiveInt(newOriginalAmount);
      if (!ceiledAmount) throw new Error('المبلغ الجديد يجب أن يكون عددًا صحيحًا أكبر من صفر.');

      acquireWriteLock();
      const id = requestId || createRequestId('upd_debt');
      try {
        await apiService.updateCustomerDebt(customerId, ceiledAmount, userId, id);
        await loadData(true);
      } finally {
        releaseWriteLock();
      }
    },
    [loadData, acquireWriteLock, releaseWriteLock]
  );

  // Auth-aware & visibility-aware 7-second polling lifecycle (no offline replay queue)
  useEffect(() => {
    if (!isAuthenticated) {
      currentVersionRef.current = 0;
      setCustomers([]);
      setTransactions([]);
      setUsers([]);
      setDeadCases([]);
      setSystemState(DEFAULT_SYSTEM_STATE);
      setLoadError(null);
      setIsLoading(false);
      return;
    }

    let cancelled = false;
    let pollTimer: ReturnType<typeof setTimeout> | null = null;
    let appStateHandle: { remove: () => Promise<void> } | null = null;

    const clearPollTimer = () => {
      if (pollTimer !== null) {
        clearTimeout(pollTimer);
        pollTimer = null;
      }
    };

    const scheduleNextPoll = () => {
      if (cancelled || !isActiveRef.current) return;
      clearPollTimer();
      pollTimer = setTimeout(runPoll, 7000);
    };

    const runPoll = async () => {
      if (cancelled || !isActiveRef.current) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        scheduleNextPoll();
        return;
      }
      try {
        const res = await apiService.pollChanges(currentVersionRef.current);
        if (!cancelled && res?.updated) {
          await loadData(true);
        }
      } catch {
        // Retry next cycle
      } finally {
        scheduleNextPoll();
      }
    };

    const handleActiveChange = (active: boolean) => {
      if (cancelled) return;
      const wasActive = isActiveRef.current;
      isActiveRef.current = active;
      if (!active) {
        clearPollTimer();
      } else if (!wasActive) {
        clearPollTimer();
        runPoll();
      }
    };

    const onVisibilityChange = () => {
      handleActiveChange(!document.hidden);
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    CapacitorApp.addListener('appStateChange', ({ isActive }) => {
      handleActiveChange(isActive);
    })
      .then((handle) => {
        if (cancelled) {
          handle.remove().catch(() => {});
        } else {
          appStateHandle = handle;
        }
      })
      .catch(() => {});

    const init = async () => {
      isActiveRef.current = !document.hidden;
      await loadData(false);
      if (cancelled) return;
      scheduleNextPoll();
    };
    init();

    return () => {
      cancelled = true;
      clearPollTimer();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      try {
        appStateHandle?.remove();
      } catch {}
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated]);

  const getCollectorStats = useCallback(
    (collectorId: string): CollectorStats => {
      const user = users.find((u) => u.id === collectorId);
      return {
        id: collectorId,
        name: user?.name || collectorId,
        monthlyCollected: ceilMoney(user?.monthlyCollected),
        readyToHandover: ceilMoney(user?.walletBalance),
      };
    },
    [users]
  );

  const getAllCollectors = useCallback(() => {
    return users.filter((u) => u.role === 'collector').map((u) => getCollectorStats(u.id));
  }, [users, getCollectorStats]);

  const addDeadIncome = useCallback(
    async (amount: number, note: string, userId: string, requestId?: string) => {
      ensureOnline();
      const safeAmount = parsePositiveInt(amount);
      if (!safeAmount) throw new Error('يرجى إدخال مبلغ صحيح أكبر من صفر.');

      acquireWriteLock();
      const prevSysState = { ...systemState };
      const prevTx = [...transactions];
      const id = requestId || createRequestId('di');
      try {
        setSystemState((prev) => ({
          ...prev,
          deadBalance: (prev.deadBalance || 0) + safeAmount,
          cashBalance: prev.cashBalance + safeAmount,
        }));
        const newTx: Transaction = {
          id,
          type: 'dead_income',
          amount: safeAmount,
          date: new Date().toISOString(),
          userId,
          customerId: '',
          description: note.trim() || 'وارد لحالات الوفاة',
        };
        setTransactions((prev) => [newTx, ...prev]);
        const res = await apiService.addTransaction(newTx);
        if (res?.txId && res.txId !== id) {
          setTransactions((prev) => prev.map((t) => (t.id === id ? { ...t, id: res.txId } : t)));
        }
        syncVersionAfterWrite(res);
      } catch (err) {
        setSystemState(prevSysState);
        setTransactions(prevTx);
        throw err;
      } finally {
        releaseWriteLock();
      }
    },
    [systemState, transactions, syncVersionAfterWrite, acquireWriteLock, releaseWriteLock]
  );

  const addDeadCase = useCallback(
    async (name: string, userId: string, requestId?: string) => {
      ensureOnline();
      const safeName = name.trim();
      if (!safeName) throw new Error('يرجى إدخال اسم الحالة.');

      acquireWriteLock();
      const prevDeadCases = [...deadCases];
      const tempId = requestId || createRequestId('dc');
      try {
        const newCase: DeadCase = {
          id: tempId,
          name: safeName,
          totalDispensed: 0,
          status: 'active',
          createdAt: new Date().toISOString(),
        };
        setDeadCases((prev) => [newCase, ...prev]);
        const res = await apiService.addDeadCase(safeName, userId, tempId);
        if (res && res.newId && res.newId !== tempId) {
          setDeadCases((prev) =>
            prev.map((c) => (c.id === tempId ? { ...c, id: res.newId } : c))
          );
        }
        syncVersionAfterWrite(res);
      } catch (err) {
        setDeadCases(prevDeadCases);
        throw err;
      } finally {
        releaseWriteLock();
      }
    },
    [deadCases, syncVersionAfterWrite, acquireWriteLock, releaseWriteLock]
  );

  const addDeadExpense = useCallback(
    async (amount: number, note: string, userId: string, requestId?: string) => {
      ensureOnline();
      const safeAmount = parsePositiveInt(amount);
      if (!safeAmount) throw new Error('يرجى إدخال مبلغ صحيح أكبر من صفر.');
      const currentDeadBalance = systemState.deadBalance || 0;
      if (safeAmount > currentDeadBalance) {
        throw new Error(`لا يمكن صرف مبلغ أكبر من المتبقي (${currentDeadBalance.toLocaleString('en-US')})`);
      }
      if (safeAmount > systemState.cashBalance) {
        throw new Error(`رصيد الخزينة غير كافٍ لصرف المبلغ (المتاح: ${systemState.cashBalance.toLocaleString('en-US')})`);
      }

      acquireWriteLock();
      const prevSysState = { ...systemState };
      const prevTx = [...transactions];
      const id = requestId || createRequestId('de');
      try {
        setSystemState((prev) => ({
          ...prev,
          deadBalance: (prev.deadBalance || 0) - safeAmount,
          deadSpent: (prev.deadSpent || 0) + safeAmount,
          cashBalance: prev.cashBalance - safeAmount,
        }));

        const newTx: Transaction = {
          id,
          type: 'dead_expense',
          amount: safeAmount,
          date: new Date().toISOString(),
          userId,
          customerId: '',
          description: note.trim() || 'منصرف حالات وفاة',
        };
        setTransactions((prev) => [newTx, ...prev]);
        const res = await apiService.addTransaction(newTx);
        if (res?.txId && res.txId !== id) {
          setTransactions((prev) => prev.map((t) => (t.id === id ? { ...t, id: res.txId } : t)));
        }
        syncVersionAfterWrite(res);
      } catch (err) {
        setSystemState(prevSysState);
        setTransactions(prevTx);
        throw err;
      } finally {
        releaseWriteLock();
      }
    },
    [systemState, transactions, syncVersionAfterWrite, acquireWriteLock, releaseWriteLock]
  );

  const contextValue = React.useMemo(
    () => ({
      customers,
      transactions,
      systemState,
      users,
      isLoading,
      isSubmitting,
      loadError,
      dataVersion,
      refreshData,
      addExpense,
      addCash,
      receiveHandover,
      collectDebt,
      addCustomer,
      topUpDebt,
      fullSettlement,
      undoLastTransaction,
      updateCustomerName,
      updateCustomerCollectors,
      deleteCustomer,
      resetDailyStatus,
      updateCustomerDebt,
      getCollectorStats,
      getAllCollectors,
      deadCases,
      addDeadIncome,
      addDeadCase,
      addDeadExpense,
    }),
    [
      customers,
      transactions,
      systemState,
      users,
      isLoading,
      isSubmitting,
      loadError,
      dataVersion,
      refreshData,
      addExpense,
      addCash,
      receiveHandover,
      collectDebt,
      addCustomer,
      topUpDebt,
      fullSettlement,
      undoLastTransaction,
      updateCustomerName,
      updateCustomerCollectors,
      deleteCustomer,
      resetDailyStatus,
      updateCustomerDebt,
      getCollectorStats,
      getAllCollectors,
      deadCases,
      addDeadIncome,
      addDeadCase,
      addDeadExpense,
    ]
  );

  return <DataContext.Provider value={contextValue}>{children}</DataContext.Provider>;
};

export const useData = () => {
  const context = useContext(DataContext);
  if (!context) throw new Error('useData must be used within DataProvider');
  return context;
};
