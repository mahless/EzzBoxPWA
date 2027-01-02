import React, { useEffect, useState } from 'react';
import { DataProvider, useData } from './context/DataContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { LanguageProvider, useLanguage } from './context/LanguageContext';
import { GlobalModalProvider } from './context/GlobalModalContext';
import { GlobalModal } from './components/GlobalModal';
import { NetworkBanner } from './components/NetworkBanner';
import { UpdateBanner } from './components/UpdateBanner';
import { Login } from './pages/Login';
import { LeaderDashboard } from './pages/LeaderDashboard';
import { CollectorDashboard } from './pages/CollectorDashboard';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { useAppUpdate } from './hooks/useAppUpdate';
import { App as CapacitorApp } from '@capacitor/app';

const AppContent = () => {
  const { currentUser, isAuthenticated } = useAuth();
  const { isSubmitting } = useData();
  const { t } = useLanguage();
  const { isOnline, justRestored } = useOnlineStatus();
  const { showUpdateBanner, isBusy, waitingIdle, isUpdating, applyUpdate, dismissUpdate } = useAppUpdate(isSubmitting);
  const [backToast, setBackToast] = useState(false);

  useEffect(() => {
    let toastTimer: ReturnType<typeof setTimeout> | null = null;
    const onBackToast = () => {
      setBackToast(true);
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = setTimeout(() => setBackToast(false), 2000);
    };
    window.addEventListener('alsunduq:backToast', onBackToast);

    // Capacitor Android hardware back button bridge
    let backListenerHandle: { remove: () => Promise<void> } | null = null;
    CapacitorApp.addListener('backButton', () => {
      const event = new CustomEvent('nativeBackButton', { cancelable: true });
      const allowed = window.dispatchEvent(event);
      if (allowed) {
        CapacitorApp.exitApp().catch(() => {});
      }
    })
      .then((handle) => {
        backListenerHandle = handle;
      })
      .catch(() => {
        // Browser / PWA mode — handled by History API inside useBackButton
      });

    return () => {
      window.removeEventListener('alsunduq:backToast', onBackToast);
      if (toastTimer) clearTimeout(toastTimer);
      try {
        backListenerHandle?.remove();
      } catch {}
    };
  }, []);

  return (
    <div className="flex flex-col min-h-[100dvh] w-full bg-[#F4F6F9]">
      <NetworkBanner isOnline={isOnline} justRestored={justRestored} />
      <div className="flex-1 flex flex-col min-h-0">
        {!isAuthenticated ? (
          <Login isOnline={isOnline} />
        ) : currentUser?.role === 'leader' ? (
          <LeaderDashboard isOnline={isOnline} />
        ) : (
          <CollectorDashboard isOnline={isOnline} />
        )}
      </div>
      <UpdateBanner
        show={showUpdateBanner}
        isBusy={isBusy}
        waitingIdle={waitingIdle}
        isUpdating={isUpdating}
        onUpdate={applyUpdate}
        onDismiss={dismissUpdate}
      />
      {backToast && (
        <div
          role="status"
          className="fixed bottom-[calc(env(safe-area-inset-bottom)+1.25rem)] left-1/2 -translate-x-1/2 z-[960] bg-slate-900/95 text-white text-xs font-bold px-5 py-2.5 rounded-full shadow-lg pointer-events-none animate-[fadeIn_0.15s_ease-out]"
        >
          {t('pressBackAgain')}
        </div>
      )}
    </div>
  );
};

function App() {
  return (
    <LanguageProvider>
      <GlobalModalProvider>
        <AuthProvider>
          <DataProvider>
            <AppContent />
            <GlobalModal />
          </DataProvider>
        </AuthProvider>
      </GlobalModalProvider>
    </LanguageProvider>
  );
}

export default App;