import { useState } from 'react'
import { Flag } from 'lucide-react'
import type { ToastKind } from './AppToast'
import { useLanguage } from '../LanguageContext'
import { reportAiResult } from '../lib/api'

const REASONS = ['inappropriate', 'misleading', 'other'] as const

interface AiResultReportProps {
  outputId: string
  onToast: (message: string, kind?: ToastKind) => void
}

/** Lets the maker of an AI dub tell us that the AI voice produced something wrong. */
export function AiResultReport({ outputId, onToast }: AiResultReportProps) {
  const { t } = useLanguage()
  const [open, setOpen] = useState(false)
  const [sent, setSent] = useState(false)
  const [sending, setSending] = useState(false)
  const [reason, setReason] = useState<string>('inappropriate')
  const [details, setDetails] = useState('')

  if (sent) return <p className="text-center text-[11px] text-zinc-400">{t('ai_report.sent')}</p>
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="inline-flex items-center justify-center gap-1.5 py-1 text-[11px] font-semibold text-zinc-400 transition hover:text-red-400">
        <Flag className="h-3 w-3" /> {t('ai_report.open')}
      </button>
    )
  }

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    setSending(true)
    try {
      await reportAiResult(outputId, { reason, details: details.trim() })
      setSent(true)
      onToast(t('report.success'), 'success')
    } catch (error) {
      onToast(error instanceof Error && error.message ? error.message : t('report.error'), 'error')
    } finally {
      setSending(false)
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="space-y-2 rounded-xl border border-white/10 bg-white/[0.04] p-3">
      <fieldset className="space-y-1.5">
        <legend className="mb-2 text-xs font-bold text-white">{t('ai_report.question')}</legend>
        {REASONS.map((item) => (
          <label key={item} className="flex cursor-pointer items-center gap-2 text-xs text-zinc-300">
            <input type="radio" name="ai-report-reason" checked={reason === item} onChange={() => setReason(item)} className="accent-lime" />
            {t(`ai_report.${item}`)}
          </label>
        ))}
      </fieldset>
      <textarea
        value={details}
        onChange={(event) => setDetails(event.target.value)}
        maxLength={1000}
        aria-label={t('ai_report.placeholder')}
        placeholder={t('ai_report.placeholder')}
        className="h-16 w-full resize-none rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-xs text-white focus:border-lime/40 focus:outline-none"
      />
      <div className="flex gap-2">
        <button type="button" onClick={() => setOpen(false)} className="flex-1 rounded-lg bg-white/5 py-2 text-xs font-bold text-zinc-300 transition hover:bg-white/10">{t('terms.cancel')}</button>
        <button type="submit" disabled={sending} className="flex-1 rounded-lg bg-red-500 py-2 text-xs font-bold text-white transition hover:bg-red-600 disabled:opacity-50">{sending ? t('report.submitting') : t('report.submit')}</button>
      </div>
    </form>
  )
}
