import React from 'react';
import { RefreshCw, X } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.0.0';

interface UpdateBannerProps {
  show: boolean;
  isBusy: boolean;
  waitingIdle?: boolean;
  isUpdating?: boolean;
  onUpdate: () => void;
  onDismiss: () => void;
}

export const UpdateBanner = ({
  show,
  isBusy,
  waitingIdle = false,
  isUpdating = false,
  onUpdate,
  onDismiss,
}: UpdateBannerProps) => {
  const { t } = useLanguage();

  if (!show) return null;

  return (
    <div
      role="alert"
      className="fixed bottom-[calc(env(safe-area-inset-bottom)+1rem)] inset-x-3 max-w-md mx-auto z-[900] bg-slate-900 text-white rounded-2xl p-2.5 ps-3.5 shadow-xl border border-slate-700 flex items-center justify-between gap-2 animate-[fadeIn_0.2s_ease-out]"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <RefreshCw
          className={`w-4 h-4 text-blue-300 shrink-0 ${isBusy || isUpdating ? 'animate-spin' : ''}`}
        />
        <div className="min-w-0">
          <p className="text-xs font-bold leading-snug">
            {isUpdating
              ? 'جاري التحديث التلقائي...'
              : isBusy
              ? 'تحديث جاهز — سيتم بعد انتهاء العملية'
              : waitingIdle
              ? 'تحديث جاهز — سيتم عند إغلاق النافذة أو مسح الإدخال'
              : t('updateAvailable')}
          </p>
          <p className="text-[11px] text-slate-400 tabular-nums" dir="ltr">
            v{APP_VERSION}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={onUpdate}
          disabled={isBusy || isUpdating}
          className="min-h-[48px] px-3.5 rounded-xl bg-[#1D4ED8] hover:bg-blue-600 text-white text-xs font-bold transition-colors disabled:opacity-50 whitespace-nowrap cursor-pointer"
        >
          {t('updateNow')}
        </button>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="إغلاق"
          className="w-12 h-12 rounded-xl flex items-center justify-center text-slate-300 hover:bg-slate-800 transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
