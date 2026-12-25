import { useCallback, useEffect, useRef, useState } from 'react'
import type { ToastKind } from '../components/AppToast'
import { TermsDialog } from '../components/TermsDialog'
import { useLanguage } from '../LanguageContext'
import { acceptTerms } from '../lib/api'
import { needsTerms, rememberGuestTerms } from '../lib/terms'
import type { User } from '../types'

export function useTermsGate(
  currentUser: User | null,
  setCurrentUser: (user: User) => void,
  onToast: (message: string, kind?: ToastKind) => void,
) {
  const { t } = useLanguage()
  const [asking, setAsking] = useState(false)
  const [saving, setSaving] = useState(false)
  // Read through a ref: a "try again" button may hold a function from before the answer.
  const userRef = useRef(currentUser)
  const resolveRef = useRef<((accepted: boolean) => void) | null>(null)
  useEffect(() => { userRef.current = currentUser }, [currentUser])

  const ensureTerms = useCallback((): Promise<boolean> => {
    if (!needsTerms(userRef.current)) return Promise.resolve(true)
    resolveRef.current?.(false)
    setAsking(true)
    return new Promise((resolve) => { resolveRef.current = resolve })
  }, [])

  const close = useCallback((accepted: boolean) => {
    setAsking(false)
    resolveRef.current?.(accepted)
    resolveRef.current = null
  }, [])

  const accept = async () => {
    const user = userRef.current
    if (!user) {
      rememberGuestTerms()
      close(true)
      return
    }
    setSaving(true)
    try {
      await acceptTerms()
      const updated = { ...user, terms_accepted: true }
      userRef.current = updated
      setCurrentUser(updated)
      close(true)
    } catch (error) {
      onToast(error instanceof Error && error.message ? error.message : t('dubs.action_failed'), 'error')
    } finally {
      setSaving(false)
    }
  }

  const decline = useCallback(() => close(false), [close])

  return {
    ensureTerms,
    termsDialog: asking ? <TermsDialog saving={saving} onAccept={() => void accept()} onClose={decline} /> : null,
  }
}
