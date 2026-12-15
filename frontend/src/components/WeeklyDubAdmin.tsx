import type { ToastKind } from './AppToast'
import { useCallback, useEffect, useState } from 'react'
import { Crown } from 'lucide-react'
import { useLanguage } from '../LanguageContext'
import { getPublicDubs, getWeeklyDub, resetWeeklyDub, selectWeeklyDub, type PublicDub, type WeeklyDub } from '../lib/api'

/** Moderasyon sayfasında haftanın dublajını elle seçme bölümü. */
export function WeeklyDubAdmin({ onToast }: { onToast: (message: string, kind?: ToastKind) => void }) {
  const { t } = useLanguage()
  const [weekly, setWeekly] = useState<WeeklyDub | null>(null)
  const [dubs, setDubs] = useState<PublicDub[]>([])
  const [choice, setChoice] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      const [current, list] = await Promise.all([getWeeklyDub(), getPublicDubs()])
      setWeekly(current)
      setDubs(list)
    } catch {
      onToast(t('weekly.load_error'), 'error')
    }
  }, [onToast, t])

  useEffect(() => {
    void load()
  }, [load])

  const run = async (action: () => Promise<void>, message: string) => {
    setBusy(true)
    try {
      await action()
      onToast(message, 'success')
      setChoice('')
      await load()
    } catch (error) {
      onToast(error instanceof Error ? error.message : t('mod.action_failed'), 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="mt-8 rounded-2xl border border-white/10 bg-zinc-900 p-5">
      <h2 className="flex items-center gap-2 font-bold text-white"><Crown className="h-4 w-4 text-lime-400" /> {t('daily.title')}</h2>
      <p className="mt-2 text-sm text-zinc-300">
        {weekly?.dub
          ? <><b className="text-white">{weekly.dub.title}</b> · {weekly.dub.display_name} · {t(weekly.source === 'admin' ? 'weekly.by_admin' : 'weekly.by_community')}</>
          : t('weekly.none')}
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <select value={choice} onChange={(event) => setChoice(event.target.value)} aria-label={t('weekly.choose')} className="min-w-0 max-w-full flex-1 rounded-lg border border-white/10 bg-black px-3 py-2 text-sm text-white">
          <option value="">{t('weekly.choose')}</option>
          {dubs.map((dub) => <option key={dub.project_id} value={dub.project_id}>{dub.title} — {dub.display_name}</option>)}
        </select>
        <button type="button" disabled={!choice || busy} onClick={() => void run(() => selectWeeklyDub(choice), t('weekly.selected'))} className="rounded-lg bg-lime-400 px-4 py-2 text-sm font-bold text-black disabled:opacity-40">
          {t('weekly.select')}
        </button>
        {weekly?.source === 'admin' && (
          <button type="button" disabled={busy} onClick={() => void run(resetWeeklyDub, t('weekly.reset_done'))} className="rounded-lg border border-white/10 px-4 py-2 text-sm font-bold text-zinc-200 hover:bg-white/5 disabled:opacity-40">
            {t('weekly.reset')}
          </button>
        )}
      </div>
    </section>
  )
}
