import type { ToastKind } from './AppToast'
import { useEffect, useRef, useState } from 'react'
import { Play } from 'lucide-react'
import { appendUniqueDubs, getPublicDub, getPublicDubs, PUBLIC_DUBS_PAGE_SIZE, recordViewPublicDub, type DubSort, type PublicDub } from '../lib/api'
import type { Tab, User } from '../types'
import { useLanguage } from '../LanguageContext'
import { DubCard } from './DubCard'

const SORTS: DubSort[] = ['new', 'top']

export function ShowcaseDubs({ currentUser, onToast, setActiveTab }: { currentUser: User | null; onToast: (message: string, kind?: ToastKind) => void; setActiveTab: (tab: Tab) => void }) {
  const { t } = useLanguage()
  const [sort, setSort] = useState<DubSort>('new')
  const [dubs, setDubs] = useState<PublicDub[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [hasMore, setHasMore] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [sharedId, setSharedId] = useState<string | null>(null)
  // Server rows fetched so far; differs from dubs.length when a page repeats a dub.
  const nextOffset = useRef(0)
  const dubsRef = useRef(dubs)
  useEffect(() => { dubsRef.current = dubs }, [dubs])
  // Blocked while this page is open; a page requested before the block can still contain them.
  const blockedIds = useRef(new Set<string>())
  // The shared link is looked up (and its view counted) once, not on every sort or language change.
  const sharedLookup = useRef<{ done: boolean; dub?: PublicDub }>({ done: false })

  useEffect(() => {
    let cancelled = false
    const fetchDubs = async () => {
      try {
        const data = await getPublicDubs(0, sort)
        // Paylaşılan bağlantı listede olmayabilir; o dublaj en başa eklenip açılır.
        let shared = sharedLookup.current.dub
        if (!sharedLookup.current.done) {
          const wanted = new URLSearchParams(window.location.search).get('dub')
          shared = data.find((dub) => dub.project_id === wanted)
          if (wanted && !shared) {
            shared = await getPublicDub(wanted).catch(() => undefined)
            if (cancelled) return
            if (!shared) {
              onToast(t('dubs.shared_not_found'), 'error')
              window.history.replaceState({}, '', '/dublajlar')
            }
          }
          if (cancelled) return
          sharedLookup.current = { done: true, dub: shared }
          if (shared) recordViewPublicDub(shared.project_id).catch(() => {})
        }
        if (cancelled) return
        setSharedId(shared?.project_id ?? null)
        setDubs(shared ? appendUniqueDubs([shared], data) : data)
        nextOffset.current = data.length
        setHasMore(data.length === PUBLIC_DUBS_PAGE_SIZE)
        setLoadError(false)
      } catch {
        if (!cancelled) setLoadError(true)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void fetchDubs()
    return () => { cancelled = true }
  }, [onToast, sort, t])

  const loadMore = async () => {
    if (loadingMore) return
    setLoadingMore(true)
    try {
      const page = await getPublicDubs(nextOffset.current, sort)
      const wanted = page.filter((dub) => !blockedIds.current.has(dub.user_id ?? ''))
      nextOffset.current += wanted.length
      setDubs(currentDubs => appendUniqueDubs(currentDubs, wanted))
      setHasMore(page.length === PUBLIC_DUBS_PAGE_SIZE)
    } catch {
      onToast(t('dubs.load_more_failed'), 'error')
    } finally {
      setLoadingMore(false)
    }
  }

  const handleBlocked = (userId: string) => {
    blockedIds.current.add(userId)
    const shown = dubsRef.current
    const kept = shown.filter((dub) => dub.user_id !== userId)
    // The server now leaves these rows out, so the next page starts that much earlier.
    nextOffset.current = Math.max(0, nextOffset.current - (shown.length - kept.length))
    setDubs((items) => items.filter((dub) => dub.user_id !== userId))
    if (!kept.length && hasMore) {
      setLoading(true)
      void loadMore().finally(() => setLoading(false))
    }
    if (sharedLookup.current.dub?.user_id === userId) {
      sharedLookup.current = { done: true }
      handleOpenChange(null)
    }
    // Their comment may be the one shown under someone else's dub.
    for (const { project_id: id } of kept.filter((dub) => dub.top_comment?.user_id === userId)) {
      getPublicDub(id)
        .then((fresh) => setDubs((items) => items.map((item) => item.project_id === id ? fresh : item)))
        .catch(() => {})
    }
  }

  const changeSort = (next: DubSort) => {
    if (next === sort) return
    setLoading(true)
    setDubs([])
    setSort(next)
  }

  const handleOpenChange = (projectId: string | null) => {
    window.history.replaceState({}, '', projectId ? `/dublajlar?dub=${encodeURIComponent(projectId)}` : '/dublajlar')
  }

  return (
    <div className="py-4">
      <div className="mb-8">
        <h1 className="text-3xl font-black tracking-tight text-white sm:text-4xl">{t('dubs.title')}</h1>
        <p className="mt-3 text-zinc-400">{t('dubs.description')}</p>
        <div className="mt-5 flex gap-2" role="group" aria-label={t('dubs.sort')}>
          {SORTS.map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={sort === option}
              onClick={() => changeSort(option)}
              className={`rounded-full border px-4 py-2 text-xs font-bold transition ${sort === option ? 'border-lime/40 bg-lime/10 text-lime' : 'border-white/10 text-zinc-400 hover:text-white'}`}
            >
              {t(`dubs.sort_${option}`)}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-12">
          <div className="w-8 h-8 border-4 border-lime-400 border-t-transparent rounded-full animate-spin" />
        </div>
      ) : dubs.length > 0 ? (
        <>
        <div className="grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {dubs.map((dub) => (
            <DubCard
              key={dub.project_id}
              dub={dub}
              currentUser={currentUser}
              onToast={onToast}
              setActiveTab={setActiveTab}
              openOnMount={dub.project_id === sharedId}
              onOpenChange={handleOpenChange}
              onBlocked={handleBlocked}
            />
          ))}
        </div>
        {hasMore && (
          <div className="mt-8 flex justify-center">
            <button
              type="button"
              onClick={loadMore}
              disabled={loadingMore}
              className="rounded-xl border border-white/15 bg-white/[0.04] px-6 py-3 text-sm font-bold text-white transition hover:border-white/30 hover:bg-white/[0.08] disabled:cursor-wait disabled:opacity-60"
            >
              {loadingMore ? t('dubs.loading_more') : t('dubs.load_more')}
            </button>
          </div>
        )}
        </>
      ) : (
        <div className="rounded-3xl border border-white/10 bg-white/[0.025] px-6 py-14 text-center shadow-card">
          <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl border border-lime/20 bg-lime/10 text-lime">
            <Play className="h-6 w-6" />
          </div>
          <h2 className="mt-5 text-xl font-black text-white">
            {loadError ? t('dubs.load_error_title') : t('dubs.empty_title')}
          </h2>
          <p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-zinc-400">
            {loadError ? t('dubs.load_error_desc') : t('dubs.empty_desc')}
          </p>
          <button type="button" onClick={() => setActiveTab('play')} className="mt-6 rounded-xl bg-lime px-5 py-3 text-sm font-black text-ink transition hover:bg-[#d5ff78]">
            {t('dubs.empty_cta')}
          </button>
        </div>
      )}
    </div>
  )
}
