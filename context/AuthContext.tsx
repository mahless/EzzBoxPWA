import React, { createContext, useContext, useState, useEffect, useCallback, ReactNode } from 'react';
import { User } from '../types';
import { apiService, setSessionToken, setUnauthorizedHandler } from '../services/apiService';
import { clearComprehensiveReportCache } from '../utils/comprehensiveReportCache';

const USER_STORAGE_KEY = 'debtflow_user';
const TOKEN_STORAGE_KEY = 'debtflow_token';

interface LoginResult {
  ok: boolean;
  error?: string;
}

interface AuthContextType {
  currentUser: User | null;
  sessionToken: string | null;
  login: (id: string, pass: string) => Promise<LoginResult>;
  logout: () => Promise<void>;
  isAuthenticated: boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const loadSavedSession = (): { user: User | null; token: string | null } => {
  try {
    const savedUser = localStorage.getItem(USER_STORAGE_KEY);
    const savedToken = localStorage.getItem(TOKEN_STORAGE_KEY);
    if (!savedUser || !savedToken) {
      localStorage.removeItem(USER_STORAGE_KEY);
      localStorage.removeItem(TOKEN_STORAGE_KEY);
      return { user: null, token: null };
    }
    const user = JSON.parse(savedUser) as User;
    if (!user?.id || !user?.role) {
      localStorage.removeItem(USER_STORAGE_KEY);
      localStorage.removeItem(TOKEN_STORAGE_KEY);
      return { user: null, token: null };
    }
    setSessionToken(savedToken);
    return { user, token: savedToken };
  } catch {
    localStorage.removeItem(USER_STORAGE_KEY);
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    setSessionToken(null);
    return { user: null, token: null };
  }
};

export const AuthProvider = ({ children }: { children?: ReactNode }) => {
  const initial = loadSavedSession();
  const [currentUser, setCurrentUser] = useState<User | null>(initial.user);
  const [sessionToken, setTokenState] = useState<string | null>(initial.token);

  const clearLocalSession = useCallback(() => {
    setSessionToken(null);
    setTokenState(null);
    setCurrentUser(null);
    localStorage.removeItem(USER_STORAGE_KEY);
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    // Clean up any legacy offline replay queue key if present
    localStorage.removeItem('temp_sync_action');
    clearComprehensiveReportCache();
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      clearLocalSession();
    });
    return () => {
      setUnauthorizedHandler(null);
    };
  }, [clearLocalSession]);

  const login = useCallback(async (id: string, pass: string): Promise<LoginResult> => {
    const res = await apiService.login(id, pass);
    if (res?.status === 'success' && res.user && res.sessionToken) {
      const safeUser: User = {
        id: String(res.user.id),
        name: String(res.user.name),
        role: res.user.role,
        walletBalance: res.user.walletBalance,
        monthlyCollected: res.user.monthlyCollected,
      };
      setSessionToken(res.sessionToken);
      setTokenState(res.sessionToken);
      setCurrentUser(safeUser);
      localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(safeUser));
      localStorage.setItem(TOKEN_STORAGE_KEY, res.sessionToken);
      return { ok: true };
    }
    return {
      ok: false,
      error: res?.message || 'بيانات الدخول غير صحيحة',
    };
  }, []);

  const logout = useCallback(async () => {
    const tokenToRevoke = sessionToken;
    clearLocalSession();
    try {
      if (tokenToRevoke) {
        await apiService.logout(tokenToRevoke);
      }
    } catch {
      // Best-effort revocation; local session is already cleared
    }
  }, [sessionToken, clearLocalSession]);

  return (
    <AuthContext.Provider
      value={{
        currentUser,
        sessionToken,
        login,
        logout,
        isAuthenticated: Boolean(currentUser && sessionToken),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider');
  return context;
};