import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import * as Crypto from 'expo-crypto';
import * as WebBrowser from 'expo-web-browser';
import { Alert } from 'react-native';
import NetInfo from '@react-native-community/netinfo';

import { useNetwork } from '@/context/NetworkContext';
import { acceptOAuthCallback, getMobileOAuthCode, startOAuthAttempt } from '@/lib/oauth-attempt';
import { onUnauthorized } from '@/lib/http';
import { api, getMobileOAuthToken, MOBILE_OAUTH_CALLBACK } from '@/lib/api';
import { MAX_TIMER_MS, resetSessionRenewal, shouldRenewSession } from '@/lib/session-renewal';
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
  logoutEverywhere: () => Promise<void>;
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
  // Güncel anahtar: süren istekler, uzatılmış oturumun üstüne eskisini yazmasın.
  const currentToken = useRef<string | null>(null);
  // Her giriş ve çıkışta artar; önceki oturumdan kalan yanıtlar böylece atılır.
  const sessionNumber = useRef(0);

  const applyToken = useCallback((next: string | null) => {
    currentToken.current = next;
    setToken(next);
  }, []);

  /** Oturumu yalnızca bu telefondan siler. */
  const clearSession = useCallback(async () => {
    sessionNumber.current += 1;
    currentToken.current = null;
    await Promise.all([removeStoredToken(), removeStoredUser()]);
    resetSessionRenewal();
    applyToken(null);
    setUser(null);
  }, [applyToken]);

  const logout = useCallback(async () => {
    const activeToken = currentToken.current;
    await clearSession();
    // Sunucu da oturumu kapatır. İnternet yoksa çıkış yine olur; anahtar telefondan silindi.
    if (activeToken) void api.logout(activeToken).catch(() => undefined);
  }, [clearSession]);

  const logoutEverywhere = useCallback(async () => {
    if (!currentToken.current) return;
    // Önce sunucu: başarısız olursa "her yerden çıktın" denmemeli.
    await api.logoutEverywhere(currentToken.current);
    await clearSession();
  }, [clearSession]);

  /** Uygulama kullanıldıkça oturumu uzatır; başarısız olursa eldeki oturum geçerli kalır. */
  const renewSession = useCallback(async (activeToken: string) => {
    if (!shouldRenewSession(activeToken)) return;
    const session = sessionNumber.current;
    try {
      const { access_token: renewed } = await api.refreshSession(activeToken);
      // Bu sırada çıkış yapıldıysa eski oturum geri gelmemeli.
      if (session !== sessionNumber.current) return;
      await setStoredToken(renewed);
      if (session !== sessionNumber.current) {
        // Tam yazarken çıkış ya da yeni giriş oldu: telefonda güncel olan kalsın.
        if (currentToken.current) await setStoredToken(currentToken.current);
        else await removeStoredToken();
        return;
      }
      applyToken(renewed);
    } catch {
      // Sonraki açılışta yeniden denenir.
    }
  }, [applyToken]);

  const expireSession = useCallback(async () => {
    await clearSession();
    Alert.alert('Oturum süresi doldu', 'Güvenliğin için yeniden giriş yapmalısın.');
  }, [clearSession]);

  const refreshUser = useCallback(async () => {
    const session = sessionNumber.current;
    const activeToken = currentToken.current ?? (await getStoredToken());
    if (!activeToken || session !== sessionNumber.current) return null;
    const expiresAt = getTokenExpiry(activeToken);
    if (expiresAt !== null && expiresAt <= Date.now()) {
      await expireSession();
      return null;
    }
    let nextUser: User;
    try {
      nextUser = await api.me(activeToken);
    } catch (reason) {
      if (session !== sessionNumber.current) return null;
      throw reason;
    }
    if (session !== sessionNumber.current) return null;
    if (!currentToken.current) applyToken(activeToken);
    setUser(nextUser);
    await setStoredUser(nextUser);
    if (session !== sessionNumber.current) {
      if (!currentToken.current) await removeStoredUser();
      return null;
    }
    void renewSession(currentToken.current ?? activeToken);
    return nextUser;
  }, [applyToken, expireSession, renewSession]);

  const finishLogin = useCallback(async (activeToken: string) => {
    const nextUser = await api.me(activeToken);
    sessionNumber.current += 1;
    currentToken.current = activeToken;
    await Promise.all([setStoredToken(activeToken), setStoredUser(nextUser)]);
    applyToken(activeToken);
    setUser(nextUser);
  }, [applyToken]);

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
    const session = sessionNumber.current;
    void (async () => {
      const activeToken = await getStoredToken();
      const cachedUser = await getStoredUser<User>();
      if (!activeToken) return;
      const expiresAt = getTokenExpiry(activeToken);
      if (expiresAt !== null && expiresAt <= Date.now()) {
        await expireSession();
        return;
      }
      if (!active || session !== sessionNumber.current) return;
      applyToken(activeToken);
      setUser(cachedUser);
      const networkState = await NetInfo.fetch();
      const canReachInternet = networkState.isConnected !== false && networkState.isInternetReachable !== false;
      if (!canReachInternet) return;
      try {
        const nextUser = await api.me(activeToken);
        if (session !== sessionNumber.current) return;
        await setStoredUser(nextUser);
        if (active && session === sessionNumber.current) setUser(nextUser);
      } catch {
        // A refused session is handled by onUnauthorized below.
        // A network failure keeps the valid token and cached profile intact.
      }
    })().finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [applyToken, expireSession]);

  useEffect(() => {
    if (!restored.current || !isOnline || !token) return;
    void refreshUser().catch(() => undefined);
  }, [isOnline, refreshUser, token]);

  // Her istekten gelen "oturum kapalı" yanıtı; eski bir oturumun geç yanıtı yok sayılır.
  useEffect(() => onUnauthorized((refused) => {
    if (refused === currentToken.current) void expireSession();
  }), [expireSession]);

  useEffect(() => {
    if (!token) return;
    const expiresAt = getTokenExpiry(token);
    if (expiresAt === null) return;
    const remaining = expiresAt - Date.now();
    if (remaining > MAX_TIMER_MS) return;
    if (remaining <= 0) {
      const timer = setTimeout(() => void expireSession(), 0);
      return () => clearTimeout(timer);
    }
    const timer = setTimeout(() => void expireSession(), remaining);
    return () => clearTimeout(timer);
  }, [expireSession, token]);

  // useMemo keeps the context object stable unless auth state really changes.
  const value = useMemo(
    () => ({ user, token, loading, login, loginWithProvider, completeOAuthCallback, logout, logoutEverywhere, refreshUser }),
    [user, token, loading, login, loginWithProvider, completeOAuthCallback, logout, logoutEverywhere, refreshUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth, AuthProvider içinde kullanılmalıdır.');
  return value;
}
