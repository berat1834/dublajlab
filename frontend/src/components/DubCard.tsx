import type { ToastKind } from './AppToast'
import { useRef, useState } from 'react'
import { Download, Eye, Flag, Heart, MessageSquare, Play } from 'lucide-react'
import { absoluteApiUrl, downloadFileUrl, getPublicDub, recordViewPublicDub, toggleLikePublicDub, type PublicDub } from '../lib/api'
import type { Tab, User } from '../types'
import { useLanguage } from '../LanguageContext'
import { PublicDubComments } from './PublicDubComments'
import { ReportModal } from './ReportModal'
import { VideoPreviewModal, VideoThumbnail } from './VideoPreviewModal'

interface DubCardProps {
  dub: PublicDub
  currentUser: User | null
  onToast: (message: string, kind?: ToastKind) => void
  setActiveTab: (tab: Tab) => void
  /** Haftanın Dublajı sayfasındaki büyük kart. */
  large?: boolean
  openOnMount?: boolean
  onOpenChange?: (projectId: string | null) => void
  /** The viewer blocked this person: their dubs and comments must leave the screen. */
  onBlocked?: (userId: string) => void
}

export function DubCard({ dub: initialDub, currentUser, onToast, setActiveTab, large = false, openOnMount = false, onOpenChange, onBlocked }: DubCardProps) {
  const { language, t } = useLanguage()
  const [dub, setDub] = useState(initialDub)
  // The list can hand over a fresher copy, e.g. after a commenter was blocked.
  const [listed, setListed] = useState(initialDub)
  if (listed !== initialDub) {
    setListed(initialDub)
    setDub(initialDub)
  }
  const [playing, setPlaying] = useState(openOnMount)
  const [commenting, setCommenting] = useState(false)
  const [reporting, setReporting] = useState(false)

  const countedViewRef = useRef(false)
  const play = () => {
    recordViewPublicDub(dub.project_id).catch(() => {})
    // The server counts one view per viewer per day; repeat clicks must not inflate it here.
    if (!countedViewRef.current) {
      countedViewRef.current = true
      setDub((current) => ({ ...current, view_count: current.view_count + 1 }))
    }
    setPlaying(true)
    onOpenChange?.(dub.project_id)
  }

  const toggleLike = async () => {
    if (!currentUser) {
      onToast(t('dubs.like_login'), 'warning')
      return
    }
    const liking = !dub.liked_by_me
    const apply = (liked: boolean) => setDub((current) => ({
      ...current, liked_by_me: liked, like_count: current.like_count + (liked ? 1 : -1),
    }))
    apply(liking)
    try {
      await toggleLikePublicDub(dub.project_id, liking)
    } catch {
      apply(!liking)
      onToast(t('dubs.action_failed'), 'error')
    }
  }

  const share = async () => {
    const url = `${window.location.origin}/dublajlar?dub=${encodeURIComponent(dub.project_id)}`
    try {
      if (navigator.share) {
        await navigator.share({ title: dub.title, url })
        return
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return
    }
    try {
      await navigator.clipboard.writeText(url)
      onToast(t('video.link_copied'), 'success')
    } catch {
      onToast(t('dubs.action_failed'), 'error')
    }
  }

  const closeComments = () => {
    setCommenting(false)
    // Sayı ve öne çıkan yorum pencerede değişmiş olabilir.
    getPublicDub(dub.project_id).then(setDub).catch(() => {})
  }

  const login = () => { setCommenting(false); setReporting(false); setActiveTab('login') }

  return (
    <>
      {playing && dub.download_url && (
        <VideoPreviewModal
          sourceUrl={absoluteApiUrl(dub.download_url)}
          title={dub.title}
          onClose={() => { setPlaying(false); onOpenChange?.(null) }}
          onShare={() => void share()}
        />
      )}
      {commenting && (
        <PublicDubComments
          projectId={dub.project_id}
          onClose={closeComments}
          onToast={onToast}
          isLoggedIn={Boolean(currentUser)}
          onLogin={login}
          onBlocked={onBlocked}
        />
      )}
      {reporting && (
        <ReportModal
          projectId={dub.project_id}
          author={{ id: dub.user_id, name: dub.display_name }}
          isLoggedIn={Boolean(currentUser)}
          onLogin={login}
          onBlocked={(userId) => onBlocked?.(userId)}
          onClose={() => setReporting(false)}
          onToast={onToast}
        />
      )}
      <article className={`group flex flex-col overflow-hidden rounded-2xl border bg-surface/80 shadow-card transition ${large ? 'border-lime/30' : 'border-white/10 hover:border-white/20'}`}>
        <div className="relative bg-gradient-to-br from-zinc-800 to-zinc-900">
          {dub.download_url ? (
            <VideoThumbnail sourceUrl={absoluteApiUrl(dub.download_url)} title={dub.title} onOpen={play} />
          ) : (
            <div className="grid aspect-video place-items-center"><Play className="h-10 w-10 text-white/40" /></div>
          )}
          {dub.duration_seconds && (
            <span className="absolute bottom-2 right-2 rounded bg-black/60 px-1.5 py-0.5 text-[10px] tabular-nums text-white">
              {Math.round(parseFloat(dub.duration_seconds))}s
            </span>
          )}
        </div>
        <div className={large ? 'p-5 sm:p-6' : 'p-4'}>
          <div className="flex items-start justify-between gap-2">
            <h3 className={`line-clamp-1 font-bold text-white ${large ? 'text-xl' : ''}`}>{dub.title}</h3>
            {!dub.is_mine && (
              <button type="button" onClick={() => setReporting(true)} className="text-zinc-500 transition hover:text-red-400" title={t('report.title')} aria-label={t('report.title')}>
                <Flag className="h-4 w-4" />
              </button>
            )}
          </div>
          <p className="mt-1 text-xs text-zinc-500">{dub.display_name} • {new Date(dub.created_at).toLocaleDateString(language === 'TR' ? 'tr-TR' : 'en-US')}</p>
          <div className="mt-3 flex items-center justify-between text-xs font-semibold text-zinc-400">
            <div className="flex items-center gap-4">
              <span className="flex items-center gap-1" title={t('dubs.views')}><Eye className="h-3.5 w-3.5" /> {dub.view_count}</span>
              <button
                type="button"
                onClick={() => void toggleLike()}
                className={`flex items-center gap-1 transition ${dub.liked_by_me ? 'text-red-500 hover:text-red-400' : 'hover:text-red-400'}`}
                title={dub.liked_by_me ? t('dubs.unlike') : t('dubs.like')}
                aria-label={dub.liked_by_me ? t('dubs.unlike') : t('dubs.like')}
              >
                <Heart className={`h-3.5 w-3.5 ${dub.liked_by_me ? 'fill-current' : ''}`} /> {dub.like_count}
              </button>
              <button
                type="button"
                onClick={() => setCommenting(true)}
                className="flex items-center gap-1 transition hover:text-lime-400"
                title={t('dubs.comments')}
                aria-label={t('dubs.comments')}
              >
                <MessageSquare className="h-3.5 w-3.5" /> {dub.comment_count ?? 0}
              </button>
            </div>
            {dub.download_url && (
              <a href={downloadFileUrl(dub.download_url)} download className="rounded-md bg-lime-400/10 p-1.5 text-lime-400 transition hover:bg-lime-400/20" title={t('dubs.download')} aria-label={t('dubs.download')}>
                <Download className="h-3 w-3" />
              </a>
            )}
          </div>
          <button type="button" onClick={() => setCommenting(true)} className="mt-3 block w-full rounded-xl bg-white/[0.04] px-3 py-2.5 text-left text-xs leading-5 text-zinc-300 transition hover:bg-white/[0.08]">
            {dub.top_comment ? (
              <span className="flex items-start justify-between gap-3">
                <span className="line-clamp-2 min-w-0 break-words"><b className="text-white">{dub.top_comment.display_name}</b> {dub.top_comment.body}</span>
                {dub.top_comment.like_count > 0 && (
                  <span className="flex shrink-0 items-center gap-1 text-zinc-400"><Heart className="h-3 w-3" /> {dub.top_comment.like_count}</span>
                )}
              </span>
            ) : <span className="text-zinc-500">{t('comments.empty')}</span>}
          </button>
        </div>
      </article>
    </>
  )
}
