import { getTokenExpiry } from '@/lib/token-storage';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Oturum 21 gün sürer; bu kadar ya da daha az kalınca uygulama açılışında uzatılır. */
const RENEW_BELOW_MS = 14 * DAY_MS;
const RETRY_AFTER_MS = 12 * 60 * 60 * 1000;

/** setTimeout bundan uzun süreyi taşırır ve hemen çalışır. */
export const MAX_TIMER_MS = 2 ** 31 - 1;

let lastAttemptAt = 0;

/** Oturum uzatılmalıysa true döner ve denemeyi kaydeder; böylece arka arkaya istek gitmez. */
export function shouldRenewSession(token: string, now = Date.now()): boolean {
  const expiresAt = getTokenExpiry(token);
  if (expiresAt === null || expiresAt <= now) return false;
  if (expiresAt - now > RENEW_BELOW_MS) return false;
  if (lastAttemptAt && now - lastAttemptAt < RETRY_AFTER_MS) return false;
  lastAttemptAt = now;
  return true;
}

export function resetSessionRenewal() {
  lastAttemptAt = 0;
}
