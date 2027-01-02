import React, { useState, useEffect, useRef } from 'react';
import PullToRefresh from 'react-simple-pull-to-refresh';
import { useData } from '../context/DataContext';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useGlobalModal } from '../context/GlobalModalContext';
import { useBackButton } from '../hooks/useBackButton';
import { Card, Button, StatCard, Modal, Input, RadioGroup, MultiSelect } from '../components/UI';
import { Layout } from '../components/Layout';
import { ActivityLog } from '../components/ActivityLog';
import { AllCustomers } from './AllCustomers';
import { ReportsPage } from './ReportsPage';
import { DeadCasesPage } from './DeadCasesPage';
import {
  Users,
  Loader,
  History,
  UserPlus,
  Wallet,
  PlusCircle,
  AlertTriangle,
  RefreshCw,
} from 'lucide-react';
import { apiService } from '../services/apiService';
import {
  DEFAULT_INTEREST_RATE,
  DEFAULT_INTEREST_RATE_TEXT,
  DEFAULT_INTEREST_RATES,
  calculateLoanTotal,
  formatMoney,
  parseInterestRateFromPercent,
  parsePositiveInt,
} from '../utils/moneyUtils';
import { createRequestId } from '../utils/requestId';
import { formatCairoDate } from '../utils/dateUtils';

interface LeaderDashboardProps {
  isOnline?: boolean;
}

export const LeaderDashboard = ({ isOnline = true }: LeaderDashboardProps) => {
  const {
    systemState,
    getAllCollectors,
    receiveHandover,
    addExpense,
    addCash,
    addCustomer,
    users,
    transactions,
    customers,
    resetDailyStatus,
    isLoading,
    isSubmitting,
    loadError,
    refreshData,
  } = useData();
  const { currentUser } = useAuth();
  const { t } = useLanguage();
  const { showConfirm, showSuccessToast, showError, modalOptions } = useGlobalModal();
  const collectors = getAllCollectors();

  const [view, setView] = useState<'dashboard' | 'all_customers' | 'activity_log' | 'reports' | 'dead_cases'>('dashboard');

  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [cashModalOpen, setCashModalOpen] = useState(false);
  const [customerModalOpen, setCustomerModalOpen] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);

  const [activeHandoverId, setActiveHandoverId] = useState<string | null>(null);

  // Stable per-form request IDs for idempotency on retries
  const expenseReqIdRef = useRef<string>('');
  const cashReqIdRef = useRef<string>('');
  const custReqIdRef = useRef<string>('');

  // Forms State
  const [expenseAmount, setExpenseAmount] = useState('');
  const [expenseDesc, setExpenseDesc] = useState('');
  const [showExpenseLog, setShowExpenseLog] = useState(false);
  const [yearExpenses, setYearExpenses] = useState<any[]>([]);
  const [loadingExpenses, setLoadingExpenses] = useState(false);

  const [cashAmount, setCashAmount] = useState('');
  const [cashDesc, setCashDesc] = useState('');

  const [custName, setCustName] = useState('');
  const [custAmount, setCustAmount] = useState('');
  const [custInterest, setCustInterest] = useState<number>(DEFAULT_INTEREST_RATE);
  const [manualInterest, setManualInterest] = useState(DEFAULT_INTEREST_RATE_TEXT);
  const [custCollectors, setCustCollectors] = useState<string[]>([]);

  const openExpenseModal = () => {
    expenseReqIdRef.current = createRequestId('exp');
    setExpenseModalOpen(true);
  };

  const openCashModal = () => {
    cashReqIdRef.current = createRequestId('cash');
    setCashModalOpen(true);
  };

  const openCustomerModal = () => {
    custReqIdRef.current = createRequestId('cust');
    setCustomerModalOpen(true);
  };

  useEffect(() => {
    if (expenseModalOpen && showExpenseLog) {
      setLoadingExpenses(true);
      apiService
        .getYearExpenses()
        .then((res) => {
          if (res && res.status === 'success' && Array.isArray(res.expenses)) {
            setYearExpenses(res.expenses);
          }
        })
        .catch(() => {})
        .finally(() => setLoadingExpenses(false));
    } else if (!expenseModalOpen) {
      setShowExpenseLog(false);
      setYearExpenses([]);
    }
  }, [expenseModalOpen, showExpenseLog]);

  useBackButton(() => {
    if (modalOptions) return false;
    if (isMenuOpen) {
      setIsMenuOpen(false);
      return true;
    }
    if (expenseModalOpen) {
      setExpenseModalOpen(false);
      return true;
    }
    if (cashModalOpen) {
      setCashModalOpen(false);
      return true;
    }
    if (customerModalOpen) {
      setCustomerModalOpen(false);
      return true;
    }
    if (view !== 'dashboard') {
      setView('dashboard');
      return true;
    }
    return false;
  }, [isMenuOpen, expenseModalOpen, cashModalOpen, customerModalOpen, view, modalOptions]);

  const handleReceive = (collectorId: string, amount: number) => {
    if (!isOnline) {
      showError(t('offlineNotice'));
      return;
    }
    const reqId = createRequestId('handover');
    showConfirm(t('receiveConfirm', { amount: formatMoney(amount) }), async () => {
      setActiveHandoverId(collectorId);
      try {
        await receiveHandover(collectorId, amount, currentUser!.id, reqId);
        showSuccessToast();
      } catch (err: any) {
        showError(err?.message || 'تعذر استلام التوريد. حاول مرة أخرى.');
      } finally {
        setActiveHandoverId(null);
      }
    });
  };

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline) {
      showError(t('offlineNotice'));
      return;
    }
    const parsedAmount = parsePositiveInt(expenseAmount);
    if (!parsedAmount) {
      showError('يرجى إدخال مبلغ مصروف صحيح أكبر من صفر.');
      return;
    }
    if (!expenseDesc.trim()) {
      showError('يرجى إدخال وصف المصروف.');
      return;
    }
    try {
      await addExpense(parsedAmount, expenseDesc.trim(), currentUser!.id, expenseReqIdRef.current);
      setExpenseModalOpen(false);
      setExpenseAmount('');
      setExpenseDesc('');
      showSuccessToast();
    } catch (error: any) {
      showError(error?.message || 'تعذر تسجيل المصروف.');
    }
  };

  const handleAddCash = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline) {
      showError(t('offlineNotice'));
      return;
    }
    const parsedAmount = parsePositiveInt(cashAmount);
    if (!parsedAmount) {
      showError('يرجى إدخال مبلغ إيداع صحيح أكبر من صفر.');
      return;
    }
    try {
      await addCash(parsedAmount, cashDesc.trim() || 'بدون وصف', currentUser!.id, cashReqIdRef.current);
      setCashModalOpen(false);
      setCashAmount('');
      setCashDesc('');
      showSuccessToast();
    } catch (error: any) {
      showError(error?.message || 'تعذر إضافة الكاش.');
    }
  };

  const handleAddCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline) {
      showError(t('offlineNotice'));
      return;
    }
    const parsedAmount = parsePositiveInt(custAmount);
    if (!custName.trim()) {
      showError('يرجى إدخال اسم العميل.');
      return;
    }
    if (!parsedAmount) {
      showError('يرجى إدخال مبلغ صحيح أكبر من صفر.');
      return;
    }
    if (custCollectors.length === 0) {
      showError(t('selectAtLeastOne'));
      return;
    }
    if (!Number.isFinite(custInterest) || custInterest < 0) {
      showError('يرجى إدخال نسبة فائدة صحيحة.');
      return;
    }
    try {
      await addCustomer(
        custName.trim(),
        parsedAmount,
        custInterest,
        custCollectors,
        currentUser!.id,
        custReqIdRef.current
      );
      setCustomerModalOpen(false);
      setCustName('');
      setCustAmount('');
      setCustInterest(DEFAULT_INTEREST_RATE);
      setManualInterest(DEFAULT_INTEREST_RATE_TEXT);
      setCustCollectors([]);
      showSuccessToast();
    } catch (error: any) {
      showError(error?.message || 'تعذر إضافة العميل.');
    }
  };

  const handleResetDay = () => {
    showConfirm(t('newDayConfirm'), async () => {
      try {
        await resetDailyStatus();
        showSuccessToast();
      } catch (error: any) {
        showError(error?.message || 'تعذر بدء يوم جديد.');
      }
    });
  };

  const activeCollectorsList = users
    .filter((u) => u.role === 'collector')
    .map((u) => ({ value: u.id, label: u.name }));

  const parsedCustAmount = parsePositiveInt(custAmount);
  const previewTotal = parsedCustAmount ? calculateLoanTotal(parsedCustAmount, custInterest) : 0;

  if (isLoading) {
    return (
      <div className="min-h-[100dvh] w-full flex flex-col items-center justify-center gap-3 bg-[#F4F6F9]">
        <Loader className="animate-spin text-[#1D4ED8] w-9 h-9" />
        <p className="text-sm font-bold text-slate-600">جاري تحميل بيانات الصندوق...</p>
      </div>
    );
  }

  return (
    <Layout
      onOpenExpense={openExpenseModal}
      onOpenAddCustomer={openCustomerModal}
      onOpenAddCash={openCashModal}
      onOpenActivityLog={() => setView('activity_log')}
      onOpenAllCustomers={() => setView('all_customers')}
      onOpenReports={() => setView('reports')}
      onOpenDeadCases={() => setView('dead_cases')}
      onOpenDashboard={() => setView('dashboard')}
      onOpenManageCollectors={null}
      onResetDay={handleResetDay}
      isMenuOpen={isMenuOpen}
      onMenuOpenChange={setIsMenuOpen}
    >
      {view === 'all_customers' ? (
        <AllCustomers onBack={() => setView('dashboard')} isOnline={isOnline} />
      ) : view === 'activity_log' ? (
        <ActivityLog
          onBack={() => setView('dashboard')}
          transactions={transactions}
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
              <div className="bg-white rounded-full p-2 shadow-sm border border-[#E5E9F0]">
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
            {loadError && (
              <div className="bg-red-50 border border-red-200 text-[#DC2626] rounded-2xl p-3.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs font-bold">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{loadError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => refreshData()}
                  className="px-3.5 min-h-[48px] rounded-xl bg-white border border-red-200 text-xs font-bold shrink-0 cursor-pointer"
                >
                  إعادة المحاولة
                </button>
              </div>
            )}

            {/* Summary KPI Cards */}
            <div className="grid grid-cols-2 gap-3">
              <StatCard
                title={t('cashBalance')}
                value={formatMoney(systemState.cashBalance)}
                type="success"
              />
              <StatCard
                title={t('marketDebt')}
                value={formatMoney(systemState.marketDebt)}
                type="warning"
              />
            </div>

            {/* Quick Actions Row */}
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={openCustomerModal}
                disabled={!isOnline}
                className="min-h-[54px] px-2 py-2.5 rounded-2xl bg-white border border-[#E5E9F0] hover:border-[#1D4ED8]/40 hover:bg-blue-50/40 flex items-center justify-center gap-1.5 text-[#1D4ED8] font-bold text-xs sm:text-sm transition-colors disabled:opacity-50 cursor-pointer"
              >
                <UserPlus className="w-4 h-4 shrink-0" />
                <span className="whitespace-nowrap">{t('newCustomer')}</span>
              </button>
              <button
                type="button"
                onClick={openExpenseModal}
                disabled={!isOnline}
                className="min-h-[54px] px-2 py-2.5 rounded-2xl bg-white border border-[#E5E9F0] hover:border-[#DC2626]/40 hover:bg-red-50/40 flex items-center justify-center gap-1.5 text-[#DC2626] font-bold text-xs sm:text-sm transition-colors disabled:opacity-50 cursor-pointer"
              >
                <Wallet className="w-4 h-4 shrink-0" />
                <span className="whitespace-nowrap">مصروف</span>
              </button>
              <button
                type="button"
                onClick={openCashModal}
                disabled={!isOnline}
                className="min-h-[54px] px-2 py-2.5 rounded-2xl bg-white border border-[#E5E9F0] hover:border-[#047857]/40 hover:bg-emerald-50/40 flex items-center justify-center gap-1.5 text-[#047857] font-bold text-xs sm:text-sm transition-colors disabled:opacity-50 cursor-pointer"
              >
                <PlusCircle className="w-4 h-4 shrink-0" />
                <span className="whitespace-nowrap">إيداع كاش</span>
              </button>
            </div>

            {/* Collectors Section */}
            <section className="flex flex-col gap-2 -mt-2">
              <div className="flex items-center justify-between px-0.5">
                <h3 className="font-extrabold text-slate-900 flex items-center gap-2 text-base">
                  <Users className="w-5 h-5 text-[#1D4ED8]" />
                  {t('activeCollectors')}
                </h3>
                <button
                  type="button"
                  onClick={() => setView('all_customers')}
                  className="group min-h-[40px] -my-1 inline-flex items-center shrink-0 cursor-pointer"
                >
                  <span className="inline-flex items-center px-3 py-1.5 rounded-lg border border-[#1D4ED8]/45 bg-blue-50/40 group-hover:bg-blue-50 text-xs font-bold text-[#1D4ED8] leading-tight transition-colors whitespace-nowrap">
                    عرض كل العملاء ({customers.length})
                  </span>
                </button>
              </div>

              {collectors.length === 0 ? (
                <Card className="text-center py-12 text-slate-400 text-sm font-bold">
                  {t('noData')}
                </Card>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {collectors.map((collector) => (
                    <Card key={collector.id} className="flex flex-col gap-3">
                      <div className="flex justify-between items-start gap-3">
                        <div className="min-w-0">
                          <h4 className="font-bold text-slate-900 text-base truncate">
                            {collector.name}
                          </h4>
                          <p className="text-xs text-slate-400 mt-0.5 tabular-nums">
                            كود المحصل: {collector.id}
                          </p>
                        </div>
                        <div className="text-left shrink-0">
                          <p className="text-[11px] text-slate-500 font-bold">{t('monthly')}</p>
                          <p className="font-extrabold text-[#047857] text-base tabular-nums">
                            {formatMoney(collector.monthlyCollected)}
                          </p>
                        </div>
                      </div>

                      <div className="bg-[#F4F6F9] rounded-xl p-3 flex items-center justify-between gap-3 border border-[#E5E9F0]">
                        <div className="min-w-0">
                          <p className="text-[11px] text-slate-500 font-bold mb-0.5">
                            {t('readyHandover')}
                          </p>
                          <p className="text-xl font-extrabold text-[#1D4ED8] tabular-nums leading-none">
                            {formatMoney(collector.readyToHandover)}
                          </p>
                        </div>
                        <Button
                          variant="primary"
                          disabled={collector.readyToHandover <= 0 || !isOnline || isSubmitting}
                          loading={activeHandoverId === collector.id}
                          onClick={() => handleReceive(collector.id, collector.readyToHandover)}
                          className="px-5 shrink-0"
                        >
                          {t('receive')}
                        </Button>
                      </div>
                    </Card>
                  ))}
                </div>
              )}
            </section>
          </div>
        </PullToRefresh>
      )}

      {/* Expense Modal */}
      <Modal
        isOpen={expenseModalOpen}
        onClose={() => setExpenseModalOpen(false)}
        title={t('addExpense')}
        titleClassName="text-[#DC2626]"
        headerAction={
          <button
            type="button"
            onClick={() => setShowExpenseLog((prev) => !prev)}
            className={`text-xs font-bold min-h-[38px] px-3 rounded-xl border transition-colors flex items-center gap-1.5 cursor-pointer ${
              showExpenseLog
                ? 'bg-red-50 border-red-200 text-[#DC2626]'
                : 'bg-[#F4F6F9] border-[#E5E9F0] text-slate-700'
            }`}
          >
            <History className="w-4 h-4" />
            {showExpenseLog ? 'إخفاء السجل' : 'السجل'}
          </button>
        }
      >
        <form onSubmit={handleAddExpense} className="flex flex-col gap-4">
          <Input
            label={t('amount')}
            type="number"
            inputMode="numeric"
            step="1"
            min="1"
            value={expenseAmount}
            onChange={(e) => setExpenseAmount(e.target.value)}
            placeholder="0"
            className="tabular-nums font-bold"
          />
          <Input
            label={t('description')}
            value={expenseDesc}
            onChange={(e) => setExpenseDesc(e.target.value)}
            placeholder="سبب المصروف"
          />
          <div className="flex gap-2.5 pt-1">
            <Button variant="secondary" fullWidth onClick={() => setExpenseModalOpen(false)}>
              {t('cancel')}
            </Button>
            <Button type="submit" variant="primary" fullWidth loading={isSubmitting} disabled={!isOnline}>
              {t('save')}
            </Button>
          </div>

          {showExpenseLog && (
            <div className="mt-2 pt-4 border-t border-[#E5E9F0] flex flex-col gap-2.5">
              <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                <span className="flex items-center gap-1.5">
                  <History className="w-4 h-4 text-slate-500" />
                  مصروفات السنة الحالية ({yearExpenses.length})
                </span>
                {loadingExpenses && <Loader className="w-4 h-4 text-[#1D4ED8] animate-spin" />}
              </div>

              <div className="flex flex-col gap-2 max-h-[220px] overflow-y-auto no-scrollbar">
                {loadingExpenses && yearExpenses.length === 0 && (
                  <div className="flex justify-center py-6">
                    <Loader className="w-5 h-5 text-[#1D4ED8] animate-spin" />
                  </div>
                )}
                {!loadingExpenses && yearExpenses.length === 0 && (
                  <p className="text-xs text-slate-400 text-center py-5">لا توجد مصروفات مسجلة هذا العام</p>
                )}
                {yearExpenses.map((exp) => (
                  <div
                    key={exp.id}
                    className="p-3 rounded-xl bg-red-50/50 border border-red-100 flex flex-col gap-1"
                  >
                    <div className="flex justify-between gap-2">
                      <p className="font-bold text-slate-900 text-xs truncate">{exp.description}</p>
                      <p className="font-extrabold text-xs text-[#DC2626] tabular-nums whitespace-nowrap">
                        {formatMoney(exp.amount)}
                      </p>
                    </div>
                    <div className="flex justify-between text-[11px] text-slate-500">
                      <span>بواسطة: {users.find((u) => u.id === exp.userId)?.name || exp.userId}</span>
                      <span className="tabular-nums">{formatCairoDate(exp.date)}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </form>
      </Modal>

      {/* Add Cash Modal */}
      <Modal isOpen={cashModalOpen} onClose={() => setCashModalOpen(false)} title={t('addCash')}>
        <form onSubmit={handleAddCash} className="flex flex-col gap-4">
          <Input
            label={t('amount')}
            type="number"
            inputMode="numeric"
            step="1"
            min="1"
            value={cashAmount}
            onChange={(e) => setCashAmount(e.target.value)}
            placeholder="0"
            className="tabular-nums font-bold"
          />
          <Input
            label={t('description')}
            value={cashDesc}
            onChange={(e) => setCashDesc(e.target.value)}
            placeholder="ملاحظة (اختياري)"
          />
          <div className="flex gap-2.5 pt-1">
            <Button variant="secondary" fullWidth onClick={() => setCashModalOpen(false)}>
              {t('cancel')}
            </Button>
            <Button type="submit" variant="success" fullWidth loading={isSubmitting} disabled={!isOnline}>
              {t('save')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Add Customer Modal */}
      <Modal
        isOpen={customerModalOpen}
        onClose={() => setCustomerModalOpen(false)}
        title={t('newCustomer')}
      >
        <form onSubmit={handleAddCustomer} className="flex flex-col gap-3.5">
          <Input
            label={t('fullName')}
            value={custName}
            onChange={(e) => setCustName(e.target.value)}
            placeholder="اسم العميل الثلاثي"
          />

          <MultiSelect
            label={t('assignCollector')}
            options={activeCollectorsList}
            selectedValues={custCollectors}
            onChange={setCustCollectors}
          />

          <Input
            label={t('origAmount')}
            type="number"
            inputMode="numeric"
            step="1"
            min="1"
            value={custAmount}
            onChange={(e) => setCustAmount(e.target.value)}
            placeholder="0"
            className="tabular-nums font-bold"
          />

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-bold text-slate-600 ms-0.5">{t('interestRate')}</label>
            <div className="flex gap-2 items-center">
              <div className="flex-1">
                <RadioGroup
                  name="interest"
                  value={custInterest}
                  onChange={(val: number) => {
                    setCustInterest(val);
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
                    if (parsed !== null) setCustInterest(parsed);
                  }}
                  placeholder="%"
                  className="text-center tabular-nums font-bold px-2"
                />
              </div>
            </div>
          </div>

          <div className="bg-blue-50 p-3.5 rounded-xl border border-blue-100 flex items-center justify-between">
            <span className="text-xs font-bold text-[#1D4ED8]">{t('totalDebt')} (عدد صحيح):</span>
            <span className="text-lg font-extrabold text-[#1D4ED8] tabular-nums">
              {formatMoney(previewTotal)}
            </span>
          </div>

          <div className="flex gap-2.5 pt-1">
            <Button variant="secondary" fullWidth onClick={() => setCustomerModalOpen(false)}>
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