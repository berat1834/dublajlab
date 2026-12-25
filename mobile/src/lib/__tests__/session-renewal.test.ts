import { beforeEach, expect, test } from '@jest/globals';

import { resetSessionRenewal, shouldRenewSession } from '@/lib/session-renewal';

const DAY = 24 * 60 * 60 * 1000;
const NOW = 1_800_000_000_000;
const tokenEndingIn = (ms: number) =>
  `x.${globalThis.btoa(JSON.stringify({ exp: (NOW + ms) / 1000 }))}.y`;

beforeEach(resetSessionRenewal);

test('a fresh session is left alone', () => {
  expect(shouldRenewSession(tokenEndingIn(20 * DAY), NOW)).toBe(false);
});

test('a session that has run for a week is renewed, but not twice in a row', () => {
  const token = tokenEndingIn(13 * DAY);
  expect(shouldRenewSession(token, NOW)).toBe(true);
  expect(shouldRenewSession(token, NOW + 1000)).toBe(false);
  expect(shouldRenewSession(token, NOW + DAY)).toBe(true);
});

test('an ended or unreadable session is not renewed', () => {
  expect(shouldRenewSession(tokenEndingIn(-1000), NOW)).toBe(false);
  expect(shouldRenewSession('broken', NOW)).toBe(false);
});
