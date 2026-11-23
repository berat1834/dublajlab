// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  cacheSessionUser,
  clearCachedSessionUser,
  clearSessionExpiry,
  getSessionExpiry,
  readCachedSessionUser,
  setSessionExpiry,
  setSessionExpiryFromToken,
} from './session'

describe('session persistence', () => {
  beforeEach(() => localStorage.clear())

  it('stores the server-provided lifetime as an absolute expiry', () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_000)
    expect(setSessionExpiry(60)).toBe(61_000)
    expect(getSessionExpiry()).toBe(61_000)
    vi.restoreAllMocks()
  })

  it('uses the 72-hour default while an older backend is rolling out', () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_000)
    expect(setSessionExpiry(Number.NaN)).toBe(259_201_000)
    vi.restoreAllMocks()
  })

  it('reads expiry from a JWT payload', () => {
    const payload = btoa(JSON.stringify({ exp: 1_900_000_000 })).replace(/=+$/, '')
    expect(setSessionExpiryFromToken(`header.${payload}.signature`)).toBe(1_900_000_000_000)
    expect(getSessionExpiry()).toBe(1_900_000_000_000)
  })

  it('caches and clears the offline user safely', () => {
    cacheSessionUser({ id: 'user-1', display_name: 'Berat123' })
    expect(readCachedSessionUser<{ id: string }>()?.id).toBe('user-1')
    clearCachedSessionUser()
    clearSessionExpiry()
    expect(readCachedSessionUser()).toBeNull()
    expect(getSessionExpiry()).toBe(0)
  })
})
