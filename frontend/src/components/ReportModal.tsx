import type { ToastKind } from './AppToast'
import { useLanguage } from '../LanguageContext'
import { useState } from 'react'
import { AlertTriangle, UserX, X } from 'lucide-react'
import { blockUser, reportContent } from '../lib/api'

interface ReportModalProps {
  projectId: string
  /** Set when a comment is reported; without it the report is about the dub. */
  commentId?: string
  /** Who made the dub or wrote the comment. No id: an older server, nothing to block. */
  author: { id?: string | null; name: string }
  isLoggedIn: boolean
  onLogin: () => void
  onBlocked: (userId: string) => void
  onClose: () => void
  onToast: (message: string, kind?: ToastKind) => void
}

export function ReportModal({ projectId, commentId, author, isLoggedIn, onLogin, onBlocked, onClose, onToast }: ReportModalProps) {
  const { t } = useLanguage()
  const REASONS = [
    { id: 'copyright', label: t('report.copyright') },
    { id: 'inappropriate', label: t('report.inappropriate') },
    { id: 'misleading', label: t('report.misleading') },
    { id: 'personal_data', label: t('report.personal_data') },
    { id: 'other', label: t('report.other') },
  ]
  const [target, setTarget] = useState<'content' | 'user'>('content')
  const [confirmBlock, setConfirmBlock] = useState(false)
  const [isBlocking, setIsBlocking] = useState(false)
  const [reason, setReason] = useState(commentId ? 'inappropriate' : 'copyright')
  const [details, setDetails] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setIsSubmitting(true)
    try {
      await reportContent(projectId, commentId ?? null, { reason, details, target })
      onToast(t('report.success'), 'success')
      onClose()
    } catch (err: unknown) {
      if (err instanceof Error) {
        onToast(err.message || t('report.error'), 'error')
      } else {
        onToast(t('report.error'), 'error')
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleBlock = async (userId: string) => {
    setIsBlocking(true)
    try {
      await blockUser(userId)
      onToast(t('block.done').replace('{name}', author.name), 'success')
      onClose()
      onBlocked(userId)
    } catch (err: unknown) {
      onToast(err instanceof Error && err.message ? err.message : t('dubs.action_failed'), 'error')
      setIsBlocking(false)
    }
  }

  const targets = [
    { id: 'content' as const, label: t(commentId ? 'report.target_comment' : 'report.target_dub') },
    { id: 'user' as const, label: t('report.target_user').replace('{name}', author.name) },
  ]

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
      <div className="bg-zinc-900 border border-white/10 rounded-2xl w-full max-w-md max-h-[90vh] overflow-y-auto p-6 shadow-2xl relative">
        <button
          onClick={onClose}
          aria-label={t('report.cancel')}
          className="absolute top-4 right-4 p-2 text-zinc-400 hover:text-white hover:bg-white/10 rounded-full transition-colors"
        >
          <X className="w-5 h-5" />
        </button>
        
        <div className="flex items-center gap-3 mb-6">
          <div className="p-3 bg-red-500/10 rounded-xl text-red-500">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-white">{t('report.title')}</h2>
            <p className="text-sm text-zinc-400">{t('report.question')}</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {author.id && (
            <fieldset>
              <legend className="mb-2 block text-sm font-medium text-zinc-300">{t('report.what')}</legend>
              <div className="grid grid-cols-2 gap-2">
                {targets.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    aria-pressed={target === option.id}
                    onClick={() => setTarget(option.id)}
                    className={`min-w-0 break-words rounded-xl border px-3 py-2.5 text-sm font-bold transition ${target === option.id ? 'border-lime/40 bg-lime/10 text-lime' : 'border-white/10 text-zinc-300 hover:bg-white/5'}`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </fieldset>
          )}

          <div>
            <label className="block text-sm font-medium text-zinc-300 mb-2">{t('report.reason')}</label>
            <div className="space-y-2">
              {REASONS.map((r) => (
                <label key={r.id} className="flex items-center gap-3 p-3 rounded-xl border border-white/5 bg-white/5 cursor-pointer hover:bg-white/10 transition">
                  <input
                    type="radio"
                    name="reason"
                    value={r.id}
                    checked={reason === r.id}
                    onChange={(e) => setReason(e.target.value)}
                    className="text-lime-400 focus:ring-lime-400 focus:ring-offset-zinc-900 bg-zinc-800 border-zinc-700"
                  />
                  <span className="text-sm text-white">{r.label}</span>
                </label>
              ))}
            </div>
          </div>

          <div>
            <label htmlFor="details" className="block text-sm font-medium text-zinc-300 mb-2">
              {t('report.details')}
            </label>
            <textarea
              id="details"
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              className="w-full h-24 px-4 py-3 bg-white/5 border border-white/10 rounded-xl text-white focus:outline-none focus:border-lime-400 focus:ring-1 focus:ring-lime-400 resize-none"
              placeholder={t("report.placeholder")}
            />
          </div>

          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-3 px-4 bg-white/5 hover:bg-white/10 text-white font-medium rounded-xl transition-colors"
            >
              {t('report.cancel')}
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="flex-1 py-3 px-4 bg-red-500 hover:bg-red-600 text-white font-medium rounded-xl transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isSubmitting ? t('report.submitting') : t('report.submit')}
            </button>
          </div>
        </form>

        {author.id && (
          <div className="mt-6 border-t border-white/10 pt-5">
            <h3 className="flex items-start gap-2 break-words text-sm font-bold text-white"><UserX className="h-4 w-4 mt-0.5 shrink-0 text-zinc-400" /> {t('block.title').replace('{name}', author.name)}</h3>
            <p className="mt-1.5 text-xs leading-5 text-zinc-400">{t('block.desc')}</p>
            <div className="mt-3 flex gap-3">
              {!isLoggedIn ? (
                <button type="button" onClick={onLogin} className="text-sm font-bold text-lime underline">{t('block.login')}</button>
              ) : !confirmBlock ? (
                <button type="button" onClick={() => setConfirmBlock(true)} className="rounded-xl border border-white/15 px-5 py-2.5 text-sm font-bold text-white transition hover:bg-white/5">{t('block.action')}</button>
              ) : (
                <>
                  <button type="button" disabled={isBlocking} onClick={() => author.id && void handleBlock(author.id)} className="rounded-xl bg-red-500 px-5 py-2.5 text-sm font-bold text-white transition hover:bg-red-600 disabled:opacity-50">{t('block.confirm')}</button>
                  <button type="button" disabled={isBlocking} onClick={() => setConfirmBlock(false)} className="rounded-xl border border-white/15 px-5 py-2.5 text-sm font-bold text-zinc-300 transition hover:bg-white/5 disabled:opacity-50">{t('terms.cancel')}</button>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
