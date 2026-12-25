import type { ToastKind } from './AppToast'
import { useContext, useEffect, useState } from 'react'
import { getPublicDubComments, addPublicDubComment, deletePublicDubComment, toggleLikeComment, type CommentResponse } from '../lib/api'
import { Flag, Heart, MessageSquare, Trash2, X } from 'lucide-react'
import { useLanguage } from '../LanguageContext'
import { TermsContext } from '../lib/terms'
import { ReportModal } from './ReportModal'

interface PublicDubCommentsProps {
  projectId: string
  onToast: (message: string, kind?: ToastKind) => void
  onClose: () => void
  onLogin: () => void
  isLoggedIn: boolean
  onBlocked?: (userId: string) => void
}

export function PublicDubComments({ projectId, onToast, onClose, onLogin, isLoggedIn, onBlocked }: PublicDubCommentsProps) {
  const { language, t } = useLanguage()
  const [comments, setComments] = useState<CommentResponse[]>([])
  const [loading, setLoading] = useState(true)
  const [newComment, setNewComment] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [reported, setReported] = useState<CommentResponse | null>(null)
  const ensureTerms = useContext(TermsContext)

  useEffect(() => {
    const fetchComments = async () => {
      try {
        const data = await getPublicDubComments(projectId)
        setComments(data)
      } catch {
        onToast(t('comments.load_error'), 'error')
      } finally {
        setLoading(false)
      }
    }
    fetchComments()
  }, [projectId, onToast, t])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newComment.trim() || !(await ensureTerms())) return
    
    setSubmitting(true)
    try {
      const added = await addPublicDubComment(projectId, newComment)
      setComments([...comments, added])
      setNewComment('')
      onToast(t('comments.added'), 'success')
    } catch (error) {
      // The server says why: daily limit, too fast, too long…
      onToast(error instanceof Error && error.message ? error.message : t('comments.add_error'), 'error')
    } finally {
      setSubmitting(false)
    }
  }

  const handleLike = async (comment: CommentResponse) => {
    if (!isLoggedIn) {
      onToast(t('comments.like_login'), 'warning')
      return
    }
    const liking = !comment.liked_by_me
    const apply = (liked: boolean) => setComments((items) => items.map((item) => item.id === comment.id
      ? { ...item, liked_by_me: liked, like_count: (item.like_count ?? 0) + (liked ? 1 : -1) }
      : item))
    apply(liking)
    try {
      await toggleLikeComment(projectId, comment.id, liking)
    } catch {
      apply(!liking)
      onToast(t('dubs.action_failed'), 'error')
    }
  }

  const handleDelete = async (commentId: string) => {
    if (!window.confirm(t('comments.delete_confirm'))) return
    
    try {
      await deletePublicDubComment(projectId, commentId)
      setComments(comments.filter(c => c.id !== commentId))
      onToast(t('comments.deleted'), 'success')
    } catch (error) {
      onToast(error instanceof Error && error.message ? error.message : t('comments.delete_error'), 'error')
    }
  }

  const handleBlocked = (userId: string) => {
    setComments((items) => items.filter((item) => item.user_id !== userId))
    onBlocked?.(userId)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      {reported && (
        <ReportModal
          projectId={projectId}
          commentId={reported.id}
          author={{ id: reported.user_id, name: reported.display_name }}
          isLoggedIn={isLoggedIn}
          onLogin={onLogin}
          onBlocked={handleBlocked}
          onClose={() => setReported(null)}
          onToast={onToast}
        />
      )}
      <div className="w-full max-w-md bg-zinc-900 border border-white/10 rounded-2xl shadow-xl overflow-hidden flex flex-col max-h-[80vh]">
        <div className="flex items-center justify-between p-4 border-b border-white/10">
          <h3 className="text-lg font-bold text-white flex items-center gap-2">
            <MessageSquare className="w-5 h-5 text-lime-400" />
            {t('dubs.comments')}
          </h3>
          <button onClick={onClose} aria-label={t('comments.close')} className="p-1 text-zinc-400 hover:text-white transition">
            <X className="w-5 h-5" />
          </button>
        </div>
        
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {loading ? (
            <div className="text-center text-zinc-500 py-4">{t('comments.loading')}</div>
          ) : comments.length === 0 ? (
            <div className="text-center text-zinc-500 py-8 text-sm">{t('comments.empty')}</div>
          ) : (
            comments.map(c => (
              <div key={c.id} className="bg-zinc-800/50 rounded-lg p-3 relative group">
                <div className="flex items-center justify-between mb-1">
                  <span className="font-semibold text-white text-sm">{c.display_name}</span>
                  <span className="text-[10px] text-zinc-500">{new Date(c.created_at).toLocaleDateString(language === 'TR' ? 'tr-TR' : 'en-US')}</span>
                </div>
                <p className="text-sm text-zinc-300 break-words whitespace-pre-wrap">{c.body}</p>
                
                <div className="mt-2 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => void handleLike(c)}
                    aria-pressed={Boolean(c.liked_by_me)}
                    aria-label={t(c.liked_by_me ? 'comments.unlike' : 'comments.like')}
                    className={`flex items-center gap-1 text-xs font-semibold transition ${c.liked_by_me ? 'text-red-500' : 'text-zinc-500 hover:text-red-400'}`}
                  >
                    <Heart className={`h-3.5 w-3.5 ${c.liked_by_me ? 'fill-current' : ''}`} /> {c.like_count ?? 0}
                  </button>
                  {!c.is_mine && (
                    <button type="button" onClick={() => setReported(c)} className="p-1 text-zinc-500 transition hover:text-red-400" title={t('report.title')} aria-label={t('report.title')}>
                      <Flag className="h-3.5 w-3.5" />
                    </button>
                  )}
                  {c.is_mine && (
                    <button type="button" onClick={() => handleDelete(c.id)} className="p-1 text-zinc-500 transition hover:text-red-400" title={t('comments.delete')} aria-label={t('comments.delete')}>
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
        
        <div className="p-4 border-t border-white/10 bg-zinc-950/50">
          {isLoggedIn ? (
            <form onSubmit={handleSubmit} className="flex gap-2">
              <input
                type="text"
                placeholder={t('comments.placeholder')}
                value={newComment}
                onChange={(e) => setNewComment(e.target.value)}
                maxLength={500}
                className="flex-1 bg-zinc-800 border border-white/10 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-lime-500/50"
              />
              <button 
                type="submit" 
                disabled={submitting || !newComment.trim()}
                className="bg-lime-400 text-lime-950 px-4 py-2 rounded-lg text-sm font-semibold disabled:opacity-50 hover:bg-lime-300 transition"
              >
                {t('comments.send')}
              </button>
            </form>
          ) : (
            <div className="text-center py-2 text-sm text-zinc-400">
              {t('comments.login_prefix')} <button type="button" onClick={onLogin} className="text-lime-400 hover:underline">{t('comments.login')}</button>.
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
