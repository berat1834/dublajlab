import { beforeEach, expect, it } from '@jest/globals';
import { acceptOAuthCallback, getMobileOAuthCode, resetOAuthAttempts, startOAuthAttempt } from '../oauth-attempt';

const bytes = (seed: number) => (count: number) => Uint8Array.from({ length: count }, (_, i) => (seed + i * 7) % 256);

beforeEach(() => resetOAuthAttempts());

it('accepts only the code of the sign-in in progress, once', () => {
  const code = startOAuthAttempt(bytes(1));
  expect(code).toMatch(/^[A-Za-z0-9_-]{32}$/);
  expect(acceptOAuthCallback('someone-elses-code-1234567890')).toBe('rejected');
  expect(acceptOAuthCallback(code)).toBe('accepted');
  expect(acceptOAuthCallback(code)).toBe('repeat');
});

it('rejects a callback when no sign-in was started (another app opened the link)', () => {
  expect(acceptOAuthCallback(null)).toBe('rejected');
  expect(acceptOAuthCallback('anything-at-all-1234567890')).toBe('rejected');
});

it('a new sign-in replaces an unfinished one', () => {
  const first = startOAuthAttempt(bytes(1));
  const second = startOAuthAttempt(bytes(2));
  expect(acceptOAuthCallback(first)).toBe('rejected');
  expect(acceptOAuthCallback(second)).toBe('accepted');
});

it('reads the code only from the app callback link', () => {
  expect(getMobileOAuthCode('dublajlab://oauth-callback?token=t&app_nonce=abc')).toBe('abc');
  expect(getMobileOAuthCode('dublajlab://oauth-callback?token=t')).toBeNull();
  expect(getMobileOAuthCode('https://evil.example/oauth-callback?app_nonce=abc')).toBeNull();
});
