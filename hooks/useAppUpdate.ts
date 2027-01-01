import { useEffect, useRef, useState, useCallback } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';

const UPDATE_CHECK_INTERVAL_MS = 30 * 60 * 1000; // 30 minutes

export const useAppUpdate = (isBusy: boolean) => {
  const [dismissed, setDismissed] = useState(false);
  const registrationRef = useRef<ServiceWorkerRegistration | null>(null);

  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_swUrl, registration) {
      registrationRef.current = registration || null;
      if (registration) {
        registration.update().catch(() => {});
      }
    },
    onRegisterError(err) {
      if (import.meta.env.DEV) {
        console.warn('SW registration error:', err);
      }
    },
  });

  const checkForUpdate = useCallback(() => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    registrationRef.current?.update().catch(() => {});
  }, []);

  useEffect(() => {
    const interval = setInterval(checkForUpdate, UPDATE_CHECK_INTERVAL_MS);

    const onVisibilityChange = () => {
      if (!document.hidden) checkForUpdate();
    };
    const onOnline = () => {
      checkForUpdate();
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('online', onOnline);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('online', onOnline);
    };
  }, [checkForUpdate]);

  useEffect(() => {
    if (needRefresh) {
      setDismissed(false);
    }
  }, [needRefresh]);

  const applyUpdate = useCallback(() => {
    // Never interrupt an active financial mutation
    if (isBusy) return;
    updateServiceWorker(true);
  }, [isBusy, updateServiceWorker]);

  const dismissUpdate = useCallback(() => {
    setDismissed(true);
    setNeedRefresh(false);
  }, [setNeedRefresh]);

  return {
    showUpdateBanner: Boolean(needRefresh && !dismissed),
    isBusy,
    applyUpdate,
    dismissUpdate,
  };
};
