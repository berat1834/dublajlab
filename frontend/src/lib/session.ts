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

export function emitUnauthorized(): void {
  window.dispatchEvent(new Event(AUTH_UNAUTHORIZED_EVENT))
}
