import { useEffect, useMemo, useRef, useState } from 'react'
import { Clock3, Crosshair, LoaderCircle, Play, Plus, Sparkles, Trash2, X } from 'lucide-react'
import type { MutableRefObject, RefObject } from 'react'
import type { TimelineLine } from '../types'
import { useLanguage } from '../LanguageContext'
import { createInitialTimelineLines, createNextTimelineLine } from '../lib/timelineDefaults'
import { findOverlappingLineIds } from '../lib/timelineValidation'
import { AI_TIMELINE_MAX_CHARS, findInvalidAiLines } from '../lib/aiTimeline'
import { suggestTimeline } from '../lib/api'
import { moveLineTo } from '../lib/lineTiming'
import { CurrentVideoTime } from './CurrentVideoTime'

const MAX_LINES = 20
/** The server gives up after about a minute; this covers a connection that never answers. */
const AUTO_PLACE_TIMEOUT_MS = 90_000

/** The script kept by the studio while the editor is not on screen. */
export interface AiDraft {
  key: string
  lines: TimelineLine[]
}

interface AiTimelineEditorProps {
  draftKey?: string
  draftRef?: MutableRefObject<AiDraft | null>
  duration: number
  videoRef: RefObject<HTMLVideoElement | null>
  initialLines?: TimelineLine[]
  videoAvailable?: boolean
  disabled?: boolean
  /** Uploaded video id; without it "Otomatik yerleştir" is unavailable. */
  videoId?: string
  /** Speech and video analysis are available to this account. */
  smartPlacement?: boolean
  onChange: (lines: TimelineLine[], valid: boolean) => void
  onError: (message: string) => void
  onNotice?: (message: string) => void
}

/**
 * AI mode script editor: one card per line with its own start and end time,
 * so each line is voiced at that moment of the video ("Sincap: …" picks a voice per speaker).
 */
export function AiTimelineEditor({
  draftKey = '',
  draftRef,
  duration,
  videoRef,
  initialLines,
  videoAvailable = true,
  disabled = false,
  videoId,
  smartPlacement = false,
  onChange,
  onError,
  onNotice,
}: AiTimelineEditorProps) {
  const { t } = useLanguage()
  const [lines, setLines] = useState<TimelineLine[]>(() =>
    draftRef?.current?.key === draftKey ? draftRef.current.lines : initialLines?.length ? initialLines.map((line) => ({ ...line })) : createInitialTimelineLines(duration),
  )
  const overlappingLineIds = useMemo(() => findOverlappingLineIds(lines), [lines])
  const invalidLineIds = useMemo(() => findInvalidAiLines(lines, duration), [duration, lines])
  const totalChars = lines.reduce((sum, line) => sum + line.text.trim().length, 0)
  const valid = invalidLineIds.size === 0 && totalChars > 0 && totalChars <= AI_TIMELINE_MAX_CHARS

  useEffect(() => {
    if (draftRef) draftRef.current = { key: draftKey, lines }
    onChange(lines, valid)
  }, [draftKey, draftRef, lines, onChange, valid])

  const [placing, setPlacing] = useState(false)
  /** Stays next to the lines: the toast is easy to miss after a long wait. */
  const [placeResult, setPlaceResult] = useState('')
  const announce = (message: string) => {
    setPlaceResult(message)
    onNotice?.(message)
  }
  const placementRef = useRef<AbortController | null>(null)
  const stopPreviewRef = useRef<(() => void) | null>(null)
  useEffect(() => () => stopPreviewRef.current?.(), [])
  useEffect(() => () => placementRef.current?.abort(), [])
  const canAutoPlace = Boolean(videoId) && lines.every((line) => line.text.trim()) && !disabled && !placing

  const autoPlace = async () => {
    if (!videoId) return
    if (lines.some((line) => !line.text.trim())) {
      onError(t('studio.ai.auto_needs_text'))
      return
    }
    setPlacing(true)
    setPlaceResult('')
    const controller = new AbortController()
    placementRef.current = controller
    let timedOut = false
    const timer = window.setTimeout(() => {
      timedOut = true
      controller.abort()
    }, AUTO_PLACE_TIMEOUT_MS)
    try {
      const ordered = [...lines].sort((a, b) => a.start - b.start)
      const result = await suggestTimeline(videoId, ordered.map((line) => line.text.trim()), controller.signal)
      // Hazır sahnenin zamanları elle ayarlandı; uzunluğa göre yaymak onları bozar.
      const sceneIds = new Set(initialLines?.map((line) => line.id))
      if (result.method === 'estimate' && sceneIds.size && lines.every((line) => sceneIds.has(line.id))) {
        announce(t('studio.ai.auto_kept_scene'))
        return
      }
      const byId = new Map(ordered.map((line, index) => [line.id, result.slots[index]]))
      setLines((current) =>
        current.map((line) => {
          const slot = byId.get(line.id)
          return slot ? { ...line, start: slot.start, end: slot.end } : line
        }),
      )
      announce(
        result.method === 'speech'
          ? t('studio.ai.auto_done_speech')
          : result.method === 'vision'
            ? t('studio.ai.auto_done_vision')
            : t('studio.ai.auto_done_estimate'),
      )
    } catch (error) {
      if (timedOut) onError(t('studio.ai.auto_timeout'))
      else if (!controller.signal.aborted) onError(error instanceof Error ? error.message : t('studio.ai.auto_failed'))
    } finally {
      window.clearTimeout(timer)
      setPlacing(false)
    }
  }

  const updateLine = (id: string, patch: Partial<TimelineLine>) =>
    setLines((current) => current.map((line) => (line.id === id ? { ...line, ...patch } : line)))

  const addLine = () => {
    if (lines.length >= MAX_LINES) {
      onError(t('timeline.max_lines'))
      return
    }
    const nextLine = createNextTimelineLine(duration, lines, `line-${crypto.randomUUID()}`)
    if (!nextLine) {
      onError(t('timeline.no_space'))
      return
    }
    setLines((current) => [...current, nextLine])
  }

  const removeLine = (id: string) => {
    if (lines.length === 1) return
    setLines((current) => current.filter((line) => line.id !== id))
  }

  const startAtVideoTime = (line: TimelineLine) => {
    const video = videoRef.current
    if (!video) return
    updateLine(line.id, moveLineTo(line, video.currentTime, duration))
  }

  const previewLine = (line: TimelineLine) => {
    const video = videoRef.current
    if (!video) return
    // Only one line preview at a time, and pausing ends it, so the video does not
    // stop by itself later at an old line's end.
    stopPreviewRef.current?.()
    const stopAtEnd = () => {
      if (video.currentTime >= line.end - 0.05) {
        video.pause()
        cleanup()
      }
    }
    const cleanup = () => {
      video.removeEventListener('timeupdate', stopAtEnd)
      video.removeEventListener('pause', cleanup)
      if (stopPreviewRef.current === cleanup) stopPreviewRef.current = null
    }
    video.currentTime = line.start
    video.addEventListener('timeupdate', stopAtEnd)
    video.addEventListener('pause', cleanup)
    void video.play().catch(cleanup)
    stopPreviewRef.current = cleanup
  }

  return (
    <div>
      <div className="mb-3 flex items-end justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-zinc-200">{t('studio.ai.lines_title')}</p>
          <p className="mt-1 text-[11px] tabular-nums text-zinc-600">
            {t('timeline.video_duration').replace('{duration}', duration.toFixed(2))}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap justify-end gap-2">
          <button
            type="button"
            onClick={() => void autoPlace()}
            disabled={!canAutoPlace}
            title={t(smartPlacement ? 'studio.ai.auto_hint' : 'studio.ai.auto_hint_length')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-violet/40 bg-violet/10 px-3 py-2 text-xs font-semibold text-violet transition hover:bg-violet/20 disabled:opacity-40"
          >
            {placing ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            {/* Without VIP the server only spreads lines by length; the label says so,
                since phones never show the hover hint. */}
            {placing ? t('studio.ai.auto_running') : t(smartPlacement ? 'studio.ai.auto_place' : 'studio.ai.auto_place_length')}
          </button>
          {placing && (
            <button
              type="button"
              onClick={() => placementRef.current?.abort()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-400/40 px-3 py-2 text-xs font-semibold text-red-300 transition hover:bg-red-400/10"
            >
              <X className="h-3.5 w-3.5" /> {t('studio.ai.auto_cancel')}
            </button>
          )}
          <button
            type="button"
            onClick={addLine}
            disabled={disabled || placing}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-2 text-xs font-semibold text-zinc-300 transition hover:border-white/20 hover:bg-white/5 disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" /> {t('timeline.add')}
          </button>
        </div>
      </div>

      {(placing || placeResult) && (
        <p className="mb-3 rounded-lg border border-violet/25 bg-violet/[0.07] px-3 py-2 text-xs leading-5 text-zinc-300">
          {placing ? t('studio.ai.auto_wait') : placeResult}
        </p>
      )}

      <div className="space-y-3 lg:max-h-[520px] lg:overflow-y-auto lg:pr-1">
        {lines.map((line, index) => {
          const isInvalid = invalidLineIds.has(line.id)
          const number = String(index + 1)
          return (
            <article
              key={line.id}
              className={`rounded-xl border p-3 transition-all ${isInvalid ? 'border-amber-400/30 bg-amber-400/[0.035]' : 'border-violet/20 bg-violet/[0.04]'}`}
            >
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="grid h-6 w-6 place-items-center rounded-lg bg-white/5 text-[11px] font-bold text-zinc-400">
                  {number}
                </span>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    title={t('timeline.preview')}
                    aria-label={`${t('timeline.preview')} ${number}`}
                    onClick={() => previewLine(line)}
                    disabled={disabled || !videoAvailable}
                    className="rounded-md p-1.5 text-zinc-500 transition hover:bg-white/5 hover:text-white disabled:opacity-40"
                  >
                    <Play className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    title={t('timeline.delete')}
                    aria-label={`${t('timeline.delete')} ${number}`}
                    onClick={() => removeLine(line.id)}
                    disabled={disabled || lines.length === 1}
                    className="rounded-md p-1.5 text-zinc-600 transition hover:bg-red-400/10 hover:text-red-300 disabled:opacity-30"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
              <textarea
                aria-label={t('timeline.text_aria').replace('{number}', number)}
                value={line.text}
                placeholder={index === 0 ? t('studio.ai.line_placeholder_1') : t('studio.ai.line_placeholder_2')}
                maxLength={300}
                rows={2}
                disabled={disabled}
                onChange={(event) => updateLine(line.id, { text: event.target.value })}
                className={`w-full resize-none rounded-lg border bg-black/25 px-3 py-2 text-sm leading-5 text-zinc-100 outline-none placeholder:text-zinc-700 disabled:opacity-60 ${isInvalid ? 'border-amber-400/30 focus:border-amber-300/60' : 'border-white/8 focus:border-violet/50'}`}
              />
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                <label className="text-[11px] font-medium text-zinc-500">
                  <span className="mb-1 flex items-center gap-1"><Clock3 className="h-3 w-3" /> {t('timeline.start')}</span>
                  <input
                    aria-label={`${t('timeline.text_aria').replace('{number}', number)} ${t('timeline.start')}`}
                    type="number"
                    min="0"
                    max={duration}
                    step="0.1"
                    value={line.start}
                    disabled={disabled}
                    onFocus={(event) => event.currentTarget.select()}
                    onChange={(event) => updateLine(line.id, { start: Number(event.target.value) })}
                    className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm tabular-nums text-zinc-200 outline-none focus:border-violet/50"
                  />
                </label>
                <label className="text-[11px] font-medium text-zinc-500">
                  <span className="mb-1 block">{t('timeline.end')}</span>
                  <input
                    aria-label={`${t('timeline.text_aria').replace('{number}', number)} ${t('timeline.end')}`}
                    type="number"
                    min="0"
                    max={duration}
                    step="0.1"
                    value={line.end}
                    disabled={disabled}
                    onFocus={(event) => event.currentTarget.select()}
                    onChange={(event) => updateLine(line.id, { end: Number(event.target.value) })}
                    className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm tabular-nums text-zinc-200 outline-none focus:border-violet/50"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => startAtVideoTime(line)}
                  disabled={disabled || !videoAvailable}
                  title={t('studio.ai.start_here_hint')}
                  className="col-span-2 inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/10 px-3 py-2 text-[11px] font-semibold text-zinc-300 transition hover:border-violet/40 hover:bg-violet/10 disabled:opacity-40 sm:col-span-1"
                >
                  <Crosshair className="h-3.5 w-3.5" /> {t('studio.ai.start_here')} <CurrentVideoTime videoRef={videoRef} />
                </button>
              </div>
              {isInvalid && (
                <p className="mt-2 text-xs text-amber-300">
                  {!line.text.trim()
                    ? t('studio.ai.line_empty')
                    : overlappingLineIds.has(line.id)
                      ? t('timeline.overlap_line')
                      : t('timeline.invalid')}
                </p>
              )}
            </article>
          )
        })}
      </div>
      <p className={`mt-2 text-right text-xs tabular-nums ${totalChars > AI_TIMELINE_MAX_CHARS ? 'text-amber-300' : 'text-zinc-600'}`}>
        {totalChars} / {AI_TIMELINE_MAX_CHARS}
      </p>
    </div>
  )
}
