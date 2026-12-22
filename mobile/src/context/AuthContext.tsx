import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import * as Crypto from 'expo-crypto';
import * as WebBrowser from 'expo-web-browser';
import { Alert } from 'react-native';
import NetInfo from '@react-native-community/netinfo';

import { useNetwork } from '@/context/NetworkContext';
import { acceptOAuthCallback, getMobileOAuthCode, startOAuthAttempt } from '@/lib/oauth-attempt';
import { ApiError, api, getMobileOAuthToken, MOBILE_OAUTH_CALLBACK } from '@/lib/api';
import {
  getStoredToken,
  getStoredUser,
  getTokenExpiry,
  removeStoredToken,
  removeStoredUser,
  setStoredToken,
  setStoredUser,
} from '@/lib/token-storage';
import type { User } from '@/types';

type AuthContextValue = {
  user: User | null;
  token: string | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  loginWithProvider: (provider: 'google' | 'discord') => Promise<boolean>;
  completeOAuthCallback: (url: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<User | null>;
};

WebBrowser.maybeCompleteAuthSession();

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const { isOnline } = useNetwork();
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const oauthCompletions = useRef(new Map<string, Promise<void>>());
  const restored = useRef(false);

  const logout = useCallback(async () => {
    await Promise.all([removeStoredToken(), removeStoredUser()]);
    setToken(null);
    setUser(null);
  }, []);

  const expireSession = useCallback(async () => {
    await logout();
    Alert.alert('Oturum süresi doldu', 'Güvenliğin için yeniden giriş yapmalısın.');
  }, [logout]);

  const refreshUser = useCallback(async () => {
    const activeToken = token ?? (await getStoredToken());
    if (!activeToken) return null;
    const expiresAt = getTokenExpiry(activeToken);
    if (expiresAt !== null && expiresAt <= Date.now()) {
      await expireSession();
      return null;
    }
    const nextUser = await api.me(activeToken);
    await setStoredUser(nextUser);
    setToken(activeToken);
    setUser(nextUser);
    return nextUser;
  }, [expireSession, token]);

  const finishLogin = useCallback(async (activeToken: string) => {
    const nextUser = await api.me(activeToken);
    await Promise.all([setStoredToken(activeToken), setStoredUser(nextUser)]);
    setToken(activeToken);
    setUser(nextUser);
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const result = await api.login(email.trim().toLowerCase(), password);
    await finishLogin(result.access_token);
  }, [finishLogin]);

  const completeOAuthCallback = useCallback(async (url: string) => {
    const activeToken = getMobileOAuthToken(url);
    if (!activeToken) throw new Error('Sosyal giriş yanıtında oturum bilgisi bulunamadı.');
    const existingCompletion = oauthCompletions.current.get(activeToken);
    if (existingCompletion) return existingCompletion;
    const check = acceptOAuthCallback(getMobileOAuthCode(url));
    if (check === 'repeat') return;
    if (check === 'rejected') throw new Error('Bu giriş bu uygulamadan başlatılmadı. Güvenliğin için Hesabım ekranından tekrar giriş yap.');

    const completion = finishLogin(activeToken).finally(() => {
      oauthCompletions.current.delete(activeToken);
    });
    oauthCompletions.current.set(activeToken, completion);
    await completion;
  }, [finishLogin]);

  const loginWithProvider = useCallback(async (provider: 'google' | 'discord') => {
    const result = await WebBrowser.openAuthSessionAsync(
      api.oauthLoginUrl(provider, startOAuthAttempt(Crypto.getRandomBytes)),
      MOBILE_OAUTH_CALLBACK,
    );
    if (result.type !== 'success') return false;
    await completeOAuthCallback(result.url);
    return true;
  }, [completeOAuthCallback]);

  useEffect(() => {
    if (restored.current) return;
    restored.current = true;
    let active = true;
    void (async () => {
      const activeToken = await getStoredToken();
      const cachedUser = await getStoredUser<User>();
      if (!activeToken) return;
      const expiresAt = getTokenExpiry(activeToken);
      if (expiresAt !== null && expiresAt <= Date.now()) {
        await expireSession();
        return;
      }
      if (!active) return;
      setToken(activeToken);
      setUser(cachedUser);
      const networkState = await NetInfo.fetch();
      const canReachInternet = networkState.isConnected !== false && networkState.isInternetReachable !== false;
      if (!canReachInternet) return;
      try {
        const nextUser = await api.me(activeToken);
        await setStoredUser(nextUser);
        if (active) setUser(nextUser);
      } catch (reason) {
        if (reason instanceof ApiError && reason.status === 401) await expireSession();
        // A network failure keeps the valid token and cached profile intact.
      }
    })().finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [expireSession]);

  useEffect(() => {
    if (!restored.current || !isOnline || !token) return;
    void refreshUser().catch(async (reason) => {
      if (reason instanceof ApiError && reason.status === 401) await expireSession();
    });
  }, [expireSession, isOnline, refreshUser, token]);

  useEffect(() => {
    if (!token) return;
    const expiresAt = getTokenExpiry(token);
    if (expiresAt === null) return;
    const remaining = expiresAt - Date.now();
    if (remaining <= 0) {
      const timer = setTimeout(() => void expireSession(), 0);
      return () => clearTimeout(timer);
    }
    const timer = setTimeout(() => void expireSession(), remaining);
    return () => clearTimeout(timer);
  }, [expireSession, token]);

  // useMemo keeps the context object stable unless auth state really changes.
  const value = useMemo(
    () => ({ user, token, loading, login, loginWithProvider, completeOAuthCallback, logout, refreshUser }),
    [user, token, loading, login, loginWithProvider, completeOAuthCallback, logout, refreshUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth, AuthProvider içinde kullanılmalıdır.');
  return value;
}
