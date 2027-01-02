import { useEffect, useRef, useState, useCallback } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';

const UPDATE_CHECK_INTERVAL_MS = 30 * 60 * 1000; // 30 minutes
const CHECK_THROTTLE_MS = 15 * 1000; // Avoid hammering SW endpoint on rapid focus switches
const AUTO_UPDATE_DELAY_MS = 500; // Brief settle delay so fresh app opens update almost instantly
const AUTO_UPDATE_IDLE_RETRY_MS = 2000; // Re-check while user is busy/in a modal so update runs as soon as idle
const AUTO_UPDATE_FALLBACK_MS = 4500;
const AUTO_UPDATE_GUARD_KEY = 'alsunduq_auto_update_guard';
const AUTO_UPDATE_COOLDOWN_MS = 5 * 60 * 1000; // Avoid reload loop if the same SW fails to activate

/**
 * Returns true only when the user actually has an open dialog/modal
 * or unsaved text inside an input/textarea.
 * Intentionally ignores empty auto-focused inputs (like the Login ID field)
 * so app-open auto-updates are never blocked when the screen is idle.
 */
const hasActiveDialogOrUnsavedInput = (): boolean => {
  if (typeof document === 'undefined') return false;
  if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return true;
  const fields = document.querySelectorAll('input, textarea');
  for (let i = 0; i < fields.length; i++) {
    const el = fields[i] as HTMLInputElement | HTMLTextAreaElement;
    if (el.type === 'hidden' || el.type === 'checkbox' || el.type === 'radio') continue;
    if (el.value && el.value.trim().length > 0) return true;
  }
  return false;
};

const getWaitingScriptKey = (registration: ServiceWorkerRegistration | null): string => {
  return registration?.waiting?.scriptURL || 'default';
};

const canAttemptAutoUpdate = (scriptKey: string): boolean => {
  try {
    const raw = sessionStorage.getItem(AUTO_UPDATE_GUARD_KEY);
    if (!raw) return true;
    const parsed = JSON.parse(raw) as { key?: string; ts?: number };
    if (!parsed || typeof parsed.ts !== 'number' || !Number.isFinite(parsed.ts)) return true;
    // Allow automatic update immediately if a newer SW script URL arrived
    if (parsed.key && parsed.key !== scriptKey) return true;
    return Date.now() - parsed.ts > AUTO_UPDATE_COOLDOWN_MS;
  } catch {
    return false;
  }
};

const markAutoUpdateAttempted = (scriptKey: string) => {
  try {
    sessionStorage.setItem(
      AUTO_UPDATE_GUARD_KEY,
      JSON.stringify({ key: scriptKey, ts: Date.now() })
    );
  } catch {
    // Ignore storage restriction
  }
};

export const useAppUpdate = (isBusy: boolean) => {
  const [dismissed, setDismissed] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [waitingIdle, setWaitingIdle] = useState(false);
  const [manualRequired, setManualRequired] = useState(false);
  const registrationRef = useRef<ServiceWorkerRegistration | null>(null);
  const lastCheckAtRef = useRef<number>(0);
  const autoAttemptedRef = useRef<boolean>(false);
  const dismissedRef = useRef<boolean>(false);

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
      dismissedRef.current = false;
      setDismissed(false);
      setWaitingIdle(false);
      setManualRequired(false);
      setIsUpdating(false);
      return;
    }

    if (dismissedRef.current || autoAttemptedRef.current) return;

    const scriptKey = getWaitingScriptKey(registrationRef.current);
    if (!canAttemptAutoUpdate(scriptKey)) {
      setWaitingIdle(false);
      setManualRequired(true);
      return;
    }

    let cancelled = false;
    let actionTimer: ReturnType<typeof setTimeout> | null = null;
    let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
    let retryTimer: ReturnType<typeof setInterval> | null = null;

    const clearTimers = () => {
      if (actionTimer) {
        clearTimeout(actionTimer);
        actionTimer = null;
      }
      if (fallbackTimer) {
        clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
      if (retryTimer) {
        clearInterval(retryTimer);
        retryTimer = null;
      }
    };

    const runAutoUpdate = async () => {
      if (cancelled || dismissedRef.current || autoAttemptedRef.current) return;
      if (isBusy || hasActiveDialogOrUnsavedInput()) {
        setWaitingIdle(true);
        return;
      }

      clearTimers();
      setWaitingIdle(false);
      autoAttemptedRef.current = true;
      markAutoUpdateAttempted(scriptKey);
      setIsUpdating(true);

      try {
        await updateServiceWorker(true);
      } catch {
        if (!cancelled) {
          setIsUpdating(false);
          setManualRequired(true);
        }
        return;
      }

      // If automatic reload didn't complete (e.g. waiting SW stalled), expose manual button
      fallbackTimer = setTimeout(() => {
        if (!cancelled) {
          setIsUpdating(false);
          setManualRequired(true);
        }
      }, AUTO_UPDATE_FALLBACK_MS);
    };

    // Wait briefly so fresh app opens apply automatically almost instantly,
    // and keep retrying softly whenever the user is busy or has an open form.
    actionTimer = setTimeout(() => {
      if (isBusy || hasActiveDialogOrUnsavedInput()) {
        setWaitingIdle(true);
        retryTimer = setInterval(() => {
          if (!isBusy && !hasActiveDialogOrUnsavedInput()) {
            void runAutoUpdate();
          }
        }, AUTO_UPDATE_IDLE_RETRY_MS);
      } else {
        void runAutoUpdate();
      }
    }, AUTO_UPDATE_DELAY_MS);

    return () => {
      cancelled = true;
      clearTimers();
    };
  }, [needRefresh, isBusy, updateServiceWorker]);

  const applyUpdate = useCallback(async () => {
    // Never interrupt an active financial mutation
    if (isBusy) return;
    setWaitingIdle(false);
    setIsUpdating(true);
    markAutoUpdateAttempted(getWaitingScriptKey(registrationRef.current));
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
    dismissedRef.current = true;
    setDismissed(true);
    setNeedRefresh(false);
    setWaitingIdle(false);
    setManualRequired(false);
    setIsUpdating(false);
  }, [setNeedRefresh]);

  return {
    showUpdateBanner: Boolean(
      needRefresh && !dismissed && (manualRequired || isBusy || waitingIdle || isUpdating)
    ),
    isBusy,
    waitingIdle,
    isUpdating,
    applyUpdate,
    dismissUpdate,
  };
};
