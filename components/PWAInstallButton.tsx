import React, { useState } from 'react';
import { Download, Share, PlusSquare, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useLanguage } from '../context/LanguageContext';
import { useBackButton } from '../hooks/useBackButton';

interface PWAInstallButtonProps {
  variant?: 'menu' | 'login';
}

export const PWAInstallButton = ({ variant = 'menu' }: PWAInstallButtonProps) => {
  const { canShowInstall, canInstallAndroid, canShowIOSGuide, promptInstall } = usePWAInstall();
  const { t } = useLanguage();
  const [iosModalOpen, setIosModalOpen] = useState(false);

  useBackButton(() => {
    if (document.querySelector('[role="alertdialog"]')) return false;
    if (iosModalOpen) {
      setIosModalOpen(false);
      return true;
    }
    return false;
  }, [iosModalOpen]);

  if (!canShowInstall) return null;

  const handleClick = async () => {
    if (canInstallAndroid) {
      await promptInstall();
    } else if (canShowIOSGuide) {
      setIosModalOpen(true);
    }
  };

  return (
    <>
      {variant === 'menu' ? (
        <button
          type="button"
          onClick={handleClick}
          className="w-full min-h-[48px] flex items-center gap-3 px-3 rounded-xl text-[#1D4ED8] bg-blue-50/70 hover:bg-blue-50 border border-blue-200/70 transition-colors select-none"
        >
          <Download className="w-5 h-5 shrink-0" />
          <span className="font-bold text-sm">{t('installApp')}</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={handleClick}
          className="w-full min-h-[48px] flex items-center justify-center gap-2 px-4 rounded-xl text-[#1D4ED8] bg-white hover:bg-blue-50 border border-[#E5E9F0] text-sm font-bold transition-colors select-none"
        >
          <Download className="w-4 h-4 shrink-0" />
          <span>{t('installApp')}</span>
        </button>
      )}

      {iosModalOpen && (
        <div
          className="fixed inset-0 z-[950] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="تثبيت التطبيق على iPhone"
        >
          <div
            className="absolute inset-0 bg-slate-900/50 backdrop-blur-sm"
            onClick={() => setIosModalOpen(false)}
          />
          <div className="relative z-10 bg-white w-full max-w-sm rounded-2xl border border-[#E5E9F0] shadow-xl p-6 animate-[scaleIn_0.2s_ease-out]">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-slate-900">تثبيت التطبيق على iPhone</h3>
              <button
                type="button"
                onClick={() => setIosModalOpen(false)}
                aria-label="إغلاق"
                className="w-12 h-12 -me-2 rounded-xl bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <ol className="space-y-3 text-sm text-slate-700 leading-relaxed">
              <li className="flex items-start gap-2.5">
                <Share className="w-5 h-5 text-[#1D4ED8] shrink-0 mt-0.5" />
                <span>اضغط على أيقونة <strong>المشاركة</strong> في شريط متصفح Safari.</span>
              </li>
              <li className="flex items-start gap-2.5">
                <PlusSquare className="w-5 h-5 text-[#1D4ED8] shrink-0 mt-0.5" />
                <span>اختر <strong>إضافة إلى الشاشة الرئيسية</strong> (Add to Home Screen).</span>
              </li>
              <li className="flex items-start gap-2.5">
                <Download className="w-5 h-5 text-[#047857] shrink-0 mt-0.5" />
                <span>اضغط <strong>إضافة</strong> ليظهر تطبيق «الصنـدوق» على شاشتك.</span>
              </li>
            </ol>
            <button
              type="button"
              onClick={() => setIosModalOpen(false)}
              className="mt-5 w-full min-h-[48px] rounded-xl bg-[#1D4ED8] text-white font-bold text-sm"
            >
              فهمت
            </button>
          </div>
        </div>
      )}
    </>
  );
};
