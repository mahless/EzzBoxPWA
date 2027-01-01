import React, { useState, useRef } from 'react';
import { useData } from '../context/DataContext';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useGlobalModal } from '../context/GlobalModalContext';
import { useBackButton } from '../hooks/useBackButton';
import { Button, Modal, Input, StatCard } from '../components/UI';
import { Heart, PlusCircle, ArrowRight, X, AlertCircle } from 'lucide-react';
import { formatCairoDate } from '../utils/dateUtils';
import { formatMoney, parsePositiveInt } from '../utils/moneyUtils';
import { createRequestId } from '../utils/requestId';

interface DeadCasesPageProps {
  onBack: () => void;
  isOnline?: boolean;
}

export const DeadCasesPage = ({ onBack, isOnline = true }: DeadCasesPageProps) => {
  const { systemState, transactions, addDeadIncome, addDeadExpense, isSubmitting } = useData();
  const { currentUser } = useAuth();
  const { t } = useLanguage();
  const { showSuccessToast, showError } = useGlobalModal();

  const [incomeModalOpen, setIncomeModalOpen] = useState(false);
  const [incomeAmount, setIncomeAmount] = useState('');
  const [incomeNote, setIncomeNote] = useState('');

  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [expenseAmount, setExpenseAmount] = useState('');
  const [expenseNote, setExpenseNote] = useState('');

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const reqIdRef = useRef<string>('');

  useBackButton(() => {
    if (document.querySelector('[role="alertdialog"]')) return false;
    if (incomeModalOpen) {
      setIncomeModalOpen(false);
      return true;
    }
    if (expenseModalOpen) {
      setExpenseModalOpen(false);
      return true;
    }
    onBack();
    return true;
  }, [incomeModalOpen, expenseModalOpen, onBack]);

  const handleAddIncome = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline) {
      showError(t('offlineNotice'));
      return;
    }
    const parsedAmount = parsePositiveInt(incomeAmount);
    if (!parsedAmount) {
      setErrorMsg('يرجى إدخال مبلغ صحيح أكبر من صفر.');
      return;
    }
    setErrorMsg(null);
    try {
      await addDeadIncome(parsedAmount, incomeNote, currentUser!.id, reqIdRef.current);
      setIncomeModalOpen(false);
      setIncomeAmount('');
      setIncomeNote('');
      showSuccessToast();
    } catch (err: any) {
      setErrorMsg('فشل إضافة الوارد: ' + (err?.message || String(err)));
    }
  };

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline) {
      showError(t('offlineNotice'));
      return;
    }
    const parsedAmount = parsePositiveInt(expenseAmount);
    if (!parsedAmount) {
      setErrorMsg('يرجى إدخال مبلغ صحيح أكبر من صفر.');
      return;
    }
    const currentBalance = systemState.deadBalance || 0;
    if (parsedAmount > currentBalance) {
      setErrorMsg(`لا يمكن صرف مبلغ أكبر من المتبقي (${formatMoney(currentBalance)}).`);
      return;
    }
    setErrorMsg(null);
    try {
      await addDeadExpense(parsedAmount, expenseNote, currentUser!.id, reqIdRef.current);
      setExpenseModalOpen(false);
      setExpenseAmount('');
      setExpenseNote('');
      showSuccessToast();
    } catch (err: any) {
      setErrorMsg('فشل صرف المبلغ: ' + (err?.message || String(err)));
    }
  };

  const deadHistory = transactions.filter(
    (tx) => tx.type === 'dead_income' || tx.type === 'dead_expense'
  );

  return (
    <div className="flex flex-col gap-4 pb-8 animate-[fadeIn_0.2s_ease-out]">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onBack}
          aria-label={t('back')}
          className="w-12 h-12 rounded-xl bg-white border border-[#E5E9F0] flex items-center justify-center text-slate-700 cursor-pointer"
        >
          <ArrowRight className="w-5 h-5" />
        </button>
        <h2 className="text-xl font-extrabold text-slate-900 flex items-center gap-2">
          <Heart className="w-5 h-5 text-[#DC2626]" />
          <span>حالات الوفاة</span>
        </h2>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="p-3.5 bg-red-50 border border-red-200 text-[#DC2626] rounded-xl text-xs font-bold flex items-start justify-between gap-2"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            aria-label="إغلاق التنبيه"
            className="p-1 text-[#DC2626]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <StatCard
          title="المتبقي"
          value={formatMoney(systemState.deadBalance || 0)}
          type="success"
          subtitle="رصيد صندوق حالات الوفاة"
        />
        <StatCard
          title="المنصرف"
          value={formatMoney(systemState.deadSpent || 0)}
          type="warning"
          subtitle="إجمالي المساعدات المنصرفة"
        />
      </div>

      {currentUser?.role === 'leader' && (
        <div className="grid grid-cols-2 gap-3">
          <Button
            variant="success"
            fullWidth
            disabled={!isOnline}
            onClick={() => {
              reqIdRef.current = createRequestId('di');
              setErrorMsg(null);
              setIncomeModalOpen(true);
            }}
          >
            <PlusCircle className="w-4 h-4" />
            <span>إضافة مبلغ</span>
          </Button>
          <Button
            variant="danger"
            fullWidth
            disabled={!isOnline}
            onClick={() => {
              reqIdRef.current = createRequestId('de');
              setErrorMsg(null);
              setExpenseModalOpen(true);
            }}
          >
            <PlusCircle className="w-4 h-4" />
            <span>إضافة مصروف</span>
          </Button>
        </div>
      )}

      <section className="flex flex-col gap-2.5">
        <h3 className="font-extrabold text-slate-800 text-sm px-0.5">سجل عمليات حالات الوفاة</h3>
        {deadHistory.length === 0 ? (
          <div className="bg-white rounded-2xl border border-[#E5E9F0] text-center py-12 text-slate-400 text-sm font-bold">
            لا توجد عمليات مسجلة حالياً
          </div>
        ) : (
          <div className="bg-white rounded-2xl border border-[#E5E9F0] divide-y divide-[#E5E9F0] overflow-hidden">
            {deadHistory.map((tx) => {
              const isIncome = tx.type === 'dead_income';
              return (
                <div key={tx.id} className="flex items-center gap-3 p-3.5">
                  <div
                    className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                      isIncome ? 'bg-[#047857]' : 'bg-[#DC2626]'
                    }`}
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex justify-between items-center gap-2">
                      <p className="font-bold text-slate-900 text-sm truncate">
                        {tx.description || (isIncome ? 'وارد لحالات الوفاة' : 'منصرف حالات وفاة')}
                      </p>
                      <p
                        className={`font-extrabold text-sm tabular-nums whitespace-nowrap ${
                          isIncome ? 'text-[#047857]' : 'text-[#DC2626]'
                        }`}
                      >
                        {isIncome ? '+' : '-'}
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
        )}
      </section>

      <Modal
        isOpen={incomeModalOpen}
        onClose={() => {
          setIncomeModalOpen(false);
          setIncomeAmount('');
          setIncomeNote('');
        }}
        title="إضافة مبلغ"
      >
        <form onSubmit={handleAddIncome} className="flex flex-col gap-4">
          <Input
            label="المبلغ"
            type="number"
            inputMode="numeric"
            step="1"
            min="1"
            value={incomeAmount}
            onChange={(e) => setIncomeAmount(e.target.value)}
            placeholder="0"
            className="tabular-nums font-bold"
          />
          <Input
            label="ملاحظات (اختياري)"
            value={incomeNote}
            onChange={(e) => setIncomeNote(e.target.value)}
            placeholder="تفاصيل العملية"
          />
          <div className="flex gap-2.5">
            <Button
              variant="secondary"
              fullWidth
              onClick={() => {
                setIncomeModalOpen(false);
                setIncomeAmount('');
                setIncomeNote('');
              }}
            >
              {t('cancel')}
            </Button>
            <Button type="submit" variant="success" fullWidth loading={isSubmitting} disabled={!isOnline}>
              {t('save')}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={expenseModalOpen}
        onClose={() => {
          setExpenseModalOpen(false);
          setExpenseAmount('');
          setExpenseNote('');
        }}
        title="إضافة مصروف"
      >
        <form onSubmit={handleAddExpense} className="flex flex-col gap-4">
          <Input
            label="مبلغ الصرف"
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
            label="ملاحظات (اختياري)"
            value={expenseNote}
            onChange={(e) => setExpenseNote(e.target.value)}
            placeholder="تفاصيل الصرف"
          />
          <div className="flex gap-2.5">
            <Button
              variant="secondary"
              fullWidth
              onClick={() => {
                setExpenseModalOpen(false);
                setExpenseAmount('');
                setExpenseNote('');
              }}
            >
              {t('cancel')}
            </Button>
            <Button
              type="submit"
              fullWidth
              loading={isSubmitting}
              disabled={!isOnline}
              className="!bg-[#DC2626] hover:!bg-red-700 text-white"
            >
              {t('save')}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
