import React from 'react';
import { useGlobalModal } from '../context/GlobalModalContext';
import { useLanguage } from '../context/LanguageContext';
import { useBackButton } from '../hooks/useBackButton';
import { Button } from './UI';
import { AlertCircle, CheckCircle2, XCircle, HelpCircle } from 'lucide-react';

export const GlobalModal = () => {
  const { modalOptions, hideModal } = useGlobalModal();
  const { t } = useLanguage();

  useBackButton(() => {
    if (modalOptions) {
      hideModal();
      return true;
    }
    return false;
  }, [modalOptions, hideModal]);

  if (!modalOptions) return null;

  const { title, message, type, onConfirm, confirmText, cancelText } = modalOptions;

  const getIcon = () => {
    switch (type) {
      case 'success':
        return <CheckCircle2 className="w-12 h-12 text-[#047857]" />;
      case 'error':
        return <XCircle className="w-12 h-12 text-[#DC2626]" />;
      case 'confirm':
        return <HelpCircle className="w-12 h-12 text-[#1D4ED8]" />;
      default:
        return <AlertCircle className="w-12 h-12 text-[#B45309]" />;
    }
  };

  return (
    <div
      className="fixed inset-0 z-[1100] flex items-center justify-center p-5"
      role="alertdialog"
      aria-modal="true"
    >
      <div
        className="absolute inset-0 bg-slate-900/45 backdrop-blur-[2px] animate-[fadeIn_0.15s_ease-out]"
        onClick={type === 'confirm' ? undefined : hideModal}
      />

      <div className="relative bg-white w-full max-w-sm rounded-2xl border border-[#E5E9F0] shadow-xl p-6 flex flex-col items-center text-center animate-[scaleIn_0.15s_ease-out]">
        <div className="mb-3">{getIcon()}</div>

        {title && <h3 className="text-lg font-extrabold text-slate-900 mb-1.5">{title}</h3>}
        <p className="text-slate-600 text-sm mb-6 leading-relaxed break-words">{message}</p>

        <div className="flex gap-2.5 w-full">
          {type === 'confirm' && (
            <Button
              variant="secondary"
              fullWidth
              onClick={() => {
                hideModal();
                modalOptions.onCancel?.();
              }}
            >
              {cancelText || t('cancel')}
            </Button>
          )}
          <Button
            fullWidth
            onClick={() => {
              if (onConfirm) onConfirm();
              else hideModal();
            }}
            variant={type === 'error' ? 'danger' : 'primary'}
          >
            {confirmText || (type === 'confirm' ? t('confirm') : t('done'))}
          </Button>
        </div>
      </div>
    </div>
  );
};
