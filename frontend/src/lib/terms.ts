import { createContext } from 'react'
import type { User } from '../types'

/** Same value as TERMS_VERSION in backend/models_db.py and mobile/src/lib/terms.ts. A new value asks everyone again. */
export const TERMS_VERSION = '2026-12-25'
const GUEST_KEY = 'dublajlab-terms'

/** A signed-in user's answer is kept on the server, a visitor's in this browser. */
export function needsTerms(user: User | null): boolean {
  // An older server does not send the field; it must not block anyone.
  if (user) return user.terms_accepted === false
  try {
    return localStorage.getItem(GUEST_KEY) !== TERMS_VERSION
  } catch {
    return true
  }
}

export function rememberGuestTerms(): void {
  try {
    localStorage.setItem(GUEST_KEY, TERMS_VERSION)
  } catch {
    // Storage is off: the visitor is simply asked again next time.
  }
}

/** Resolves to true once the terms are accepted; asks first when they are not. */
export const TermsContext = createContext<() => Promise<boolean>>(() => Promise.resolve(true))
