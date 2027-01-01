import React, { useState } from 'react';
import {
  Menu,
  X,
  LogOut,
  UserPlus,
  Wallet,
  FileClock,
  List,
  PlusCircle,
  Heart,
  Archive,
  Home,
  BarChart3,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useData } from '../context/DataContext';
import { LoadingOverlay } from './UI';
import { PWAInstallButton } from './PWAInstallButton';
// @ts-ignore
import logoImg from '../assets/logo.jpg';

const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.0.0';

interface LayoutProps {
  children?: React.ReactNode;
  onOpenExpense?: () => void;
  onOpenAddCustomer?: () => void;
  onOpenActivityLog?: () => void;
  onOpenAllCustomers?: () => void;
  onOpenArchive?: () => void;
  onOpenDashboard?: () => void;
  onOpenManageCollectors?: (() => void) | null;
  onResetDay?: () => void;
  onOpenReports?: () => void;
  onOpenAddCash?: () => void;
  onOpenDeadCases?: () => void;
  scrollRef?: React.MutableRefObject<HTMLElement | null>;
  isMenuOpen?: boolean;
  onMenuOpenChange?: (open: boolean) => void;
}

export const Layout = ({
  children,
  onOpenExpense,
  onOpenAddCustomer,
  onOpenActivityLog,
  onOpenAllCustomers,
  onOpenArchive,
  onOpenDashboard,
  onOpenReports,
  onOpenAddCash,
  onOpenDeadCases,
  scrollRef,
  isMenuOpen: isMenuOpenProp,
  onMenuOpenChange,
}: LayoutProps) => {
  const [isMenuOpenInternal, setIsMenuOpenInternal] = useState(false);
  const isMenuOpen = isMenuOpenProp !== undefined ? isMenuOpenProp : isMenuOpenInternal;
  const setIsMenuOpen = (open: boolean) => {
    if (onMenuOpenChange) {
      onMenuOpenChange(open);
    } else {
      setIsMenuOpenInternal(open);
    }
  };

  const { currentUser, logout } = useAuth();
  const { t } = useLanguage();
  const { isSubmitting, systemState } = useData();

  const toggleMenu = () => setIsMenuOpen(!isMenuOpen);

  const handleLogout = async () => {
    setIsMenuOpen(false);
    await logout();
  };

  return (
    <div className="flex flex-col flex-1 min-h-0 w-full bg-[#F4F6F9]">
      <LoadingOverlay isOpen={isSubmitting} />

      {/* Header */}
      <header
        className="shrink-0 bg-white border-b border-[#E5E9F0] sticky top-0 z-30"
        style={{ paddingTop: 'env(safe-area-inset-top)' }}
      >
        <div className="max-w-5xl mx-auto w-full min-h-[64px] px-4 py-2 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={toggleMenu}
              aria-label={t('menu')}
              className="w-12 h-12 -ms-1 rounded-xl border border-[#E5E9F0] bg-[#F4F6F9] hover:bg-slate-200/70 flex items-center justify-center text-[#1D4ED8] transition-colors shrink-0 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2.5 min-w-0">
              <img
                src={logoImg}
                alt={t('appName')}
                className="w-9 h-9 object-cover rounded-lg border border-[#E5E9F0] shrink-0"
              />
              <div className="flex flex-col min-w-0">
                <h1 className="font-extrabold text-lg text-slate-900 leading-tight truncate">
                  {t('appName')}
                </h1>
                <p className="text-[11px] font-medium text-slate-500 leading-tight truncate">
                  {t('appSubtitle')}
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="px-3.5 min-h-[38px] rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center text-[#1D4ED8] font-bold text-xs whitespace-nowrap">
              {currentUser?.name}
            </div>
          </div>
        </div>
      </header>

      {/* Drawer */}
      {isMenuOpen && (
        <div className="fixed inset-0 z-[550] flex" role="dialog" aria-modal="true" aria-label={t('menu')}>
          <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-[2px]" onClick={toggleMenu} />
          <aside className="relative bg-white w-[85%] max-w-[300px] h-full shadow-2xl flex flex-col pt-[calc(env(safe-area-inset-top)+16px)] pb-[env(safe-area-inset-bottom)] animate-[slideLeft_0.22s_ease-out]">
            <div className="px-5 pb-4 border-b border-[#E5E9F0] flex items-start justify-between gap-2 shrink-0">
              <div>
                <h2 className="text-xl font-extrabold text-slate-900">{t('menu')}</h2>
                <p className="text-xs font-medium text-slate-500 mt-0.5">
                  {currentUser?.role === 'leader' ? t('admin') : t('collector')} · {currentUser?.name}
                </p>
              </div>
              <button
                type="button"
                onClick={toggleMenu}
                aria-label="إغلاق القائمة"
                className="w-10 h-10 rounded-xl bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <nav className="flex-1 px-3 py-3 space-y-1 overflow-y-auto no-scrollbar">
              {currentUser?.role !== 'leader' && (
                <MenuItem
                  icon={Home}
                  label={t('allCustomers')}
                  iconColor="text-[#1D4ED8]"
                  onClick={() => {
                    onOpenDashboard?.();
                    setIsMenuOpen(false);
                  }}
                />
              )}

              {currentUser?.role === 'leader' && (
                <>
                  <MenuItem
                    icon={Home}
                    label="الرئيسية"
                    iconColor="text-[#1D4ED8]"
                    onClick={() => {
                      onOpenDashboard?.();
                      setIsMenuOpen(false);
                    }}
                  />
                  <MenuItem
                    icon={List}
                    label={t('allCustomers')}
                    iconColor="text-[#1D4ED8]"
                    onClick={() => {
                      onOpenAllCustomers?.();
                      setIsMenuOpen(false);
                    }}
                  />
                  <MenuItem
                    icon={UserPlus}
                    label={t('addCustomer')}
                    iconColor="text-[#047857]"
                    onClick={() => {
                      onOpenAddCustomer?.();
                      setIsMenuOpen(false);
                    }}
                  />
                  <MenuItem
                    icon={Wallet}
                    label={t('addExpense')}
                    iconColor="text-[#DC2626]"
                    onClick={() => {
                      onOpenExpense?.();
                      setIsMenuOpen(false);
                    }}
                  />
                  <MenuItem
                    icon={PlusCircle}
                    label={t('addCash')}
                    iconColor="text-[#047857]"
                    onClick={() => {
                      onOpenAddCash?.();
                      setIsMenuOpen(false);
                    }}
                  />
                  <div className="my-3 border-t border-[#E5E9F0]" />
                </>
              )}

              <MenuItem
                icon={FileClock}
                label={t('activityLog')}
                iconColor="text-slate-600"
                onClick={() => {
                  onOpenActivityLog?.();
                  setIsMenuOpen(false);
                }}
              />
              {currentUser?.role !== 'leader' && (
                <MenuItem
                  icon={Archive}
                  label={t('archive')}
                  iconColor="text-slate-600"
                  onClick={() => {
                    onOpenArchive?.();
                    setIsMenuOpen(false);
                  }}
                />
              )}
              <MenuItem
                icon={BarChart3}
                label={t('reports')}
                iconColor="text-[#047857]"
                onClick={() => {
                  onOpenReports?.();
                  setIsMenuOpen(false);
                }}
              />
              <MenuItem
                icon={Heart}
                label="حالات الوفاة"
                iconColor="text-[#DC2626]"
                onClick={() => {
                  onOpenDeadCases?.();
                  setIsMenuOpen(false);
                }}
              />

              <div className="pt-2">
                <PWAInstallButton variant="menu" />
              </div>

              <div className="my-3 border-t border-[#E5E9F0]" />
              <MenuItem icon={LogOut} label={t('logout')} onClick={handleLogout} danger />
            </nav>

            <div className="px-5 py-4 border-t border-[#E5E9F0] bg-[#F4F6F9]/70 shrink-0 text-center">
              <p className="text-[11px] font-bold text-slate-500 mb-0.5">مدير الصندوق</p>
              <p className="text-sm font-extrabold text-slate-900">
                {systemState.managerName || 'الحاج / محمد صبحي'}
              </p>
              <p className="text-[11px] font-medium text-slate-400 mt-1.5 tabular-nums" dir="ltr">
                v{APP_VERSION}
              </p>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <main
        ref={scrollRef as React.RefObject<HTMLElement>}
        className="flex-1 w-full overflow-x-hidden"
      >
        <div className="max-w-5xl mx-auto w-full px-4 py-4">{children}</div>
      </main>

      {/* Footer */}
      <footer
        className="shrink-0 bg-white border-t border-[#E5E9F0] py-2"
        style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 0.25rem)' }}
      >
        <p className="text-center text-[11px] text-slate-400 font-medium">
          من تطوير | محمد ابراهيم محليس · الإصدار {APP_VERSION}
        </p>
      </footer>
    </div>
  );
};

const MenuItem = ({
  icon: Icon,
  label,
  onClick,
  danger,
  iconColor,
}: {
  icon: any;
  label: string;
  onClick: () => void;
  danger?: boolean;
  iconColor?: string;
}) => (
  <button
    type="button"
    onClick={onClick}
    className={`w-full min-h-[48px] flex items-center gap-3 px-3 rounded-xl transition-colors cursor-pointer ${
      danger ? 'text-[#DC2626] hover:bg-red-50' : 'text-slate-800 hover:bg-slate-100'
    }`}
  >
    <Icon className={`w-5 h-5 shrink-0 ${danger ? 'text-[#DC2626]' : iconColor || ''}`} />
    <span className="font-bold text-sm truncate text-start">{label}</span>
  </button>
);