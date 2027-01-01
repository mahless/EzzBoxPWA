import { useEffect } from 'react';

type Handler = () => boolean | void;
const handlersStack: Handler[] = [];
let historyListenerAttached = false;
let backGuardInstalled = false;
let lastRootBackAt = 0;

const ROOT_EXIT_WINDOW_MS = 2200;

export const runTopBackHandler = (): boolean => {
  for (let i = handlersStack.length - 1; i >= 0; i--) {
    const handled = handlersStack[i]();
    if (handled) return true;
  }
  return false;
};

const ensureHistoryGuard = () => {
  if (typeof window === 'undefined' || backGuardInstalled) return;
  backGuardInstalled = true;
  try {
    if (!window.history.state || !window.history.state.__alsunduqGuard) {
      window.history.pushState({ __alsunduqGuard: true }, '', window.location.href);
    }
  } catch {
    // Ignore in restricted environments
  }
};

const attachListeners = () => {
  if (typeof window === 'undefined' || historyListenerAttached) return;
  historyListenerAttached = true;

  // 1. Capacitor Android hardware back button
  window.addEventListener('nativeBackButton', (event: Event) => {
    if (event.defaultPrevented) return;
    if (runTopBackHandler()) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }

    const now = Date.now();
    if (now - lastRootBackAt < ROOT_EXIT_WINDOW_MS) {
      return; // allow native exit
    }
    lastRootBackAt = now;
    event.preventDefault();
    window.dispatchEvent(new CustomEvent('alsunduq:backToast'));
  });

  // 2. PWA / Browser History API back button
  window.addEventListener('popstate', () => {
    if (runTopBackHandler()) {
      try {
        window.history.pushState({ __alsunduqGuard: true }, '', window.location.href);
      } catch {}
      return;
    }

    const now = Date.now();
    if (now - lastRootBackAt < ROOT_EXIT_WINDOW_MS) {
      // Let user exit
      return;
    }
    lastRootBackAt = now;
    window.dispatchEvent(new CustomEvent('alsunduq:backToast'));
    try {
      window.history.pushState({ __alsunduqGuard: true }, '', window.location.href);
    } catch {}
  });
};

attachListeners();

/**
 * Unified back button hook supporting both PWA History API (popstate)
 * and Capacitor Android hardware back button in LIFO order.
 */
export const useBackButton = (handler: Handler, dependencies: any[] = []) => {
  useEffect(() => {
    attachListeners();
    ensureHistoryGuard();
    handlersStack.push(handler);
    return () => {
      const index = handlersStack.indexOf(handler);
      if (index > -1) {
        handlersStack.splice(index, 1);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, dependencies);
};
