import { useEffect } from 'react'
import { Check, ScrollText } from 'lucide-react'
import { useLanguage } from '../LanguageContext'

const POINTS = ['terms.point_age', 'terms.point_own', 'terms.point_banned', 'terms.point_removed']

export function TermsDialog({ saving, onAccept, onClose }: { saving: boolean; onAccept: () => void; onClose: () => void }) {
  const { t } = useLanguage()
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="terms-dialog-title">
      <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-white/10 bg-zinc-900 p-6 shadow-2xl">
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-lime/10 text-lime"><ScrollText className="h-5 w-5" /></span>
          <h2 id="terms-dialog-title" className="text-xl font-black text-white">{t('terms.dialog_title')}</h2>
        </div>
        <p className="mt-4 text-sm leading-6 text-zinc-300">{t('terms.dialog_desc')}</p>
        <ul className="mt-4 space-y-2.5 text-sm leading-6 text-zinc-300">
          {POINTS.map((point) => (
            <li key={point} className="flex gap-2.5"><Check className="mt-1 h-4 w-4 shrink-0 text-lime" /> {t(point)}</li>
          ))}
        </ul>
        <a href="/kosullar" target="_blank" rel="noopener noreferrer" className="mt-4 inline-block text-sm font-bold text-lime underline">{t('terms.read_all')}</a>
        <div className="mt-6 flex gap-3">
          <button type="button" onClick={onClose} disabled={saving} className="flex-1 rounded-xl bg-white/5 px-4 py-3 text-sm font-bold text-white transition hover:bg-white/10 disabled:opacity-50">{t('terms.cancel')}</button>
          <button type="button" autoFocus onClick={onAccept} disabled={saving} className="flex-1 rounded-xl bg-lime px-4 py-3 text-sm font-black text-ink transition hover:brightness-110 disabled:opacity-50">{t('terms.accept')}</button>
        </div>
      </div>
    </div>
  )
}
