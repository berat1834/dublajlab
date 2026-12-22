/**
 * One-time code for Google/Discord sign-in.
 *
 * Any app or web page can open `dublajlab://oauth-callback?token=…`. Without a check,
 * the app would silently sign in to whatever account that token belongs to. So each
 * sign-in started here makes a random code, the server sends it back with the token,
 * and only a callback carrying the code of the sign-in in progress is accepted.
 */

let pendingCode: string | null = null;
let lastAcceptedCode: string | null = null;

const toBase64Url = (bytes: Uint8Array) => {
  let binary = '';
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

/** Starts a sign-in and returns its code. A new sign-in replaces an unfinished one. */
export function startOAuthAttempt(randomBytes: (count: number) => Uint8Array): string {
  pendingCode = toBase64Url(randomBytes(24));
  return pendingCode;
}

/**
 * `accepted`: the code of the sign-in in progress (used once).
 * `repeat`: the same callback arrived again (both the browser result and the deep link
 * deliver it); it was already handled.
 * `rejected`: not started by this app, or the app restarted in between.
 */
export function acceptOAuthCallback(code: string | null): 'accepted' | 'repeat' | 'rejected' {
  if (code && pendingCode && code === pendingCode) {
    pendingCode = null;
    lastAcceptedCode = code;
    return 'accepted';
  }
  if (code && code === lastAcceptedCode) return 'repeat';
  return 'rejected';
}

export function getMobileOAuthCode(url: string): string | null {
  try {
    const callback = new URL(url);
    if (callback.protocol !== 'dublajlab:' || callback.hostname !== 'oauth-callback') return null;
    return callback.searchParams.get('app_nonce');
  } catch {
    return null;
  }
}

/** For tests only. */
export function resetOAuthAttempts() {
  pendingCode = null;
  lastAcceptedCode = null;
}
