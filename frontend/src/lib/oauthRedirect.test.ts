// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { consumeOAuthRedirectToken, isOAuthCallbackPath, markOAuthStarted } from './session'

const callback = (hash: string, pathname = '/oauth-callback') => ({ pathname, hash })

describe('OAuth redirect token', () => {
  beforeEach(() => sessionStorage.clear())
  afterEach(() => vi.useRealTimers())

  it('accepts the token only when this tab started the OAuth flow', () => {
    markOAuthStarted()
    expect(consumeOAuthRedirectToken(callback('#token=abc'))).toBe('abc')
  })

  it('rejects a token from a link the visitor did not start (login CSRF)', () => {
    expect(consumeOAuthRedirectToken(callback('#token=attacker'))).toBeNull()
  })

  it('accepts the pending flag only once', () => {
    markOAuthStarted()
    expect(consumeOAuthRedirectToken(callback('#token=abc'))).toBe('abc')
    expect(consumeOAuthRedirectToken(callback('#token=abc'))).toBeNull()
  })

  it('ignores tokens outside the OAuth callback path', () => {
    markOAuthStarted()
    expect(consumeOAuthRedirectToken(callback('#token=abc', '/'))).toBeNull()
    expect(consumeOAuthRedirectToken(callback('#token=abc', '/giris'))).toBeNull()
  })

  it('rejects a stale pending flag', () => {
    vi.useFakeTimers()
    markOAuthStarted()
    vi.advanceTimersByTime(11 * 60 * 1000)
    expect(consumeOAuthRedirectToken(callback('#token=abc'))).toBeNull()
  })

  it('recognises the callback path with a trailing slash', () => {
    expect(isOAuthCallbackPath('/oauth-callback/')).toBe(true)
    expect(isOAuthCallbackPath('/')).toBe(false)
  })
})
