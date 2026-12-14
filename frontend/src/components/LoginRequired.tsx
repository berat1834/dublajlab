import { LoaderCircle, LockKeyhole } from 'lucide-react'
import type { Tab } from '../types'
import { useLanguage } from '../LanguageContext'

/** Giriş isteyen sayfalar; oturum kontrolü sürerken giriş uyarısı yanlışlıkla görünmez. */
export function LoginRequired({ checking, setActiveTab }: { checking: boolean; setActiveTab: (tab: Tab) => void }) {
  const { t } = useLanguage()
  if (checking) {
    return <div className="flex justify-center py-24" role="status" aria-label={t('comments.loading')}><LoaderCircle className="h-8 w-8 animate-spin text-lime" /></div>
  }
  return (
    <section className="mx-auto flex max-w-md flex-col items-center py-24 text-center">
      <LockKeyhole className="h-10 w-10 text-lime" aria-hidden="true" />
      <h1 className="mt-5 text-2xl font-black text-white">{t('studio.auth_required')}</h1>
      <p className="mt-3 text-sm leading-6 text-zinc-400">{t('studio.auth_required_hint')}</p>
      <div className="mt-7 flex flex-wrap justify-center gap-3">
        <button type="button" onClick={() => setActiveTab('login')} className="rounded-xl bg-lime px-5 py-3 text-sm font-bold text-black">{t('nav.login')}</button>
        <button type="button" onClick={() => setActiveTab('register')} className="rounded-xl border border-white/15 px-5 py-3 text-sm font-bold text-white">{t('nav.register')}</button>
      </div>
    </section>
  )
}
