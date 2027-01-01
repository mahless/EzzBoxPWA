import React from 'react';
import { RefreshCw, X } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

interface UpdateBannerProps {
  show: boolean;
  isBusy: boolean;
  onUpdate: () => void;
  onDismiss: () => void;
}

export const UpdateBanner = ({ show, isBusy, onUpdate, onDismiss }: UpdateBannerProps) => {
  const { t } = useLanguage();

  if (!show) return null;

  return (
    <div
      role="alert"
      className="fixed bottom-[calc(env(safe-area-inset-bottom)+1rem)] inset-x-4 max-w-md mx-auto z-[900] bg-slate-900 text-white rounded-2xl p-3 shadow-xl border border-slate-700 flex items-center justify-between gap-3 animate-[fadeIn_0.2s_ease-out]"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <RefreshCw className={`w-4 h-4 text-blue-300 shrink-0 ${isBusy ? 'animate-spin' : ''}`} />
        <p className="text-xs font-bold leading-snug">
          {isBusy ? 'تحديث جاهز — سيتم التفعيل بعد انتهاء العملية' : t('updateAvailable')}
        </p>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onUpdate}
          disabled={isBusy}
          className="min-h-[36px] px-3 rounded-xl bg-[#1D4ED8] hover:bg-blue-600 text-white text-xs font-bold transition-colors disabled:opacity-50"
        >
          {t('updateNow')}
        </button>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="إغلاق"
          className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-300 hover:bg-slate-800 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
