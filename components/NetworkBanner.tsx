import React from 'react';
import { WifiOff, Wifi } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

interface NetworkBannerProps {
  isOnline: boolean;
  justRestored: boolean;
}

export const NetworkBanner = ({ isOnline, justRestored }: NetworkBannerProps) => {
  const { t } = useLanguage();

  if (isOnline && !justRestored) return null;

  if (!isOnline) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="w-full bg-[#B45309] text-white px-4 py-2 text-xs font-bold flex items-center justify-center gap-2 shrink-0 z-[800]"
      >
        <WifiOff className="w-4 h-4 shrink-0" />
        <span>{t('offlineNotice')}</span>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="w-full bg-[#047857] text-white px-4 py-2 text-xs font-bold flex items-center justify-center gap-2 shrink-0 z-[800] animate-[fadeIn_0.2s_ease-out]"
    >
      <Wifi className="w-4 h-4 shrink-0" />
      <span>{t('onlineRestored')}</span>
    </div>
  );
};
