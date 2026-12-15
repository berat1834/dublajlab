import { useEffect, useMemo, useRef, useState } from 'react'
import {
  CheckCircle2,
  CircleStop,
  Clock3,
  Crosshair,
  Headphones,
  Mic,
  Play,
  Plus,
  Radio,
  RotateCcw,
  Trash2,
  WandSparkles,
} from 'lucide-react'
import type { MutableRefObject, RefObject } from 'react'
import type { TimelineLine } from '../types'
import { useLanguage } from '../LanguageContext'
import { createInitialTimelineLines, createNextTimelineLine } from '../lib/timelineDefaults'
import { fitLineTo, moveLineTo } from '../lib/lineTiming'
import { findOverlappingLineIds, latestUsableEnd } from '../lib/timelineValidation'
import { CurrentVideoTime } from './CurrentVideoTime'

const TIMELINE_DURATION_EPSILON_SECONDS = 0.001
/** Kayıt aralıktan bu kadar kısaysa altyazı sesten sonra fark edilir biçimde ekranda kalır. */
const SHORT_RECORDING_SECONDS = 0.3

interface RecordedClip {
  blob: Blob
  url: string
  durationSeconds: number
}

/** Lines and recordings kept by the studio while the recorder is not on screen. */
export interface RecorderDraft {
  key: string
  lines: TimelineLine[]
  clips: Map<string, RecordedClip>
  muteOriginalAudio: boolean
  burnSubtitles: boolean
  hasChangesSinceCompletion: boolean
}

interface TimelineRecorderProps {
  /** Identifies the project; a draft with another key is dropped. */
  draftKey?: string
  draftRef?: MutableRefObject<RecorderDraft | null>
  duration: number
  videoRef: RefObject<HTMLVideoElement | null>
  initialLines?: TimelineLine[]
  videoAvailable?: boolean
  exportUnavailableReason?: string
  disabled?: boolean
  completed?: boolean
  onRecordingStart?: () => void
  onError: (message: string) => void
  onProcess: (
    lines: TimelineLine[],
    recordings: Map<string, Blob>,
    muteOriginalAudio: boolean,
    burnSubtitles: boolean,
  ) => Promise<void>
}

function supportedMimeType() {
  const options = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4']
  return options.find((type) => MediaRecorder.isTypeSupported(type)) || ''
}

export function TimelineRecorder({
  draftKey = '',
  draftRef,
  duration,
  videoRef,
  initialLines: providedLines,
  videoAvailable = true,
  exportUnavailableReason = '',
  disabled = false,
  completed = false,
  onRecordingStart,
  onError,
  onProcess,
}: TimelineRecorderProps) {
  const { t } = useLanguage()
  const [draft] = useState(() => (draftRef?.current?.key === draftKey ? draftRef.current : null))
  const [lines, setLines] = useState(() =>
    draft
      ? draft.lines
      : providedLines?.length
        ? providedLines.map((line) => ({ ...line }))
        : createInitialTimelineLines(duration),
  )
  const [clips, setClips] = useState<Map<string, RecordedClip>>(() => draft?.clips ?? new Map())
  const [activeLineId, setActiveLineId] = useState<string | null>(null)
  const [muteOriginalAudio, setMuteOriginalAudio] = useState(draft?.muteOriginalAudio ?? true)
  const [burnSubtitles, setBurnSubtitles] = useState(draft?.burnSubtitles ?? true)
  const [hasChangesSinceCompletion, setHasChangesSinceCompletion] = useState(draft?.hasChangesSinceCompletion ?? false)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const stopTimerRef = useRef<number | null>(null)
  const recordingStartedAtRef = useRef(0)
  const previousMutedRef = useRef(false)
  const clipsRef = useRef(clips)
  const mountedRef = useRef(false)
  // True while the browser asks for the microphone; a second click then does nothing.
  const startingRef = useRef(false)
  const wasCompletedRef = useRef(completed)

  useEffect(() => {
    clipsRef.current = clips
  }, [clips])

  useEffect(() => {
    if (!draftRef) return
    const previous = draftRef.current
    if (previous && previous.key !== draftKey) {
      previous.clips.forEach((clip) => URL.revokeObjectURL(clip.url))
    }
    draftRef.current = { key: draftKey, lines, clips, muteOriginalAudio, burnSubtitles, hasChangesSinceCompletion }
  }, [burnSubtitles, clips, draftKey, draftRef, hasChangesSinceCompletion, lines, muteOriginalAudio])

  useEffect(() => {
    // Only a new export resets this; coming back to a finished project keeps later changes.
    if (completed && !wasCompletedRef.current) setHasChangesSinceCompletion(false)
    wasCompletedRef.current = completed
  }, [completed])

  useEffect(() => {
    mountedRef.current = true
    // The scene video lives in the page, not in this component.
    const video = videoRef.current
    return () => {
      mountedRef.current = false
      if (stopTimerRef.current) window.clearTimeout(stopTimerRef.current)
      if (recorderRef.current?.state === 'recording') {
        recorderRef.current.stop()
        // Switching mode mid-take must not leave the scene video silent.
        if (video) video.muted = previousMutedRef.current
      }
      streamRef.current?.getTracks().forEach((track) => track.stop())
      // With a draft the recordings live on until the project changes.
      if (!draftRef) clipsRef.current.forEach((clip) => URL.revokeObjectURL(clip.url))
    }
  }, [draftRef, videoRef])

  const completedCount = useMemo(
    () => lines.filter((line) => clips.has(line.id)).length,
    [clips, lines],
  )
  const overlappingLineIds = useMemo(() => findOverlappingLineIds(lines), [lines])
  const invalidLineIds = useMemo(
    () =>
      new Set(
        lines
          .filter(
            (line) =>
              (burnSubtitles && !line.text.trim()) ||
              line.start < 0 ||
              line.end <= line.start ||
              line.end > duration + TIMELINE_DURATION_EPSILON_SECONDS ||
              overlappingLineIds.has(line.id),
          )
          .map((line) => line.id),
      ),
    [burnSubtitles, duration, lines, overlappingLineIds],
  )
  const missingCount = lines.length - completedCount
  const hasDurationOverflow = lines.some(
    (line) => line.end > duration + TIMELINE_DURATION_EPSILON_SECONDS,
  )
  const completionPercent = Math.round((completedCount / lines.length) * 100)
  const timelineDurationError = t('timeline.duration_error')
  const completedWithoutChanges = completed && !hasChangesSinceCompletion
  const exportBlockReason = exportUnavailableReason
    ? exportUnavailableReason
    : completedWithoutChanges
      ? t('timeline.already_created')
    : disabled
      ? t('timeline.locked')
    : activeLineId
      ? t('timeline.stop_active')
      : invalidLineIds.size
        ? overlappingLineIds.size
          ? t('timeline.overlap_error')
          : hasDurationOverflow
          ? timelineDurationError
          : t('timeline.fix_lines').replace('{count}', String(invalidLineIds.size))
        : missingCount
          ? t('timeline.record_more').replace('{count}', String(missingCount))
          : ''

  const updateLine = (id: string, patch: Partial<TimelineLine>) => {
    setHasChangesSinceCompletion(true)
    setLines((current) =>
      current.map((line) => (line.id === id ? { ...line, ...patch } : line)),
    )
  }

  const formatTimelineTime = (seconds: number) => {
    const safeSeconds = Math.max(0, seconds)
    const minutes = Math.floor(safeSeconds / 60)
    const remainingSeconds = safeSeconds - minutes * 60
    return `${minutes}:${remainingSeconds.toFixed(1).padStart(4, '0')}`
  }

  const startAtVideoTime = (line: TimelineLine) => {
    const video = videoRef.current
    if (!video) return
    // Kayıt varsa aralık ondan kısa kalmaz.
    updateLine(line.id, moveLineTo(line, video.currentTime, duration, clips.get(line.id)?.durationSeconds))
  }

  const previewLine = (line: TimelineLine) => {
    const video = videoRef.current
    if (!video) return
    video.currentTime = line.start
    void video.play()
    window.setTimeout(() => {
      if (video.currentTime >= line.end - 0.1) video.pause()
    }, Math.max(0, (line.end - line.start) * 1000))
  }

  const stopRecording = () => {
    if (stopTimerRef.current) window.clearTimeout(stopTimerRef.current)
    stopTimerRef.current = null
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop()
    const video = videoRef.current
    if (video) {
      video.pause()
      video.muted = previousMutedRef.current
    }
  }

  const startRecording = async (line: TimelineLine) => {
    if (startingRef.current || recorderRef.current) return
    onError('')
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      onError(t('timeline.unsupported'))
      return
    }
    if (line.end > duration + TIMELINE_DURATION_EPSILON_SECONDS) {
      onError(timelineDurationError)
      return
    }
    if ((burnSubtitles && !line.text.trim()) || line.end <= line.start) {
      onError(t('timeline.check_line'))
      return
    }

    startingRef.current = true
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      })
      if (!mountedRef.current) {
        // The user left while the browser was asking for the microphone.
        stream.getTracks().forEach((track) => track.stop())
        return
      }
      const mimeType = supportedMimeType()
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined)
      const chunks: BlobPart[] = []
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data)
      }
      recorder.onstop = () => {
        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' })
        if (blob.size) {
          const durationSeconds = Math.max(
            0.1,
            (performance.now() - recordingStartedAtRef.current) / 1000,
          )
          const addClip = (current: Map<string, RecordedClip>) => {
            const next = new Map(current)
            const previous = next.get(line.id)
            if (previous) URL.revokeObjectURL(previous.url)
            next.set(line.id, { blob, url: URL.createObjectURL(blob), durationSeconds })
            return next
          }
          const savedDraft = draftRef?.current
          if (!mountedRef.current && savedDraft?.key === draftKey) {
            // The user left the page mid-take: keep it with the other recordings.
            draftRef!.current = { ...savedDraft, clips: addClip(savedDraft.clips), hasChangesSinceCompletion: true }
          } else if (mountedRef.current) {
            setHasChangesSinceCompletion(true)
            setClips(addClip)
          }
        }
        stream.getTracks().forEach((track) => track.stop())
        streamRef.current = null
        recorderRef.current = null
        setActiveLineId(null)
      }
      streamRef.current = stream
      recorderRef.current = recorder
      setActiveLineId(line.id)
      recordingStartedAtRef.current = performance.now()
      recorder.start(200)
      onRecordingStart?.()

      const video = videoRef.current
      if (video) {
        previousMutedRef.current = video.muted
        video.muted = true
        video.currentTime = line.start
        void video.play()
      }
      // Kayıt, kullanılabileceği son anda (sonraki replik ya da video sonu) kendiliğinden biter.
      stopTimerRef.current = window.setTimeout(
        stopRecording,
        Math.max(250, (latestUsableEnd(lines, line.id, duration) - line.start) * 1000),
      )
    } catch (error) {
      // A recorder that failed to start must not block every later take or keep the mic on.
      if (stopTimerRef.current) window.clearTimeout(stopTimerRef.current)
      stopTimerRef.current = null
      streamRef.current?.getTracks().forEach((track) => track.stop())
      streamRef.current = null
      recorderRef.current = null
      setActiveLineId(null)
      if (error instanceof DOMException && ['NotAllowedError', 'SecurityError'].includes(error.name)) {
        onError(t('timeline.permission_denied'))
      } else if (error instanceof DOMException && error.name === 'NotFoundError') {
        onError(t('timeline.no_microphone'))
      } else if (error instanceof DOMException && error.name === 'NotReadableError') {
        onError(t('timeline.microphone_busy'))
      } else {
        onError(t('timeline.microphone_error'))
      }
    } finally {
      startingRef.current = false
    }
  }

  const addLine = () => {
    if (lines.length >= 20) {
      onError(t('timeline.max_lines'))
      return
    }
    const nextLine = createNextTimelineLine(
      duration,
      lines,
      `line-${crypto.randomUUID()}`,
    )
    if (!nextLine) {
      onError(t('timeline.no_space'))
      return
    }
    setHasChangesSinceCompletion(true)
    setLines((current) => [...current, nextLine])
  }

  const removeLine = (id: string) => {
    if (lines.length === 1) return
    setHasChangesSinceCompletion(true)
    const clip = clips.get(id)
    if (clip) URL.revokeObjectURL(clip.url)
    setClips((current) => {
      const next = new Map(current)
      next.delete(id)
      return next
    })
    setLines((current) => current.filter((line) => line.id !== id))
  }

  const submit = async () => {
    if (hasDurationOverflow) {
      onError(timelineDurationError)
      return
    }
    if (invalidLineIds.size) {
      onError(overlappingLineIds.size ? t('timeline.overlap_error') : t('timeline.check_all'))
      return
    }
    if (completedCount !== lines.length) {
      onError(t('timeline.record_all'))
      return
    }
    const recordings = new Map<string, Blob>()
    clips.forEach((clip, id) => recordings.set(id, clip.blob))
    await onProcess(lines, recordings, muteOriginalAudio, burnSubtitles)
  }

  return (
    <div>
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-semibold text-zinc-100">{t('timeline.title')}</p>
          <p className="mt-1 text-xs text-zinc-500">
            {t('timeline.subtitle')}
          </p>
          <p className="mt-1 text-[11px] tabular-nums text-zinc-600">
            {t('timeline.video_duration').replace('{duration}', duration.toFixed(2))}
          </p>
        </div>
        <button
          type="button"
          onClick={addLine}
          disabled={disabled || Boolean(activeLineId)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-2 text-xs font-semibold text-zinc-300 transition hover:border-white/20 hover:bg-white/5 disabled:opacity-40"
        >
          <Plus className="h-3.5 w-3.5" /> {t('timeline.add')}
        </button>
      </div>

      <div className="mb-4 rounded-xl border border-white/8 bg-black/15 p-3">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-zinc-300">{t('timeline.progress')}</span>
          <span className="shrink-0 tabular-nums text-zinc-400">{t('timeline.completed').replace('{done}', String(completedCount)).replace('{total}', String(lines.length))}</span>
        </div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/5">
          <div
            className="h-full rounded-full bg-lime transition-all duration-300"
            style={{ width: `${completionPercent}%` }}
          />
        </div>
      </div>

      {!videoAvailable && (
        <div className="mb-4 rounded-xl border border-violet/20 bg-violet/[0.06] p-3 text-xs leading-5 text-zinc-300">
          <span className="font-bold text-violet">{t('timeline.demo_title')}</span>{' '}
          {t('timeline.demo_hint')}
        </div>
      )}

      <div className="space-y-3 lg:max-h-[590px] lg:overflow-y-auto lg:pr-1">
        {lines.map((line, index) => {
          const clip = clips.get(line.id)
          const isRecording = activeLineId === line.id
          const isInvalid = invalidLineIds.has(line.id)
          const slotDuration = Math.max(0, line.end - line.start)
          const recordingOverflows = Boolean(clip && clip.durationSeconds > slotDuration + 0.1)
          // At the end of the video, or right before the next line, the start moves back too.
          const recordingIsShort = Boolean(clip && clip.durationSeconds < slotDuration - SHORT_RECORDING_SECONDS)
          const fittedSlot = clip && (recordingOverflows || recordingIsShort)
            ? fitLineTo(lines, line.id, clip.durationSeconds, duration)
            : null
          return (
            <article
              key={line.id}
              className={`rounded-xl border p-3 transition-all ${
                isRecording
                  ? 'border-red-400/70 bg-red-400/[0.08] shadow-[0_0_0_3px_rgba(248,113,113,0.08)]'
                  : isInvalid
                    ? 'border-amber-400/30 bg-amber-400/[0.035]'
                  : clip
                    ? 'border-lime/25 bg-lime/[0.035]'
                    : 'border-white/8 bg-black/15'
              }`}
            >
              <div className="mb-2 flex items-start justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="grid h-6 w-6 place-items-center rounded-lg bg-white/5 text-[11px] font-bold text-zinc-400">
                    {index + 1}
                  </span>
                  <span className={`inline-flex min-w-0 flex-wrap items-center gap-1.5 text-[11px] font-bold leading-4 ${isRecording ? 'text-red-300' : clip ? 'text-lime' : 'text-zinc-400'}`}>
                    {isRecording ? (
                      <><Radio className="h-3.5 w-3.5 animate-pulse" /> {t('timeline.recording')}</>
                    ) : clip ? (
                      <><CheckCircle2 className="h-3.5 w-3.5" /> {t('timeline.recorded')}</>
                    ) : (
                      <><span className="h-1.5 w-1.5 rounded-full bg-zinc-600" /> {t('timeline.waiting')}</>
                    )}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    title={t('timeline.preview')}
                    onClick={() => previewLine(line)}
                    disabled={disabled || Boolean(activeLineId) || !videoAvailable}
                    className="rounded-md p-1.5 text-zinc-500 transition hover:bg-white/5 hover:text-white disabled:opacity-40"
                  >
                    <Play className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    title={t('timeline.delete')}
                    onClick={() => removeLine(line.id)}
                    disabled={disabled || Boolean(activeLineId) || lines.length === 1}
                    className="rounded-md p-1.5 text-zinc-600 transition hover:bg-red-400/10 hover:text-red-300 disabled:opacity-30"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
              <textarea
                aria-label={t('timeline.text_aria').replace('{number}', String(index + 1))}
                value={line.text}
                placeholder={(burnSubtitles
                  ? t('timeline.default_line')
                  : t('timeline.optional_line')
                ).replace('{number}', String(index + 1))}
                maxLength={300}
                rows={2}
                disabled={disabled || Boolean(activeLineId)}
                onChange={(event) => updateLine(line.id, { text: event.target.value })}
                className={`w-full resize-none rounded-lg border bg-black/25 px-3 py-2 text-sm leading-5 text-zinc-100 outline-none disabled:opacity-60 ${isInvalid ? 'border-amber-400/30 focus:border-amber-300/60' : 'border-white/8 focus:border-lime/40'}`}
              />
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                <label className="text-[11px] font-medium text-zinc-500">
                  <span className="mb-1 flex items-center gap-1"><Clock3 className="h-3 w-3" /> {t('timeline.start')}</span>
                  <input
                    aria-label={`${t('timeline.text_aria').replace('{number}', String(index + 1))} ${t('timeline.start')}`}
                    type="number"
                    min="0"
                    max={duration}
                    step="0.01"
                    value={line.start}
                    disabled={disabled || Boolean(activeLineId)}
                    onFocus={(event) => event.currentTarget.select()}
                    onChange={(event) =>
                      updateLine(line.id, { start: Number(event.target.value) })
                    }
                    className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm tabular-nums text-zinc-200 outline-none focus:border-lime/40"
                  />
                </label>
                <label className="text-[11px] font-medium text-zinc-500">
                  <span className="mb-1 block">{t('timeline.end')}</span>
                  <input
                    aria-label={`${t('timeline.text_aria').replace('{number}', String(index + 1))} ${t('timeline.end')}`}
                    type="number"
                    min="0"
                    max={duration}
                    step="0.01"
                    value={line.end}
                    disabled={disabled || Boolean(activeLineId)}
                    onFocus={(event) => event.currentTarget.select()}
                    onChange={(event) =>
                      updateLine(line.id, { end: Number(event.target.value) })
                    }
                    className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm tabular-nums text-zinc-200 outline-none focus:border-lime/40"
                  />
                </label>
                <span className="col-span-2 rounded-lg bg-white/[0.03] px-3 py-2 text-center text-[11px] tabular-nums text-zinc-500 sm:col-span-1">
                  {Math.max(0, line.end - line.start).toFixed(1)} {t('upload.seconds')}
                </span>
              </div>
              <button
                type="button"
                onClick={() => startAtVideoTime(line)}
                disabled={disabled || Boolean(activeLineId) || !videoAvailable}
                title={t('studio.ai.start_here_hint')}
                className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-white/10 px-3 py-2 text-[11px] font-semibold text-zinc-300 transition hover:border-lime/40 hover:bg-lime/10 disabled:opacity-40 sm:w-auto"
              >
                <Crosshair className="h-3.5 w-3.5" /> {t('studio.ai.start_here')} <CurrentVideoTime videoRef={videoRef} />
              </button>

              {isInvalid && (
                <p className="mt-2 text-xs text-amber-300">
                  {overlappingLineIds.has(line.id)
                    ? t('timeline.overlap_line')
                    : t('timeline.invalid')}
                </p>
              )}

              <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
                <button
                  type="button"
                  onClick={() => (isRecording ? stopRecording() : void startRecording(line))}
                  disabled={disabled || (Boolean(activeLineId) && !isRecording)}
                  className={`inline-flex shrink-0 items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-bold transition disabled:opacity-40 ${
                    isRecording
                      ? 'bg-red-400 text-red-950 hover:bg-red-300'
                      : clip
                        ? 'border border-white/10 bg-white/5 text-zinc-200 hover:bg-white/10'
                        : 'bg-violet text-white hover:bg-violet/90'
                  }`}
                >
                  {isRecording ? (
                    <><CircleStop className="h-4 w-4" /> {t('timeline.stop')}</>
                  ) : clip ? (
                    <><RotateCcw className="h-3.5 w-3.5" /> {t('timeline.rerecord')}</>
                  ) : (
                    <><Mic className="h-4 w-4" /> {t('timeline.start_recording')}</>
                  )}
                </button>
                {clip && (
                  <div className="w-full min-w-0 flex-1 rounded-lg border border-lime/15 bg-black/20 px-2 py-2">
                    <div className="mb-1.5 flex min-w-0 items-center gap-1.5 text-[11px] font-semibold text-lime">
                      <Clock3 className="h-3.5 w-3.5 shrink-0" />
                      <span className="min-w-0 break-words">
                        {t('timeline.recorded_range')
                          .replace('{start}', formatTimelineTime(line.start))
                          .replace('{end}', formatTimelineTime(line.end))}
                      </span>
                    </div>
                    <div className="flex min-w-0 items-center gap-2">
                      <Headphones className="h-3.5 w-3.5 shrink-0 text-lime" />
                      <audio className="h-8 min-w-0 max-w-full flex-1" src={clip.url} controls />
                    </div>
                    <p className={`mt-2 text-[11px] ${recordingOverflows ? 'text-amber-300' : 'text-zinc-500'}`}>
                      {t('timeline.recording_duration')
                        .replace('{duration}', clip.durationSeconds.toFixed(1))
                        .replace('{slot}', slotDuration.toFixed(1))}
                    </p>
                    {(recordingOverflows || (recordingIsShort && fittedSlot)) && (
                      <div className="mt-2 rounded-lg border border-amber-400/20 bg-amber-400/[0.06] p-2 text-[11px] leading-4 text-amber-200">
                        <p>{recordingIsShort ? t('timeline.recording_short') : fittedSlot ? t('timeline.recording_can_fit') : t('timeline.recording_will_trim')}</p>
                        {fittedSlot && (
                          <button
                            type="button"
                            className="mt-2 rounded-md bg-amber-300 px-2.5 py-1.5 font-bold text-amber-950"
                            onClick={() => updateLine(line.id, fittedSlot)}
                          >
                            {t('timeline.fit_recording')}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}
                {isRecording && (
                  <span className="flex items-center gap-2 text-xs font-semibold text-red-300">
                    <span className="h-2 w-2 animate-pulse rounded-full bg-red-400" /> {t('timeline.record_until_stop')}
                  </span>
                )}
              </div>
            </article>
          )
        })}
      </div>

      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-white/8 bg-white/[0.025] p-3 text-xs text-zinc-300">
          <input
            type="checkbox"
            checked={muteOriginalAudio}
            onChange={(event) => {
              setMuteOriginalAudio(event.target.checked)
              setHasChangesSinceCompletion(true)
            }}
            disabled={disabled}
            className="accent-lime"
          />
          {t('timeline.mute')}
        </label>
        <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-white/8 bg-white/[0.025] p-3 text-xs text-zinc-300">
          <input
            type="checkbox"
            checked={burnSubtitles}
            onChange={(event) => {
              setBurnSubtitles(event.target.checked)
              setHasChangesSinceCompletion(true)
            }}
            disabled={disabled}
            className="accent-lime"
          />
          {t('timeline.subtitles')}
        </label>
      </div>

      <button
        type="button"
        onClick={() => void submit()}
        disabled={completedWithoutChanges || disabled || Boolean(activeLineId) || Boolean(invalidLineIds.size) || Boolean(missingCount) || Boolean(exportUnavailableReason)}
        className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-lime px-5 py-3.5 text-sm font-extrabold text-ink shadow-glow transition hover:bg-[#d5ff78] disabled:cursor-not-allowed disabled:bg-zinc-800 disabled:text-zinc-600 disabled:shadow-none"
      >
        <WandSparkles className="h-5 w-5" /> {t('timeline.create')}
      </button>
      {exportBlockReason ? (
        <p className="mt-2 break-words text-center text-xs leading-5 text-zinc-400">{exportBlockReason}</p>
      ) : (
        <p className="mt-2 flex items-center justify-center gap-1.5 text-center text-xs text-lime">
          <CheckCircle2 className="h-3.5 w-3.5" /> {t('timeline.ready')}
        </p>
      )}
    </div>
  )
}
