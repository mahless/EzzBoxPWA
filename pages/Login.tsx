import React, { useState } from 'react';
import { Eye, EyeOff, AlertCircle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { Button, Input } from '../components/UI';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { useLanguage } from '../context/LanguageContext';
import { extractCollectorId } from '../utils/idUtils';
import { normalizeArabicDigits } from '../utils/moneyUtils';
// @ts-ignore
import logoImg from '../assets/logo.jpg';

const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.0.0';

interface LoginProps {
  isOnline?: boolean;
}

export const Login = ({ isOnline = true }: LoginProps) => {
  const [id, setId] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const { login } = useAuth();
  const { t } = useLanguage();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!isOnline) {
      setError('لا يوجد اتصال بالإنترنت حاليًا.');
      return;
    }

    const normalizedId = normalizeArabicDigits(id).trim();
    const extractedId = extractCollectorId(normalizedId);

    if (!extractedId) {
      setError('يرجى إدخال رقم مستخدم صحيح.');
      return;
    }

    const normalizedPass = normalizeArabicDigits(password).trim();
    if (!normalizedPass) {
      setError('يرجى إدخال كلمة المرور.');
      return;
    }

    setIsLoading(true);
    try {
      const result = await login(extractedId, normalizedPass);
      if (!result.ok) {
        setError(result.error || t('invalidCreds'));
      }
    } catch {
      setError('تعذر الاتصال بالخادم. حاول مرة أخرى.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-[100dvh] w-full bg-[#F4F6F9] flex flex-col items-center justify-center p-5">
      <div className="w-full max-w-sm bg-white rounded-2xl border border-[#E5E9F0] shadow-[0_2px_8px_rgba(15,23,42,0.05)] p-7 flex flex-col gap-6 animate-[fadeIn_0.2s_ease-out]">
        <div className="text-center flex flex-col items-center">
          <img
            src={logoImg}
            alt={t('appName')}
            className="w-20 h-20 object-cover rounded-2xl border border-[#E5E9F0] shadow-sm mb-4"
          />
          <h1 className="text-2xl font-extrabold text-slate-900">{t('appName')}</h1>
          <p className="text-slate-500 text-sm font-medium mt-1">{t('appSubtitle')}</p>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <Input
            label={t('userId')}
            placeholder="مثال: 101"
            value={id}
            onChange={(e) => setId(e.target.value)}
            autoCapitalize="none"
            autoFocus
            type="text"
            inputMode="numeric"
            className="text-center tabular-nums font-bold tracking-wider"
          />

          <div className="flex flex-col gap-1.5 w-full">
            <label className="text-xs font-bold text-slate-600 ms-0.5">{t('password')}</label>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                placeholder="••••"
                value={password}
                onChange={(e) => setPassword(e.target.value.slice(0, 32))}
                inputMode="numeric"
                autoComplete="current-password"
                className="w-full min-h-[48px] py-2.5 px-12 rounded-xl bg-white border border-[#E5E9F0] focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15 outline-none transition-all text-slate-900 text-sm font-bold text-center tracking-widest placeholder:text-slate-400"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                className="absolute left-1.5 top-1/2 -translate-y-1/2 w-10 h-10 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 p-3 rounded-xl bg-red-50 border border-red-200 text-[#DC2626] text-xs font-bold leading-relaxed"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <Button
            type="submit"
            fullWidth
            className="mt-1"
            loading={isLoading}
            disabled={isLoading || !isOnline}
          >
            {t('signIn')}
          </Button>
        </form>

        <PWAInstallButton variant="login" />

        <div className="pt-3 border-t border-[#E5E9F0] text-center space-y-1">
          <p className="text-xs text-slate-500 font-medium">من تطوير | محمد ابراهيم محليس</p>
          <p className="text-[11px] text-slate-400 tabular-nums" dir="ltr">
            v{APP_VERSION}
          </p>
        </div>
      </div>
    </div>
  );
};