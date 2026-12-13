import { FlaskConical } from 'lucide-react'
import { useLanguage } from '../LanguageContext'
import type { Tab } from '../types'

interface BetaInfoProps {
  dailyAiLimit: number
  setActiveTab: (tab: Tab) => void
}

/** Shown instead of the membership page while DublajLab is a free beta. */
export function BetaInfo({ dailyAiLimit, setActiveTab }: BetaInfoProps) {
  const { t } = useLanguage()
  return (
    <div className="mx-auto max-w-2xl px-4 py-16 text-center">
      <div className="mx-auto grid h-16 w-16 place-items-center rounded-2xl border border-lime/20 bg-lime/10">
        <FlaskConical className="h-8 w-8 text-lime" />
      </div>
      <h1 className="mt-6 text-3xl font-black text-white">{t('beta.title')}</h1>
      <p className="mx-auto mt-3 max-w-xl text-sm leading-6 text-zinc-400">
        {t('beta.description').replace('{limit}', String(dailyAiLimit))}
      </p>
      <button
        type="button"
        onClick={() => setActiveTab('play')}
        className="mt-8 rounded-xl bg-lime px-6 py-3 text-sm font-black text-ink transition hover:brightness-110"
      >
        {t('beta.cta')}
      </button>
    </div>
  )
}
