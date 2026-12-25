export const AUTH_UNAUTHORIZED_EVENT = 'dublajlab:unauthorized'
const SESSION_EXPIRES_AT_KEY = 'dublajlab_session_expires_at'
const CACHED_USER_KEY = 'dublajlab_cached_user'

export function setSessionExpiry(expiresInSeconds: number): number {
  const safeLifetime = Number.isFinite(expiresInSeconds) && expiresInSeconds > 0
    ? expiresInSeconds
    : 4320 * 60
  const expiresAt = Date.now() + safeLifetime * 1000
  localStorage.setItem(SESSION_EXPIRES_AT_KEY, String(expiresAt))
  return expiresAt
}

export function setSessionExpiryFromToken(token: string): number | null {
  try {
    const encoded = token.split('.')[1]
    const base64 = encoded.replace(/-/g, '+').replace(/_/g, '/')
    const normalized = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')
    const payload = JSON.parse(atob(normalized)) as { exp?: number }
    if (!payload.exp) return null
    const expiresAt = payload.exp * 1000
    localStorage.setItem(SESSION_EXPIRES_AT_KEY, String(expiresAt))
    return expiresAt
  } catch {
    return null
  }
}

export function getSessionExpiry(): number {
  return Number(localStorage.getItem(SESSION_EXPIRES_AT_KEY) || 0)
}

export function clearSessionExpiry(): void {
  localStorage.removeItem(SESSION_EXPIRES_AT_KEY)
}

export function cacheSessionUser(user: unknown): void {
  localStorage.setItem(CACHED_USER_KEY, JSON.stringify(user))
}

export function readCachedSessionUser<T>(): T | null {
  try {
    const value = localStorage.getItem(CACHED_USER_KEY)
    return value ? JSON.parse(value) as T : null
  } catch {
    localStorage.removeItem(CACHED_USER_KEY)
    return null
  }
}

export function clearCachedSessionUser(): void {
  localStorage.removeItem(CACHED_USER_KEY)
}

/** The server says the session has ended (401), unlike a network problem. */
export class UnauthorizedError extends Error {}

export function emitUnauthorized(): void {
  window.dispatchEvent(new Event(AUTH_UNAUTHORIZED_EVENT))
}

const OAUTH_PENDING_KEY = 'dublajlab_oauth_pending'
const OAUTH_PENDING_MAX_AGE_MS = 10 * 60 * 1000
const OAUTH_CALLBACK_PATH = '/oauth-callback'

/** Bu sekmenin Google/Discord girişini kendisinin başlattığını işaretler. */
export function markOAuthStarted(): void {
  sessionStorage.setItem(OAUTH_PENDING_KEY, String(Date.now()))
}

export function isOAuthCallbackPath(pathname: string): boolean {
  return (pathname.replace(/\/+$/, '') || '/') === OAUTH_CALLBACK_PATH
}

/**
 * OAuth dönüşündeki `#token` değerini yalnızca bu sekme girişi kendisi başlattıysa kabul eder.
 * Dışarıdan gönderilen `/oauth-callback#token=...` bağlantısı ziyaretçiyi başkasının hesabına
 * sokamaz (login CSRF). Adres çubuğundaki `?token=` hiçbir koşulda kabul edilmez.
 */
export function consumeOAuthRedirectToken(location: Pick<Location, 'pathname' | 'hash'>): string | null {
  if (!isOAuthCallbackPath(location.pathname)) return null
  const startedAt = Number(sessionStorage.getItem(OAUTH_PENDING_KEY) || 0)
  sessionStorage.removeItem(OAUTH_PENDING_KEY)
  const token = new URLSearchParams(location.hash.replace(/^#/, '')).get('token')
  if (!token || !startedAt) return null
  if (Date.now() - startedAt > OAUTH_PENDING_MAX_AGE_MS) return null
  return token
}
