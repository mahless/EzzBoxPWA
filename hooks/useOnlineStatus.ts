import { useState, useEffect, useCallback } from 'react';
import { apiService, isApiConfigured } from '../services/apiService';

export interface OnlineStatusState {
  isOnline: boolean;
  isBackendReachable: boolean;
  justRestored: boolean;
  checkBackend: () => Promise<boolean>;
}

export const useOnlineStatus = (): OnlineStatusState => {
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [isBackendReachable, setIsBackendReachable] = useState<boolean>(true);
  const [justRestored, setJustRestored] = useState<boolean>(false);

  const checkBackend = useCallback(async (): Promise<boolean> => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setIsBackendReachable(false);
      return false;
    }
    if (!isApiConfigured()) {
      setIsBackendReachable(false);
      return false;
    }
    const res = await apiService.ping();
    const ok = res?.status === 'success';
    setIsBackendReachable(ok);
    return ok;
  }, []);

  useEffect(() => {
    let restoreTimer: ReturnType<typeof setTimeout> | null = null;

    const handleOffline = () => {
      setIsOnline(false);
      setIsBackendReachable(false);
      setJustRestored(false);
      if (restoreTimer) clearTimeout(restoreTimer);
    };

    const handleOnline = async () => {
      setIsOnline(true);
      setJustRestored(true);
      if (restoreTimer) clearTimeout(restoreTimer);
      restoreTimer = setTimeout(() => setJustRestored(false), 3500);
      await checkBackend();
    };

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);

    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
      if (restoreTimer) clearTimeout(restoreTimer);
    };
  }, [checkBackend]);

  return { isOnline, isBackendReachable, justRestored, checkBackend };
};
