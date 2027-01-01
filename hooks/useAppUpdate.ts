import { useEffect, useRef, useState, useCallback } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';

const UPDATE_CHECK_INTERVAL_MS = 30 * 60 * 1000; // 30 minutes
const CHECK_THROTTLE_MS = 15 * 1000; // Avoid hammering SW endpoint on rapid focus switches
const AUTO_UPDATE_DELAY_MS = 1200;
const AUTO_UPDATE_FALLBACK_MS = 4500;
const AUTO_UPDATE_GUARD_KEY = 'alsunduq_auto_update_attempted_at';
const AUTO_UPDATE_COOLDOWN_MS = 5 * 60 * 1000; // Avoid reload loop if SW fails to activate

const hasActiveDialogOrInput = (): boolean => {
  if (typeof document === 'undefined') return false;
  if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return true;
  const active = document.activeElement as HTMLInputElement | HTMLTextAreaElement | null;
  if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.tagName === 'SELECT')) {
    return true;
  }
  const fields = document.querySelectorAll('input, textarea');
  for (let i = 0; i < fields.length; i++) {
    const el = fields[i] as HTMLInputElement | HTMLTextAreaElement;
    if (el.type === 'hidden' || el.type === 'checkbox' || el.type === 'radio') continue;
    if (el.value && el.value.trim().length > 0) return true;
  }
  return false;
};

const canAttemptAutoUpdate = (): boolean => {
  try {
    const raw = sessionStorage.getItem(AUTO_UPDATE_GUARD_KEY);
    if (!raw) return true;
    const ts = Number(raw);
    if (!Number.isFinite(ts)) return true;
    return Date.now() - ts > AUTO_UPDATE_COOLDOWN_MS;
  } catch {
    return false;
  }
};

const markAutoUpdateAttempted = () => {
  try {
    sessionStorage.setItem(AUTO_UPDATE_GUARD_KEY, String(Date.now()));
  } catch {
    // Ignore storage restriction
  }
};

export const useAppUpdate = (isBusy: boolean) => {
  const [dismissed, setDismissed] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [manualRequired, setManualRequired] = useState(false);
  const registrationRef = useRef<ServiceWorkerRegistration | null>(null);
  const lastCheckAtRef = useRef<number>(0);
  const autoAttemptedRef = useRef<boolean>(false);

  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_swUrl, registration) {
      registrationRef.current = registration || null;
      if (registration && (typeof navigator === 'undefined' || navigator.onLine)) {
        lastCheckAtRef.current = Date.now();
        registration.update().catch(() => {});
      }
    },
    onRegisterError(err) {
      if (import.meta.env.DEV) {
        console.warn('SW registration error:', err);
      }
    },
  });

  const checkForUpdate = useCallback((force = false) => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    const now = Date.now();
    if (!force && now - lastCheckAtRef.current < CHECK_THROTTLE_MS) return;
    lastCheckAtRef.current = now;
    registrationRef.current?.update().catch(() => {});
  }, []);

  useEffect(() => {
    const interval = setInterval(() => checkForUpdate(true), UPDATE_CHECK_INTERVAL_MS);

    const onVisibilityChange = () => {
      if (!document.hidden) checkForUpdate(false);
    };
    const onPageShow = () => {
      checkForUpdate(false);
    };
    const onFocus = () => {
      checkForUpdate(false);
    };
    const onOnline = () => {
      checkForUpdate(true);
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pageshow', onPageShow);
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onOnline);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pageshow', onPageShow);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('online', onOnline);
    };
  }, [checkForUpdate]);

  useEffect(() => {
    if (!needRefresh) {
      autoAttemptedRef.current = false;
      setManualRequired(false);
      setIsUpdating(false);
      return;
    }

    setDismissed(false);

    // Safe automatic update only when idle with no open modal/form data
    if (isBusy || autoAttemptedRef.current) return;
    if (!canAttemptAutoUpdate()) {
      setManualRequired(true);
      return;
    }
    if (hasActiveDialogOrInput()) {
      setManualRequired(true);
      return;
    }

    let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
    const autoTimer = setTimeout(async () => {
      if (isBusy || hasActiveDialogOrInput()) {
        setManualRequired(true);
        return;
      }
      autoAttemptedRef.current = true;
      markAutoUpdateAttempted();
      setIsUpdating(true);
      try {
        await updateServiceWorker(true);
      } catch {
        setIsUpdating(false);
        setManualRequired(true);
        return;
      }
      // If automatic reload didn't complete (e.g. waiting SW stuck), expose manual button
      fallbackTimer = setTimeout(() => {
        setIsUpdating(false);
        setManualRequired(true);
      }, AUTO_UPDATE_FALLBACK_MS);
    }, AUTO_UPDATE_DELAY_MS);

    return () => {
      clearTimeout(autoTimer);
      if (fallbackTimer) clearTimeout(fallbackTimer);
    };
  }, [needRefresh, isBusy, updateServiceWorker]);

  const applyUpdate = useCallback(async () => {
    // Never interrupt an active financial mutation
    if (isBusy) return;
    setIsUpdating(true);
    try {
      await registrationRef.current?.update().catch(() => {});
      await updateServiceWorker(true);
    } catch {
      // Fallback reload preserves localStorage auth session and server data
      window.location.reload();
      return;
    }
    setTimeout(() => {
      // If SW activation stalled without reloading, trigger safe reload
      window.location.reload();
    }, 3500);
  }, [isBusy, updateServiceWorker]);

  const dismissUpdate = useCallback(() => {
    setDismissed(true);
    setNeedRefresh(false);
    setManualRequired(false);
    setIsUpdating(false);
  }, [setNeedRefresh]);

  return {
    showUpdateBanner: Boolean(needRefresh && !dismissed && (manualRequired || isBusy || isUpdating)),
    isBusy,
    isUpdating,
    applyUpdate,
    dismissUpdate,
  };
};
