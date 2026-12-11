import { Compass } from 'lucide-react'
import type { Tab } from '../types'
import { useLanguage } from '../LanguageContext'

/** Tanınmayan bir adres açıldığında gösterilir; ziyaretçi sessizce ana sayfaya atılmaz. */
export function NotFound({ setActiveTab }: { setActiveTab: (tab: Tab) => void }) {
  const { t } = useLanguage()
  return (
    <section className="mx-auto flex max-w-lg flex-col items-center py-24 text-center">
      <Compass className="h-12 w-12 text-lime" aria-hidden="true" />
      <h1 className="mt-5 text-3xl font-black text-white">{t('not_found.title')}</h1>
      <p className="mt-3 text-sm leading-6 text-zinc-400">{t('not_found.desc')}</p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <button
          type="button"
          onClick={() => setActiveTab('play')}
          className="rounded-xl bg-lime px-5 py-3 text-sm font-bold text-black"
        >
          {t('not_found.home')}
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('scenes')}
          className="rounded-xl border border-white/15 px-5 py-3 text-sm font-bold text-white"
        >
          {t('not_found.scenes')}
        </button>
      </div>
    </section>
  )
}
