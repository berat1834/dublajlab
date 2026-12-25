import { expect, test } from '@jest/globals';

import { needsTerms, TERMS_VERSION } from '../terms';

test('a guest is asked until this version is accepted on the phone', () => {
  expect(needsTerms(null, null)).toBe(true);
  expect(needsTerms(null, '2020-01-01')).toBe(true);
  expect(needsTerms(null, TERMS_VERSION)).toBe(false);
});

test('a signed-in user is asked only when the server says so', () => {
  expect(needsTerms({ terms_accepted: false }, TERMS_VERSION)).toBe(true);
  expect(needsTerms({ terms_accepted: true }, null)).toBe(false);
  // An older server, or a profile cached before the update.
  expect(needsTerms({}, null)).toBe(false);
});
