import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const TOKEN_KEY = 'dublajlab_access_token';
const USER_KEY = 'dublajlab_cached_user';
const GUEST_TERMS_KEY = 'dublajlab_guest_terms';

/** Giriş yapmadan kabul edilen koşulların sürümü. */
export async function getGuestTerms() {
  if (Platform.OS === 'web') return globalThis.localStorage?.getItem(GUEST_TERMS_KEY) ?? null;
  return SecureStore.getItemAsync(GUEST_TERMS_KEY);
}

export async function setGuestTerms(version: string) {
  if (Platform.OS === 'web') {
    globalThis.localStorage?.setItem(GUEST_TERMS_KEY, version);
    return;
  }
  await SecureStore.setItemAsync(GUEST_TERMS_KEY, version);
}

export async function getStoredToken() {
  if (Platform.OS === 'web') return globalThis.localStorage?.getItem(TOKEN_KEY) ?? null;
  return SecureStore.getItemAsync(TOKEN_KEY);
}

export async function setStoredToken(token: string) {
  if (Platform.OS === 'web') {
    globalThis.localStorage?.setItem(TOKEN_KEY, token);
    return;
  }
  await SecureStore.setItemAsync(TOKEN_KEY, token);
}

export async function removeStoredToken() {
  if (Platform.OS === 'web') {
    globalThis.localStorage?.removeItem(TOKEN_KEY);
    return;
  }
  await SecureStore.deleteItemAsync(TOKEN_KEY);
}

export async function getStoredUser<T>() {
  const value = Platform.OS === 'web'
    ? globalThis.localStorage?.getItem(USER_KEY) ?? null
    : await SecureStore.getItemAsync(USER_KEY);
  if (!value) return null;
  try { return JSON.parse(value) as T; } catch { return null; }
}

export async function setStoredUser(user: unknown) {
  const value = JSON.stringify(user);
  if (Platform.OS === 'web') {
    globalThis.localStorage?.setItem(USER_KEY, value);
    return;
  }
  await SecureStore.setItemAsync(USER_KEY, value);
}

export async function removeStoredUser() {
  if (Platform.OS === 'web') {
    globalThis.localStorage?.removeItem(USER_KEY);
    return;
  }
  await SecureStore.deleteItemAsync(USER_KEY);
}

export function getTokenExpiry(token: string): number | null {
  try {
    const base64 = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const encoded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
    const payload = JSON.parse(globalThis.atob(encoded)) as { exp?: number };
    return payload.exp ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}
