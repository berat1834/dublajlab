import type { ToastKind } from './AppToast'
import { useEffect, useState } from 'react'
import { Crown, LoaderCircle } from 'lucide-react'
import type { Tab, User } from '../types'
import { useLanguage } from '../LanguageContext'
import { getWeeklyDub, type WeeklyDub } from '../lib/api'
import { DubCard } from './DubCard'

interface DailyDubProps {
  setActiveTab: (tab: Tab) => void
  currentUser: User | null
  onToast: (message: string, kind?: ToastKind) => void
}

export function DailyDub({ setActiveTab, currentUser, onToast }: DailyDubProps) {
  const { language, t } = useLanguage()
  const [weekly, setWeekly] = useState<WeeklyDub | null>(null)
  const [weeklyState, setWeeklyState] = useState<'loading' | 'ready' | 'error'>('loading')
  useEffect(() => {
    getWeeklyDub()
      .then((result) => { setWeekly(result); setWeeklyState('ready') })
      .catch(() => setWeeklyState('error'))
  }, [])

  const reload = () => {
    getWeeklyDub().then(setWeekly).catch(() => setWeeklyState('error'))
  }

  const weekRange = ({ week_start, week_end }: WeeklyDub) => [week_start, week_end].map((day) =>
    new Date(`${day}T12:00:00`).toLocaleDateString(language === 'TR' ? 'tr-TR' : 'en-US', { day: 'numeric', month: 'long' })
  ).join(' – ')

  return (
    <div className="py-4 lg:py-10">
      <div className="mb-8 text-center">
        <h1 className="flex items-center justify-center gap-3 text-3xl font-black tracking-tight text-white sm:text-4xl">
          <Crown className="h-8 w-8 text-lime" /> {t('daily.title')}
        </h1>
        <p className="mt-3 text-zinc-400">{t('daily.description')}</p>
      </div>

      <section className="mx-auto mb-10 max-w-2xl">
        {weeklyState === 'loading' ? (
          <div className="flex justify-center py-12"><LoaderCircle className="h-8 w-8 animate-spin text-lime" /></div>
        ) : weekly?.dub ? (
          <>
            <p className="mb-3 text-center text-xs font-bold text-lime">
              {weekRange(weekly)} · {t(weekly.source === 'admin' ? 'weekly.by_admin' : 'weekly.by_community')}
            </p>
            <DubCard key={weekly.dub.project_id} dub={weekly.dub} currentUser={currentUser} onToast={onToast} setActiveTab={setActiveTab} onBlocked={reload} large />
          </>
        ) : (
          <div className="rounded-3xl border border-white/10 bg-white/[0.025] px-6 py-12 text-center">
            <h2 className="text-xl font-black text-white">{t(weeklyState === 'error' ? 'weekly.load_error' : weekly?.hidden_by_block ? 'weekly.blocked' : 'weekly.none')}</h2>
            {weeklyState !== 'error' && !weekly?.hidden_by_block && <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-zinc-400">{t('weekly.none_hint')}</p>}
          </div>
        )}
        <p className="mt-4 text-center text-xs leading-5 text-zinc-500">{t('weekly.how')}</p>
        <div className="mt-5 flex flex-wrap justify-center gap-3">
          <button type="button" onClick={() => setActiveTab('scenes')} className="rounded-xl bg-lime px-6 py-3 text-sm font-bold text-ink transition hover:brightness-110">{t('daily.create')}</button>
          <button type="button" onClick={() => setActiveTab('dubs')} className="rounded-xl border border-white/15 px-6 py-3 text-sm font-bold text-white transition hover:bg-white/5">{t('daily.all')}</button>
        </div>
      </section>

    </div>
  )
}
