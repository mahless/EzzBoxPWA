import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useData } from '../context/DataContext';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useGlobalModal } from '../context/GlobalModalContext';
import { useBackButton } from '../hooks/useBackButton';
import { Card, Button, StatCard, Modal, Input } from '../components/UI';
import { Layout } from '../components/Layout';
import { ActivityLog } from '../components/ActivityLog';
import { ReportsPage } from './ReportsPage';
import { DeadCasesPage } from './DeadCasesPage';
import {
  CheckCircle2,
  Search,
  History,
  Edit2,
  RotateCcw,
  MoreVertical,
  Loader,
  Trash2,
  RefreshCw,
} from 'lucide-react';
import { formatCairoDate, isCairoPaidThisMonth, parseCairoDateInput } from '../utils/dateUtils';
import { formatMoney, parsePositiveInt } from '../utils/moneyUtils';
import { createRequestId } from '../utils/requestId';
import {
  findRecentDuplicateCollection,
  formatDuplicateCollectionWarning,
  formatElapsedArabic,
} from '../utils/duplicateGuard';
import {
  getTxDisplayMeta,
  getTxDotClass,
  getTxToneTextClass,
  isHiddenTx,
} from '../utils/txDisplay';
import { apiService } from '../services/apiService';
import PullToRefresh from 'react-simple-pull-to-refresh';

interface CollectorDashboardProps {
  isOnline?: boolean;
}

export const CollectorDashboard = ({ isOnline = true }: CollectorDashboardProps) => {
  const {
    customers,
    transactions,
    users,
    collectDebt,
    undoLastTransaction,
    updateCustomerName,
    deleteCustomer,
    refreshData,
    isSubmitting,
    isLoading,
  } = useData();
  const { currentUser } = useAuth();
  const { t } = useLanguage();
  const { showConfirm, showSuccessToast, showError, modalOptions } = useGlobalModal();

  const [view, setView] = useState<'dashboard' | 'activity_log' | 'reports' | 'dead_cases' | 'archive'>('dashboard');
  const [searchTerm, setSearchTerm] = useState('');
  const [activeCustomer, setActiveCustomer] = useState<string | null>(null);
  const [collectModalOpen, setCollectModalOpen] = useState(false);
  const [detailsModalOpen, setDetailsModalOpen] = useState(false);
  const [optionsModalOpen, setOptionsModalOpen] = useState(false);
  const [editNameModalOpen, setEditNameModalOpen] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);

  const [amountInput, setAmountInput] = useState('');
  const [editNameVal, setEditNameVal] = useState('');

  const collectReqIdRef = useRef<string>('');

  const sortedCustomers = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    const isArchive = view === 'archive';
    const filtered = customers.filter((c) => {
      if (!c.collectorIds.includes(currentUser!.id)) return false;
      const isDone = c.status === 'done' || c.status === 'settled' || c.totalDebt <= 0;
      const matchesSearch = c.name.toLowerCase().includes(query);
      return isArchive ? isDone && matchesSearch : !isDone && matchesSearch;
    });

    return filtered.sort((a, b) => {
      const aPaid = isCairoPaidThisMonth(a.lastPaymentDate);
      const bPaid = isCairoPaidThisMonth(b.lastPaymentDate);
      if (aPaid !== bPaid) return aPaid ? 1 : -1;
      if (aPaid && bPaid) {
        return (
          (parseCairoDateInput(b.lastPaymentDate || '').getTime() || 0) -
          (parseCairoDateInput(a.lastPaymentDate || '').getTime() || 0)
        );
      }
      return 0;
    });
  }, [customers, currentUser, searchTerm, view]);

  const myTransactions = useMemo(
    () => transactions.filter((tx) => tx.userId === currentUser!.id),
    [transactions, currentUser]
  );

  const me = users.find((u) => u.id === currentUser?.id);
  const readyToHandover = me?.walletBalance || 0;
  const monthlyCollected = me?.monthlyCollected || 0;

  useBackButton(() => {
    if (modalOptions) return false;
    if (isMenuOpen) {
      setIsMenuOpen(false);
      return true;
    }
    if (collectModalOpen) {
      setCollectModalOpen(false);
      return true;
    }
    if (detailsModalOpen) {
      setDetailsModalOpen(false);
      return true;
    }
    if (optionsModalOpen) {
      setOptionsModalOpen(false);
      return true;
    }
    if (editNameModalOpen) {
      setEditNameModalOpen(false);
      return true;
    }
    if (view !== 'dashboard') {
      setView('dashboard');
      return true;
    }
    return false;
  }, [isMenuOpen, collectModalOpen, detailsModalOpen, optionsModalOpen, editNameModalOpen, view, modalOptions]);

  const openCollectModal = (customerId: string) => {
    collectReqIdRef.current = createRequestId('col');
    setActiveCustomer(customerId);
    setAmountInput('');
    setCollectModalOpen(true);
  };

  const executeCollect = async (customerId: string, parsedAmount: number) => {
    try {
      await collectDebt(customerId, parsedAmount, currentUser!.id, collectReqIdRef.current);
      setCollectModalOpen(false);
      setAmountInput('');
      setActiveCustomer(null);
      showSuccessToast();
    } catch (error: any) {
      showError(error?.message || t('collectFailed'));
    }
  };

  const handleCollect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline) {
      showError(t('offlineNotice'));
      return;
    }
    const parsedAmount = parsePositiveInt(amountInput);
    if (!activeCustomer || !parsedAmount) {
      showError('يرجى إدخال مبلغ تحصيل صحيح أكبر من صفر.');
      return;
    }
    const recentDup = findRecentDuplicateCollection(transactions, activeCustomer, parsedAmount);
    if (recentDup) {
      const custName = customers.find((c) => c.id === activeCustomer)?.name || '';
      showConfirm(
        formatDuplicateCollectionWarning(custName, formatMoney(parsedAmount), recentDup.secondsAgo),
        async () => {
          await executeCollect(activeCustomer, parsedAmount);
        }
      );
      return;
    }
    await executeCollect(activeCustomer, parsedAmount);
  };

  const handleUndo = (customerId?: string) => {
    const targetId = customerId || activeCustomer;
    if (!targetId) return;
    if (!isOnline) {
      showError(t('offlineNotice'));
      return;
    }
    const reqId = createRequestId('undo');
    showConfirm(t('undoConfirm'), async () => {
      try {
        await undoLastTransaction(targetId, currentUser!.id, reqId);
        setOptionsModalOpen(false);
        showSuccessToast();
      } catch (e: any) {
        showError(e?.message || 'تعذر التراجع عن العملية.');
      }
    });
  };

  const handleUpdateName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline) {
      showError(t('offlineNotice'));
      return;
    }
    if (!activeCustomer || !editNameVal.trim()) {
      showError('يرجى إدخال اسم صحيح.');
      return;
    }
    try {
      await updateCustomerName(activeCustomer, editNameVal.trim());
      setEditNameModalOpen(false);
      showSuccessToast();
    } catch (error: any) {
      showError(error?.message || 'تعذر تحديث الاسم.');
    }
  };

  const handleDeleteAction = (id: string, name: string) => {
    if (!isOnline) {
      showError(t('offlineNotice'));
      return;
    }
    const reqId = createRequestId('del');
    showConfirm(`هل تريد حذف العميل المسدّد "${name}" من الأرشيف؟`, async () => {
      try {
        await deleteCustomer(id, currentUser!.id, reqId);
        setOptionsModalOpen(false);
        showSuccessToast();
      } catch (error: any) {
        showError(error?.message || 'تعذر حذف العميل.');
      }
    });
  };

  const currentCustData = customers.find((c) => c.id === activeCustomer);

  const [custHistory, setCustHistory] = useState<any[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  useEffect(() => {
    if (activeCustomer && detailsModalOpen) {
      const localHistory = transactions
        .filter((tx) => tx.customerId === activeCustomer && !isHiddenTx(tx.type))
        .sort(
          (a, b) =>
            (parseCairoDateInput(b.date).getTime() || 0) -
            (parseCairoDateInput(a.date).getTime() || 0)
        );
      setCustHistory(localHistory);

      setLoadingHistory(true);
      apiService
        .getCustomerTransactions(activeCustomer)
        .then((res) => {
          if (res && res.status === 'success' && Array.isArray(res.transactions)) {
            setCustHistory(res.transactions.filter((tx: any) => !isHiddenTx(tx.type)));
          }
        })
        .catch(() => {})
        .finally(() => setLoadingHistory(false));
    } else {
      setCustHistory([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCustomer, detailsModalOpen]);

  if (isLoading) {
    return (
      <div className="min-h-[100dvh] w-full flex flex-col items-center justify-center gap-3 bg-[#F4F6F9]">
        <Loader className="animate-spin text-[#1D4ED8] w-9 h-9" />
        <p className="text-sm font-bold text-slate-600">جاري تحميل بيانات العملاء...</p>
      </div>
    );
  }

  return (
    <Layout
      onOpenActivityLog={() => setView('activity_log')}
      onOpenReports={() => setView('reports')}
      onOpenDeadCases={() => setView('dead_cases')}
      onOpenArchive={() => setView('archive')}
      onOpenDashboard={() => setView('dashboard')}
      isMenuOpen={isMenuOpen}
      onMenuOpenChange={setIsMenuOpen}
    >
      {view === 'activity_log' ? (
        <ActivityLog
          onBack={() => setView('dashboard')}
          transactions={myTransactions}
          users={users}
          customers={customers}
        />
      ) : view === 'reports' ? (
        <ReportsPage onBack={() => setView('dashboard')} />
      ) : view === 'dead_cases' ? (
        <DeadCasesPage onBack={() => setView('dashboard')} isOnline={isOnline} />
      ) : (
        <PullToRefresh
          onRefresh={refreshData}
          pullDownThreshold={80}
          maxPullDownDistance={95}
          resistance={2.5}
          refreshingContent={
            <div className="flex justify-center p-3">
              <div className="bg-white rounded-full p-2 border border-[#E5E9F0]">
                <Loader className="w-5 h-5 text-[#1D4ED8] animate-spin" />
              </div>
            </div>
          }
          pullingContent={
            <div className="flex justify-center p-3 opacity-60">
              <div className="bg-white rounded-full p-2 border border-[#E5E9F0]">
                <RefreshCw className="w-5 h-5 text-[#1D4ED8]" />
              </div>
            </div>
          }
        >
          <div className="flex flex-col gap-4 pb-6 animate-[fadeIn_0.2s_ease-out]">
            {/* Summary KPIs */}
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-[#1D4ED8] rounded-2xl p-4 flex flex-col justify-between gap-1 text-white shadow-sm">
                <p className="text-xs font-bold text-blue-100">{t('readyHandover')}</p>
                <p className="text-2xl font-extrabold tabular-nums leading-tight">
                  {formatMoney(readyToHandover)}
                </p>
                <p className="text-[11px] text-blue-100/80 font-medium">محفظتك الحالية</p>
              </div>
              <StatCard
                title={t('monthlyCollection')}
                value={formatMoney(monthlyCollected)}
                type="success"
                subtitle="تحصيل الشهر الجاري"
              />
            </div>

            {/* Active / Archive Switch + Search */}
            <div className="flex flex-col sm:flex-row gap-2.5">
              <div className="flex bg-white p-1 rounded-xl border border-[#E5E9F0] shrink-0">
                <button
                  type="button"
                  onClick={() => setView('dashboard')}
                  className={`flex-1 sm:flex-none px-4 min-h-[40px] rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                    view === 'dashboard'
                      ? 'bg-[#1D4ED8] text-white'
                      : 'text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {t('active')}
                </button>
                <button
                  type="button"
                  onClick={() => setView('archive')}
                  className={`flex-1 sm:flex-none px-4 min-h-[40px] rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                    view === 'archive'
                      ? 'bg-[#1D4ED8] text-white'
                      : 'text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {t('archive')}
                </button>
              </div>

              <div className="relative flex-1">
                <Search className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 w-4 h-4 pointer-events-none" />
                <input
                  className="w-full min-h-[48px] py-2 pr-10 pl-4 rounded-xl bg-white border border-[#E5E9F0] text-slate-900 focus:outline-none focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15 text-sm font-medium placeholder:text-slate-400"
                  placeholder={t('searchCust')}
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                />
              </div>
            </div>

            {/* Customers Grid */}
            {sortedCustomers.length === 0 ? (
              <Card className="text-center py-14 text-slate-400">
                <Search className="w-9 h-9 mx-auto mb-2 opacity-30" />
                <p className="text-sm font-bold">{t('noData')}</p>
              </Card>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {sortedCustomers.map((customer) => {
                  const isPaidThisMonth = isCairoPaidThisMonth(customer.lastPaymentDate);
                  return (
                    <Card
                      key={customer.id}
                      className={`flex flex-col gap-3 ${
                        isPaidThisMonth ? 'bg-emerald-50/40 border-emerald-200/70' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div
                          className="flex-1 min-w-0 cursor-pointer py-0.5"
                          onClick={() => {
                            setActiveCustomer(customer.id);
                            setDetailsModalOpen(true);
                          }}
                        >
                          <h4 className="font-bold text-base leading-snug text-slate-900 truncate">
                            {customer.name}
                          </h4>
                        </div>

                        {view === 'archive' ? (
                          customer.totalDebt <= 0 && (
                            <button
                              type="button"
                              aria-label={`${t('delete')} ${customer.name}`}
                              disabled={!isOnline || isSubmitting}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteAction(customer.id, customer.name);
                              }}
                              className="w-11 h-11 rounded-xl bg-red-50 flex items-center justify-center text-[#DC2626] border border-red-200 shrink-0 disabled:opacity-50 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )
                        ) : (
                          <button
                            type="button"
                            aria-label={t('options')}
                            onClick={(e) => {
                              e.stopPropagation();
                              setActiveCustomer(customer.id);
                              setOptionsModalOpen(true);
                            }}
                            className="w-11 h-11 rounded-xl bg-[#F4F6F9] hover:bg-slate-200/70 flex items-center justify-center text-slate-600 border border-[#E5E9F0] shrink-0 cursor-pointer"
                          >
                            <MoreVertical className="w-4 h-4" />
                          </button>
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-3 pt-2 border-t border-[#E5E9F0]/70">
                        <div
                          className="flex items-center gap-4 min-w-0 cursor-pointer"
                          onClick={() => {
                            setActiveCustomer(customer.id);
                            setDetailsModalOpen(true);
                          }}
                        >
                          <div>
                            <span className="text-[11px] text-slate-500 font-bold block">
                              {t('remDebt')}
                            </span>
                            <span className="font-extrabold text-lg text-[#DC2626] tabular-nums leading-tight">
                              {formatMoney(customer.totalDebt)}
                            </span>
                          </div>
                          {customer.lastPaymentAmount > 0 && (
                            <div className="ps-4 border-s border-[#E5E9F0]">
                              <span className="text-[11px] text-slate-500 font-bold block">
                                {t('lastPayment')}
                              </span>
                              <span className="font-bold text-sm text-slate-700 tabular-nums leading-tight">
                                {formatMoney(customer.lastPaymentAmount)}
                              </span>
                            </div>
                          )}
                        </div>

                        {view === 'archive' ? (
                          <Button
                            variant="danger"
                            className="px-4 shrink-0"
                            disabled={isSubmitting || !isOnline}
                            onClick={() => handleUndo(customer.id)}
                          >
                            <RotateCcw className="w-4 h-4" />
                            <span>تراجع</span>
                          </Button>
                        ) : (
                          <Button
                            variant={isPaidThisMonth ? 'success' : 'primary'}
                            className="px-5 shrink-0"
                            disabled={isSubmitting || !isOnline}
                            onClick={() => openCollectModal(customer.id)}
                          >
                            {isPaidThisMonth && <CheckCircle2 className="w-4 h-4" />}
                            <span>{isPaidThisMonth ? t('doneAction') : t('collectPayment')}</span>
                          </Button>
                        )}
                      </div>
                    </Card>
                  );
                })}
              </div>
            )}
          </div>
        </PullToRefresh>
      )}

      {/* Collect Modal */}
      <Modal
        isOpen={collectModalOpen}
        onClose={() => setCollectModalOpen(false)}
        title={t('collectPayment')}
      >
        <form onSubmit={handleCollect} className="flex flex-col gap-4">
          <div className="bg-[#F4F6F9] p-3.5 rounded-xl border border-[#E5E9F0] text-center">
            <p className="text-xs text-slate-500 font-bold mb-0.5">{t('collectFrom')}</p>
            <p className="font-extrabold text-base text-slate-900">{currentCustData?.name}</p>
            {currentCustData && (
              <p className="text-xs text-[#DC2626] font-bold mt-1 tabular-nums">
                المتبقي: {formatMoney(currentCustData.totalDebt)}
              </p>
            )}
          </div>
          <Input
            label={t('amount')}
            type="number"
            inputMode="numeric"
            step="1"
            min="1"
            value={amountInput}
            onChange={(e) => setAmountInput(e.target.value)}
            placeholder="0"
            autoFocus
            className="tabular-nums font-bold text-center text-lg"
          />
          {currentCustData && (() => {
            const p = parsePositiveInt(amountInput);
            if (!p || p <= currentCustData.totalDebt) return null;
            const extra = p - currentCustData.totalDebt;
            return (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-[#B45309] text-xs font-bold leading-relaxed text-center">
                سيتم سداد المتبقي بالكامل ({formatMoney(currentCustData.totalDebt)}) وتسجيل{' '}
                <span className="tabular-nums font-extrabold">{formatMoney(extra)}</span>{' '}
                كفائض/إكرامية موضح المصدر (ضمن العهدة للتوريد).
              </div>
            );
          })()}
          {currentCustData && (() => {
            const p = parsePositiveInt(amountInput);
            if (!p) return null;
            const recentDup = findRecentDuplicateCollection(transactions, currentCustData.id, p);
            if (!recentDup) return null;
            return (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-[#DC2626] text-xs font-bold leading-relaxed text-center">
                تنبيه تكرار: تم تسجيل تحصيل مطابق ({formatMoney(p)}) لهذا العميل منذ{' '}
                {formatElapsedArabic(recentDup.secondsAgo)}. تأكد أنه ليس نفس الدفعة.
              </div>
            );
          })()}
          <div className="flex gap-2.5 pt-1">
            <Button variant="secondary" fullWidth onClick={() => setCollectModalOpen(false)}>
              {t('cancel')}
            </Button>
            <Button
              type="submit"
              variant="success"
              fullWidth
              loading={isSubmitting}
              disabled={!isOnline}
            >
              {t('confirm')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Details Modal */}
      <Modal
        isOpen={detailsModalOpen && !!activeCustomer}
        onClose={() => {
          setDetailsModalOpen(false);
          setActiveCustomer(null);
        }}
        title={t('custDetails')}
      >
        {currentCustData && (
          <div className="flex flex-col gap-5">
            <div className="bg-[#F4F6F9] p-4 rounded-xl border border-[#E5E9F0]">
              <h2 className="text-lg font-extrabold text-slate-900 leading-tight mb-3">
                {currentCustData.name}
              </h2>
              <div className="flex justify-between items-center py-2 border-b border-[#E5E9F0]">
                <span className="text-slate-600 text-sm font-medium">{t('remDebt')}:</span>
                <span className="font-extrabold text-[#DC2626] text-lg tabular-nums">
                  {formatMoney(currentCustData.totalDebt)}
                </span>
              </div>
              <div className="flex justify-between items-center text-xs mt-2.5">
                <span className="text-slate-500 font-medium">{t('lastPayment')}:</span>
                <span className="font-bold text-[#047857] tabular-nums">
                  {formatMoney(currentCustData.lastPaymentAmount)}
                </span>
              </div>
            </div>

            <div>
              <h4 className="font-bold text-slate-800 mb-2.5 flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5">
                  <History className="w-4 h-4 text-slate-500" /> {t('history')}
                </span>
                {loadingHistory && <Loader className="w-3.5 h-3.5 text-[#1D4ED8] animate-spin" />}
              </h4>
              <div className="flex flex-col gap-2 max-h-[240px] overflow-y-auto no-scrollbar">
                {custHistory.length === 0 && (
                  <p className="text-xs text-slate-400 text-center py-5">{t('noData')}</p>
                )}
                {custHistory.map((tx) => {
                  const meta = getTxDisplayMeta(tx.type);
                  return (
                    <div
                      key={tx.id}
                      className="flex gap-3 items-center p-2.5 rounded-xl bg-[#F4F6F9]/70 border border-[#E5E9F0]"
                    >
                      <div className={`w-2 h-2 rounded-full shrink-0 ${getTxDotClass(meta.tone)}`} />
                      <div className="flex-1 min-w-0">
                        <div className="flex justify-between gap-2">
                          <p className="font-bold text-slate-900 text-xs truncate">{meta.label}</p>
                          <p
                            className={`font-extrabold text-xs tabular-nums whitespace-nowrap ${getTxToneTextClass(
                              meta.tone
                            )}`}
                          >
                            {meta.sign}
                            {formatMoney(tx.amount)}
                          </p>
                        </div>
                        <p className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                          {formatCairoDate(tx.date)}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Options Modal */}
      <Modal
        isOpen={optionsModalOpen}
        onClose={() => setOptionsModalOpen(false)}
        title={t('options')}
      >
        <div className="flex flex-col gap-2.5">
          <div className="text-center pb-2 mb-1 border-b border-[#E5E9F0]">
            <p className="font-bold text-sm text-slate-900">{currentCustData?.name}</p>
          </div>
          <Button
            variant="secondary"
            className="justify-start px-4"
            disabled={!isOnline}
            onClick={() => {
              setOptionsModalOpen(false);
              setEditNameVal(currentCustData?.name || '');
              setEditNameModalOpen(true);
            }}
          >
            <Edit2 className="w-4 h-4 text-[#1D4ED8]" /> {t('editName')}
          </Button>
          <Button
            variant="danger"
            className="justify-start px-4"
            disabled={!isOnline}
            onClick={() => handleUndo()}
          >
            <RotateCcw className="w-4 h-4" /> {t('undo')}
          </Button>
        </div>
      </Modal>

      {/* Edit Name Modal */}
      <Modal
        isOpen={editNameModalOpen}
        onClose={() => setEditNameModalOpen(false)}
        title={t('editName')}
      >
        <form onSubmit={handleUpdateName} className="flex flex-col gap-4">
          <Input
            label={t('fullName')}
            value={editNameVal}
            onChange={(e) => setEditNameVal(e.target.value)}
            autoFocus
          />
          <div className="flex gap-2.5">
            <Button variant="secondary" fullWidth onClick={() => setEditNameModalOpen(false)}>
              {t('cancel')}
            </Button>
            <Button type="submit" fullWidth loading={isSubmitting} disabled={!isOnline}>
              {t('save')}
            </Button>
          </div>
        </form>
      </Modal>
    </Layout>
  );
};