import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useData } from '../context/DataContext';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { Card, Button, Modal, Input, RadioGroup, MultiSelect } from '../components/UI';
import {
  Trash2,
  TrendingUp,
  CheckCircle2,
  Users,
  Search,
  ArrowRight,
  ShieldCheck,
  MoreVertical,
  Edit2,
  RotateCcw,
  History,
  Loader,
} from 'lucide-react';
import { useGlobalModal } from '../context/GlobalModalContext';
import { useBackButton } from '../hooks/useBackButton';
import { formatCairoDate, isCairoPaidThisMonth, parseCairoDateInput } from '../utils/dateUtils';
import {
  DEFAULT_INTEREST_RATE,
  DEFAULT_INTEREST_RATE_TEXT,
  DEFAULT_INTEREST_RATES,
  calculateLoanTotal,
  ceilMoney,
  formatMoney,
  parseInterestRateFromPercent,
  parseNonNegativeInt,
  parsePositiveInt,
} from '../utils/moneyUtils';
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

interface AllCustomersProps {
  onBack: () => void;
  isOnline?: boolean;
}

export const AllCustomers = ({ onBack, isOnline = true }: AllCustomersProps) => {
  const {
    customers,
    collectDebt,
    users,
    deleteCustomer,
    topUpDebt,
    fullSettlement,
    undoLastTransaction,
    updateCustomerName,
    updateCustomerCollectors,
    transactions,
    isSubmitting,
    updateCustomerDebt,
  } = useData();
  const { currentUser } = useAuth();
  const { t } = useLanguage();
  const { showConfirm, showSuccessToast, showError, modalOptions } = useGlobalModal();

  const [searchTerm, setSearchTerm] = useState('');
  const [activeCustomer, setActiveCustomer] = useState<string | null>(null);
  const [collectModalOpen, setCollectModalOpen] = useState(false);
  const [topUpModalOpen, setTopUpModalOpen] = useState(false);
  const [settleModalOpen, setSettleModalOpen] = useState(false);
  const [detailsModalOpen, setDetailsModalOpen] = useState(false);
  const [optionsModalOpen, setOptionsModalOpen] = useState(false);
  const [editNameModalOpen, setEditNameModalOpen] = useState(false);
  const [editCollectorsModalOpen, setEditCollectorsModalOpen] = useState(false);
  const [selectedCollectors, setSelectedCollectors] = useState<string[]>([]);

  const [amountInput, setAmountInput] = useState('');
  const [interestRate, setInterestRate] = useState(DEFAULT_INTEREST_RATE);
  const [manualInterest, setManualInterest] = useState(DEFAULT_INTEREST_RATE_TEXT);
  const [showArchive, setShowArchive] = useState(false);
  const [editNameVal, setEditNameVal] = useState('');
  const [editDebtModalOpen, setEditDebtModalOpen] = useState(false);
  const [debtAmountInput, setDebtAmountInput] = useState('');

  const reqIdRef = useRef<string>('');

  useBackButton(() => {
    if (modalOptions) return false;
    if (collectModalOpen) {
      setCollectModalOpen(false);
      return true;
    }
    if (topUpModalOpen) {
      setTopUpModalOpen(false);
      return true;
    }
    if (settleModalOpen) {
      setSettleModalOpen(false);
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
    if (editCollectorsModalOpen) {
      setEditCollectorsModalOpen(false);
      return true;
    }
    if (editDebtModalOpen) {
      setEditDebtModalOpen(false);
      return true;
    }
    onBack();
    return true;
  }, [
    collectModalOpen,
    topUpModalOpen,
    settleModalOpen,
    detailsModalOpen,
    optionsModalOpen,
    editNameModalOpen,
    editCollectorsModalOpen,
    editDebtModalOpen,
    modalOptions,
    onBack,
  ]);

  const sortedCustomers = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    const filtered = customers.filter((c) => {
      const isDone = c.status === 'done' || c.status === 'settled' || c.totalDebt <= 0;
      return c.name.toLowerCase().includes(query) && (showArchive ? isDone : !isDone);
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
  }, [customers, searchTerm, showArchive]);

  const executeCollect = async (customerId: string, parsedAmount: number) => {
    try {
      await collectDebt(customerId, parsedAmount, currentUser!.id, reqIdRef.current);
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

  const handleTopUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline) {
      showError(t('offlineNotice'));
      return;
    }
    const parsedAmount = parsePositiveInt(amountInput);
    if (!activeCustomer || !parsedAmount) {
      showError('يرجى إدخال مبلغ صحيح أكبر من صفر.');
      return;
    }
    if (!Number.isFinite(interestRate) || interestRate < 0) {
      showError('يرجى إدخال نسبة فائدة صحيحة.');
      return;
    }
    try {
      await topUpDebt(activeCustomer, parsedAmount, interestRate, currentUser!.id, reqIdRef.current);
      setTopUpModalOpen(false);
      setAmountInput('');
      setInterestRate(DEFAULT_INTEREST_RATE);
      setManualInterest(DEFAULT_INTEREST_RATE_TEXT);
      setActiveCustomer(null);
      showSuccessToast();
    } catch (error: any) {
      showError(error?.message || 'تعذر زيادة المديونية.');
    }
  };

  const handleFullSettlementAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline) {
      showError(t('offlineNotice'));
      return;
    }
    const parsedAmount = parseNonNegativeInt(amountInput);
    if (!activeCustomer || parsedAmount === null) {
      showError('يرجى إدخال المبلغ المستلم بشكل صحيح.');
      return;
    }
    try {
      await fullSettlement(activeCustomer, parsedAmount, currentUser!.id, reqIdRef.current);
      setSettleModalOpen(false);
      setAmountInput('');
      setActiveCustomer(null);
      showSuccessToast();
    } catch (error: any) {
      showError(error?.message || 'تعذر تنفيذ التسوية الكلية.');
    }
  };

  const handleUndoAction = (customerId?: string) => {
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
        showSuccessToast();
      } catch (error: any) {
        showError(error?.message || 'تعذر التراجع عن العملية.');
      } finally {
        setOptionsModalOpen(false);
        setActiveCustomer(null);
      }
    });
  };

  const handleUpdateNameAction = async (e: React.FormEvent) => {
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

  const handleUpdateCollectorsAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline) {
      showError(t('offlineNotice'));
      return;
    }
    if (!activeCustomer) return;
    if (selectedCollectors.length === 0) {
      showError(t('selectAtLeastOne'));
      return;
    }
    try {
      await updateCustomerCollectors(activeCustomer, selectedCollectors);
      setEditCollectorsModalOpen(false);
      showSuccessToast();
    } catch (error: any) {
      showError(error?.message || 'تعذر تحديث المحصلين.');
    }
  };

  const handleDeleteAction = (id: string, name: string) => {
    if (!isOnline) {
      showError(t('offlineNotice'));
      return;
    }
    const reqId = createRequestId('del');
    showConfirm(`هل تريد حذف العميل المسدّد "${name}" نهائيًا من القائمة؟`, async () => {
      try {
        await deleteCustomer(id, currentUser!.id, reqId);
        setOptionsModalOpen(false);
        showSuccessToast();
      } catch (error: any) {
        showError(error?.message || 'تعذر حذف العميل.');
      }
    });
  };

  const handleUpdateDebtAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline) {
      showError(t('offlineNotice'));
      return;
    }
    const parsedAmount = parsePositiveInt(debtAmountInput);
    if (!activeCustomer || !parsedAmount) {
      showError('يرجى إدخال مبلغ صحيح أكبر من صفر.');
      return;
    }
    const reqId = createRequestId('upd_debt');
    showConfirm(
      'تنبيه: سيتم رد فرق المبلغ إلى الصندوق وتعديل مديونية العميل، هل تريد الاستمرار؟',
      async () => {
        try {
          await updateCustomerDebt(activeCustomer, parsedAmount, currentUser!.id, reqId);
          setEditDebtModalOpen(false);
          setDebtAmountInput('');
          showSuccessToast();
        } catch (error: any) {
          showError(error?.message || 'تعذر تعديل المديونية.');
        }
      }
    );
  };

  const getCollectorNames = (ids: string[]) =>
    ids
      .map((id) => users.find((u) => u.id === id)?.name || id)
      .filter(Boolean)
      .join('، ');

  const currentCustData = customers.find((c) => c.id === activeCustomer);
  const activeCollectorsList = users
    .filter((u) => u.role === 'collector')
    .map((u) => ({ value: u.id, label: u.name }));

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

  const parsedTopUpAmount = parsePositiveInt(amountInput);
  const topUpPreviewTotal =
    (currentCustData?.totalDebt || 0) +
    (parsedTopUpAmount ? calculateLoanTotal(parsedTopUpAmount, interestRate) : 0);

  const parsedSettleAmount = parseNonNegativeInt(amountInput) ?? 0;
  const waivedPreview = ceilMoney(Math.max(0, (currentCustData?.totalDebt || 0) - parsedSettleAmount));

  return (
    <div className="fixed inset-0 z-[500] bg-[#F4F6F9] flex flex-col">
      {/* Header */}
      <header
        className="shrink-0 bg-white border-b border-[#E5E9F0] z-10"
        style={{ paddingTop: 'env(safe-area-inset-top)' }}
      >
        <div className="max-w-5xl mx-auto w-full px-4 py-3 flex flex-col gap-3">
          <div className="flex justify-between items-center gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={onBack}
                aria-label={t('back')}
                className="w-12 h-12 -ms-1 rounded-xl border border-[#E5E9F0] bg-[#F4F6F9] hover:bg-slate-200/70 flex items-center justify-center text-slate-700 cursor-pointer"
              >
                <ArrowRight className="w-5 h-5" />
              </button>
              <div>
                <h2 className="text-lg font-extrabold text-slate-900">{t('allCustomers')}</h2>
                <p className="text-xs text-slate-500 font-medium tabular-nums">
                  {sortedCustomers.length} عميل
                </p>
              </div>
            </div>

            <div className="flex bg-[#F4F6F9] p-1 rounded-xl border border-[#E5E9F0] shrink-0">
              <button
                type="button"
                onClick={() => setShowArchive(false)}
                className={`px-3.5 min-h-[48px] rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                  !showArchive ? 'bg-[#1D4ED8] text-white' : 'text-slate-600'
                }`}
              >
                {t('active')}
              </button>
              <button
                type="button"
                onClick={() => setShowArchive(true)}
                className={`px-3.5 min-h-[48px] rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                  showArchive ? 'bg-[#1D4ED8] text-white' : 'text-slate-600'
                }`}
              >
                {t('archive')}
              </button>
            </div>
          </div>

          <div className="relative">
            <Search className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 w-4 h-4 pointer-events-none" />
            <input
              className="w-full min-h-[48px] py-2 pr-10 pl-4 rounded-xl bg-[#F4F6F9] border border-[#1D4ED8]/45 text-slate-900 focus:outline-none focus:bg-white focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15 text-sm font-medium placeholder:text-slate-400"
              placeholder={t('searchCust')}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
        </div>
      </header>

      {/* Content */}
      <main className="flex-1 overflow-y-auto scroll-container">
        <div className="max-w-5xl mx-auto w-full px-4 py-4 pb-[calc(80px+env(safe-area-inset-bottom))]">
          {sortedCustomers.length === 0 ? (
            <Card className="text-center py-16 text-slate-400">
              <Search className="w-10 h-10 mx-auto mb-2 opacity-30" />
              <p className="text-sm font-bold">{t('noData')}</p>
            </Card>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {sortedCustomers.map((customer) => {
                const isPaidThisMonth = isCairoPaidThisMonth(customer.lastPaymentDate);
                const isDone =
                  customer.status === 'done' || customer.status === 'settled' || customer.totalDebt <= 0;
                const isCompletedStyle = isDone || isPaidThisMonth;

                return (
                  <Card
                    key={customer.id}
                    className={`flex flex-col gap-3 ${
                      isCompletedStyle ? 'bg-emerald-50/40 border-emerald-200/70' : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div
                        className="flex-1 min-w-0 cursor-pointer"
                        onClick={() => {
                          setActiveCustomer(customer.id);
                          setDetailsModalOpen(true);
                        }}
                      >
                        <h4
                          className={`font-bold text-base leading-snug truncate ${
                            isDone ? 'text-slate-600' : 'text-slate-900'
                          }`}
                        >
                          {customer.name}
                        </h4>
                        <div className="flex items-center gap-1.5 text-xs text-slate-500 mt-1">
                          <Users className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                          <span className="truncate">{getCollectorNames(customer.collectorIds) || 'بدون محصل'}</span>
                        </div>
                      </div>

                      {showArchive && isDone ? (
                        customer.totalDebt <= 0 && (
                          <button
                            type="button"
                            aria-label={`${t('delete')} ${customer.name}`}
                            disabled={!isOnline || isSubmitting}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteAction(customer.id, customer.name);
                            }}
                            className="w-12 h-12 rounded-xl bg-red-50 flex items-center justify-center text-[#DC2626] border border-red-200 shrink-0 disabled:opacity-50 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )
                      ) : (
                        !showArchive && (
                          <button
                            type="button"
                            aria-label={t('options')}
                            onClick={(e) => {
                              e.stopPropagation();
                              setActiveCustomer(customer.id);
                              setOptionsModalOpen(true);
                            }}
                            className="w-12 h-12 rounded-xl bg-[#F4F6F9] hover:bg-slate-200/70 flex items-center justify-center text-slate-600 border border-[#E5E9F0] shrink-0 cursor-pointer"
                          >
                            <MoreVertical className="w-4 h-4" />
                          </button>
                        )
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
                            {t('totalDebt')}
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

                      {showArchive && isDone ? (
                        <Button
                          variant="danger"
                          className="px-4 shrink-0"
                          disabled={isSubmitting || !isOnline}
                          onClick={() => handleUndoAction(customer.id)}
                        >
                          <RotateCcw className="w-4 h-4" />
                          <span>تراجع</span>
                        </Button>
                      ) : (
                        <Button
                          variant={isCompletedStyle ? 'success' : 'primary'}
                          className="px-5 shrink-0"
                          disabled={isDone || isSubmitting || !isOnline}
                          onClick={() => {
                            reqIdRef.current = createRequestId('col');
                            setActiveCustomer(customer.id);
                            setAmountInput('');
                            setCollectModalOpen(true);
                          }}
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
      </main>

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
                سيتم سداد المتبقي بالكامل ({formatMoney(currentCustData.totalDebt)}) وإدراج{' '}
                <span className="tabular-nums font-extrabold">{formatMoney(extra)}</span>{' '}
                كفائض/إكرامية للخزينة موضح المصدر.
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

      {/* Options Modal */}
      <Modal
        isOpen={optionsModalOpen}
        onClose={() => setOptionsModalOpen(false)}
        title={t('options')}
      >
        <div className="flex flex-col gap-2">
          <div className="text-center mb-2 pb-2 border-b border-[#E5E9F0]">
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
          {currentUser?.role === 'leader' && (
            <Button
              variant="secondary"
              className="justify-start px-4"
              disabled={!isOnline}
              onClick={() => {
                setOptionsModalOpen(false);
                setSelectedCollectors(currentCustData?.collectorIds || []);
                setEditCollectorsModalOpen(true);
              }}
            >
              <Users className="w-4 h-4 text-[#047857]" /> {t('changeCollector')}
            </Button>
          )}
          <Button
            variant="secondary"
            className="justify-start px-4"
            disabled={!isOnline}
            onClick={() => {
              reqIdRef.current = createRequestId('topup');
              setOptionsModalOpen(false);
              setAmountInput('');
              setInterestRate(DEFAULT_INTEREST_RATE);
              setManualInterest(DEFAULT_INTEREST_RATE_TEXT);
              setTopUpModalOpen(true);
            }}
          >
            <TrendingUp className="w-4 h-4 text-[#1D4ED8]" /> {t('topUp')}
          </Button>
          <Button
            variant="secondary"
            className="justify-start px-4"
            disabled={!isOnline}
            onClick={() => {
              reqIdRef.current = createRequestId('settle');
              setOptionsModalOpen(false);
              setAmountInput('');
              setSettleModalOpen(true);
            }}
          >
            <ShieldCheck className="w-4 h-4 text-[#B45309]" /> {t('fullSettlement')}
          </Button>
          {currentUser?.role === 'leader' &&
            currentCustData &&
            (!currentCustData.lastPaymentDate || currentCustData.lastPaymentDate === '') && (
              <Button
                variant="secondary"
                className="justify-start px-4"
                disabled={!isOnline}
                onClick={() => {
                  setOptionsModalOpen(false);
                  setDebtAmountInput(String(currentCustData.originalAmount));
                  setEditDebtModalOpen(true);
                }}
              >
                <Edit2 className="w-4 h-4 text-[#DC2626]" /> تعديل مديونية العميل
              </Button>
            )}
          <Button
            variant="danger"
            className="justify-start px-4 mt-1"
            disabled={!isOnline}
            onClick={() => handleUndoAction()}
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
        <form onSubmit={handleUpdateNameAction} className="flex flex-col gap-4">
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

      {/* Top Up Modal */}
      <Modal isOpen={topUpModalOpen} onClose={() => setTopUpModalOpen(false)} title={t('topUp')}>
        <form onSubmit={handleTopUp} className="flex flex-col gap-3.5">
          <div className="bg-blue-50 p-3 rounded-xl border border-blue-100">
            <p className="text-[11px] text-[#1D4ED8] font-bold mb-0.5">{t('addToBalance')}</p>
            <p className="font-extrabold text-base text-slate-900 truncate">{currentCustData?.name}</p>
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
            className="tabular-nums font-bold"
          />

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-bold text-slate-600 ms-0.5">{t('interestRate')}</label>
            <div className="flex gap-2 items-center">
              <div className="flex-1">
                <RadioGroup
                  name="topUpInterest"
                  value={interestRate}
                  onChange={(val: number) => {
                    setInterestRate(val);
                    setManualInterest(String(val * 100));
                  }}
                  options={[...DEFAULT_INTEREST_RATES]}
                />
              </div>
              <div className="w-24">
                <Input
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min="0"
                  value={manualInterest}
                  onChange={(e) => {
                    const val = e.target.value;
                    setManualInterest(val);
                    const parsed = parseInterestRateFromPercent(val);
                    if (parsed !== null) setInterestRate(parsed);
                  }}
                  placeholder="%"
                  className="text-center tabular-nums font-bold px-2"
                />
              </div>
            </div>
          </div>

          <div className="bg-slate-900 p-4 rounded-xl text-white flex items-center justify-between">
            <span className="text-xs text-slate-300 font-bold">{t('newTotal')}</span>
            <span className="text-xl font-extrabold tabular-nums">{formatMoney(topUpPreviewTotal)}</span>
          </div>
          <div className="flex gap-2.5 pt-1">
            <Button variant="secondary" fullWidth onClick={() => setTopUpModalOpen(false)}>
              {t('cancel')}
            </Button>
            <Button type="submit" fullWidth loading={isSubmitting} disabled={!isOnline}>
              {t('save')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Full Settlement Modal */}
      <Modal
        isOpen={settleModalOpen}
        onClose={() => setSettleModalOpen(false)}
        title={t('fullSettlement')}
      >
        <form onSubmit={handleFullSettlementAction} className="flex flex-col gap-4">
          <div className="bg-red-50 p-3.5 rounded-xl border border-red-200 flex items-center justify-between">
            <span className="text-xs text-[#DC2626] font-bold">{t('totalDebt')}</span>
            <span className="text-xl font-extrabold text-[#DC2626] tabular-nums">
              {formatMoney(currentCustData?.totalDebt || 0)}
            </span>
          </div>
          <Input
            label={t('receivedAmt')}
            type="number"
            inputMode="numeric"
            step="1"
            min="0"
            value={amountInput}
            onChange={(e) => setAmountInput(e.target.value)}
            placeholder="0"
            autoFocus
            className="tabular-nums font-bold"
          />
          <div className="bg-amber-50 p-3.5 rounded-xl border border-amber-200 flex items-center justify-between">
            <span className="text-xs text-[#B45309] font-bold">{t('waivedAmt')}</span>
            <span className="text-lg font-extrabold text-[#B45309] tabular-nums">
              {formatMoney(waivedPreview)}
            </span>
          </div>
          <div className="flex gap-2.5 pt-1">
            <Button variant="secondary" fullWidth onClick={() => setSettleModalOpen(false)}>
              {t('cancel')}
            </Button>
            <Button
              type="submit"
              fullWidth
              loading={isSubmitting}
              disabled={!isOnline}
              className="!bg-[#B45309] hover:!bg-amber-800 text-white"
            >
              {t('confirm')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Edit Collectors Modal */}
      <Modal
        isOpen={editCollectorsModalOpen}
        onClose={() => setEditCollectorsModalOpen(false)}
        title={t('changeCollector')}
      >
        <form onSubmit={handleUpdateCollectorsAction} className="flex flex-col gap-4">
          <MultiSelect
            label={t('assignCollector')}
            options={activeCollectorsList}
            selectedValues={selectedCollectors}
            onChange={setSelectedCollectors}
          />
          <div className="flex gap-2.5 pt-1">
            <Button variant="secondary" fullWidth onClick={() => setEditCollectorsModalOpen(false)}>
              {t('cancel')}
            </Button>
            <Button type="submit" fullWidth loading={isSubmitting} disabled={!isOnline}>
              {t('save')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Customer Details Modal */}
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
              <div className="flex justify-between items-center text-sm py-2 border-b border-[#E5E9F0]">
                <span className="text-slate-600 font-medium">{t('remDebt')}:</span>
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
              <div className="flex flex-col gap-2 max-h-[250px] overflow-y-auto no-scrollbar">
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

      {/* Edit Debt Modal */}
      <Modal
        isOpen={editDebtModalOpen}
        onClose={() => setEditDebtModalOpen(false)}
        title="تعديل مديونية العميل"
        titleClassName="text-[#DC2626]"
      >
        <form onSubmit={handleUpdateDebtAction} className="flex flex-col gap-4">
          <div className="bg-red-50 p-3.5 rounded-xl border border-red-200 flex flex-col gap-1">
            <p className="text-xs text-[#DC2626] font-bold">تنبيه حرج</p>
            <p className="text-xs text-red-700 leading-relaxed">
              سيتم موازنة الفرق مالياً مع رصيد الصندوق فوراً. استخدم هذه الميزة لتصحيح أخطاء التسجيل فقط.
            </p>
          </div>

          <div className="bg-[#F4F6F9] p-3.5 rounded-xl border border-[#E5E9F0] flex items-center justify-between">
            <span className="text-xs text-slate-500 font-bold">المبلغ الحالي (أصل الدين)</span>
            <span className="text-lg font-extrabold text-slate-900 tabular-nums">
              {formatMoney(currentCustData?.originalAmount || 0)}
            </span>
          </div>

          <Input
            label="المبلغ الجديد (أصل الدين)"
            type="number"
            inputMode="numeric"
            step="1"
            min="1"
            value={debtAmountInput}
            onChange={(e) => setDebtAmountInput(e.target.value)}
            placeholder="0"
            autoFocus
            className="tabular-nums font-bold"
          />

          <div className="flex gap-2.5 pt-1">
            <Button variant="secondary" fullWidth onClick={() => setEditDebtModalOpen(false)}>
              {t('cancel')}
            </Button>
            <Button
              type="submit"
              fullWidth
              loading={isSubmitting}
              disabled={!isOnline}
              className="!bg-[#DC2626] hover:!bg-red-700 text-white"
            >
              {t('confirm')}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};