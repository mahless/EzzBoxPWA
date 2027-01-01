import React from 'react';
import { Transaction, User, Customer } from '../types';
import { useLanguage } from '../context/LanguageContext';
import {
  History,
  ArrowDownLeft,
  ArrowUpRight,
  UserPlus,
  FileText,
  ShieldCheck,
  ArrowRight,
  Settings,
  Wallet,
  Heart,
} from 'lucide-react';
import { formatCairoDate } from '../utils/dateUtils';
import {
  getTxDisplayMeta,
  getTxToneBgClass,
  getTxToneTextClass,
  isHiddenTx,
} from '../utils/txDisplay';
import { formatMoney } from '../utils/moneyUtils';
import { useBackButton } from '../hooks/useBackButton';

interface ActivityLogProps {
  onBack: () => void;
  transactions: Transaction[];
  users: User[];
  customers: Customer[];
}

export const ActivityLog = ({ onBack, transactions, users, customers }: ActivityLogProps) => {
  const { t } = useLanguage();

  useBackButton(() => {
    if (document.querySelector('[role="alertdialog"]')) return false;
    onBack();
    return true;
  }, [onBack]);

  const getIcon = (type: Transaction['type']) => {
    switch (type) {
      case 'collection':
        return <ArrowDownLeft className="w-4 h-4" />;
      case 'handover':
        return <FileText className="w-4 h-4" />;
      case 'expense':
        return <ArrowUpRight className="w-4 h-4" />;
      case 'new_customer':
        return <UserPlus className="w-4 h-4" />;
      case 'topup':
        return <ArrowUpRight className="w-4 h-4" />;
      case 'full_settlement':
        return <ShieldCheck className="w-4 h-4" />;
      case 'add_cash':
      case 'surplus':
        return <Wallet className="w-4 h-4" />;
      case 'adjustment':
        return <Settings className="w-4 h-4" />;
      case 'dead_income':
      case 'dead_expense':
        return <Heart className="w-4 h-4" />;
      default:
        return <History className="w-4 h-4" />;
    }
  };

  const getUserName = (id: string) => users.find((u) => u.id === id)?.name || id;
  const getCustName = (id?: string) => customers.find((c) => c.id === id)?.name || '';

  const formatDescription = (tx: Transaction): string | null => {
    if (!tx.description) return null;
    if (tx.type === 'handover') {
      const parts = tx.description.split('|COL:');
      if (parts.length > 1) {
        const collectorId = parts[1].trim();
        const userName = users.find((u) => u.id === collectorId)?.name || collectorId;
        return userName === collectorId ? collectorId : `${userName} (${collectorId})`;
      }
      return tx.description.split('|')[0].replace('Handover from ', '').trim();
    }
    if (
      tx.type === 'expense' ||
      tx.type === 'add_cash' ||
      tx.type === 'surplus' ||
      tx.type === 'adjustment' ||
      tx.type === 'dead_income' ||
      tx.type === 'dead_expense'
    ) {
      return tx.description.split('|')[0].trim();
    }
    return null;
  };

  const visibleTransactions = transactions.filter((tx) => !isHiddenTx(tx.type));

  return (
    <div className="fixed inset-0 z-[500] bg-[#F4F6F9] flex flex-col">
      <header
        className="shrink-0 bg-white border-b border-[#E5E9F0]"
        style={{ paddingTop: 'env(safe-area-inset-top)' }}
      >
        <div className="max-w-5xl mx-auto w-full min-h-[64px] px-4 flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            aria-label={t('back')}
            className="w-12 h-12 -ms-1 rounded-xl border border-[#E5E9F0] bg-[#F4F6F9] hover:bg-slate-200/70 flex items-center justify-center text-slate-700 cursor-pointer"
          >
            <ArrowRight className="w-5 h-5" />
          </button>
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">{t('activityLog')}</h2>
            <p className="text-xs text-slate-500 font-medium tabular-nums">
              {visibleTransactions.length} عملية
            </p>
          </div>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto scroll-container">
        <div className="max-w-5xl mx-auto w-full px-4 py-4 pb-[calc(80px+env(safe-area-inset-bottom))]">
          {visibleTransactions.length === 0 ? (
            <div className="bg-white rounded-2xl border border-[#E5E9F0] text-center py-16 text-slate-400">
              <History className="w-10 h-10 mx-auto mb-2 opacity-30" />
              <p className="text-sm font-bold">{t('noData')}</p>
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-[#E5E9F0] divide-y divide-[#E5E9F0] overflow-hidden">
              {visibleTransactions.map((tx) => {
                const meta = getTxDisplayMeta(tx.type);
                const desc = formatDescription(tx);
                const custName = tx.customerId ? getCustName(tx.customerId) : '';
                return (
                  <div key={tx.id} className="flex items-start gap-3 p-4">
                    <div
                      className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${getTxToneBgClass(
                        meta.tone
                      )}`}
                    >
                      {getIcon(tx.type)}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex justify-between items-start gap-2">
                        <p className="font-bold text-slate-900 text-sm truncate">{meta.label}</p>
                        <span
                          className={`font-extrabold text-sm tabular-nums whitespace-nowrap ${getTxToneTextClass(
                            meta.tone
                          )}`}
                        >
                          {formatMoney(tx.amount)}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500 mt-1">
                        <span>
                          {t('by')}: <span className="font-semibold text-slate-700">{getUserName(tx.userId)}</span>
                        </span>
                        {custName && (
                          <span>
                            {t('client')}: <span className="font-semibold text-slate-700">{custName}</span>
                          </span>
                        )}
                      </div>

                      {desc && <p className="text-xs text-slate-500 mt-1 break-words">{desc}</p>}

                      <p className="text-[11px] text-slate-400 font-medium mt-1.5 tabular-nums">
                        {formatCairoDate(tx.date)}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};