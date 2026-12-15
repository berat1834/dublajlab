import type { ToastKind } from './AppToast'
import { useEffect, useState } from 'react'
import {
  ArrowLeft,
  Bot,
  Play,
  Mic2,
  Scale
} from 'lucide-react'
import { fetchTemplate } from '../lib/api'
import type { VideoTemplate, Tab } from '../types'
import { VipPromo } from './VipPromo'
import { useLanguage } from '../LanguageContext'
import { useBetaAccess } from '../lib/betaAccess'
import { localizeTemplate } from '../lib/templateUtils'

interface SceneDetailProps {
  templateId: string
  onBack: () => void
  onPlay: (templateId: string, mode: 'my-voice' | 'ai-voice') => void
  onToast: (message: string, kind?: ToastKind) => void
  setActiveTab: (tab: Tab) => void
}

function thumbClass(category: string): string {
  const lower = category.toLocaleLowerCase('tr-TR')
  if (lower.includes('komedi') || lower.includes('tepki')) return 'thumb-comedy'
  if (lower.includes('dram')) return 'thumb-drama'
  if (lower.includes('bilim') || lower.includes('kurgu')) return 'thumb-scifi'
  if (lower.includes('tanıtım') || lower.includes('ürün') || lower.includes('demo')) return 'thumb-product'
  return 'thumb-default'
}

export function SceneDetail({ templateId, onBack, onPlay, onToast }: SceneDetailProps) {
  const { t, language } = useLanguage()
  const beta = useBetaAccess()
  const [template, setTemplate] = useState<VideoTemplate | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [videoError, setVideoError] = useState(false)

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    setVideoError(false)
    fetchTemplate(templateId)
      .then((data) => {
        if (active) {
          setTemplate(localizeTemplate(data, language))
          setLoading(false)
        }
      })
      .catch(() => {
        if (active) {
          setError(t('scene.load_error'))
          setLoading(false)
        }
      })
    return () => { active = false }
  }, [language, templateId, t])

  const characterCount = template?.character_count || 1;
  const playCount = template?.play_count;

  if (loading) {
    return (
      <div className="py-20 text-center text-zinc-500">
        {t('scene.loading')}
      </div>
    )
  }

  if (error || !template) {
    return (
      <div className="py-20 text-center text-red-400">
        {error || t('scene.not_found')}
        <br />
        <button onClick={onBack} className="mt-4 text-white underline">{t('scene.back')}</button>
      </div>
    )
  }

  const hasVideoUrl = Boolean(template.video_url)
  const videoSrc = template.video_url ?? undefined

  return (
    <div className="mx-auto max-w-5xl py-8 px-4">
      <button onClick={onBack} className="mb-6 flex max-w-full items-center gap-2 text-left text-sm font-bold text-zinc-400 hover:text-white transition">
        <ArrowLeft className="h-4 w-4 shrink-0" /> <span className="min-w-0 truncate">{t('scene.breadcrumb')} / <span className="text-zinc-200">{template.title}</span></span>
      </button>

      <div className="grid gap-8 lg:grid-cols-[1fr_400px]">
        {/* Left Side: Video Preview */}
        <div className="overflow-hidden rounded-2xl border border-white/10 bg-black shadow-glow-lg aspect-video flex items-center justify-center relative">
          {hasVideoUrl && !videoError ? (
            <video 
              src={videoSrc}
              controls 
              playsInline
              preload="metadata"
              onError={() => setVideoError(true)}
              className="w-full h-full object-contain bg-zinc-900" 
            />
          ) : (
            <div className={`w-full h-full absolute inset-0 ${thumbClass(template.category)} opacity-60`} />
          )}
          {(!hasVideoUrl || videoError) && (
            <div className="absolute inset-0 flex flex-col items-center justify-center z-10 p-6 text-center">
              <Play className="h-16 w-16 text-white/50 mb-4 drop-shadow-xl" />
              <h2 className="text-2xl font-bold text-white drop-shadow-md">{template.title}</h2>
              {videoError && (
                <p className="mt-2 max-w-sm text-xs text-zinc-300">{t('scene.video_error')}</p>
              )}
              <span className="mt-2 inline-block rounded-full bg-black/60 px-3 py-1 text-xs font-bold uppercase text-white backdrop-blur-md">
                {template.category}
              </span>
            </div>
          )}
        </div>

        {/* Right Side: Metadata and Actions */}
        <div className="flex flex-col gap-6">
          <div>
            <h1 className="text-3xl font-black text-white">{template.title}</h1>
            <p className="mt-2 text-sm text-zinc-400">{template.description}</p>
          </div>

          <div className={`grid ${playCount == null ? 'grid-cols-2' : 'grid-cols-3'} gap-2 rounded-xl border border-white/10 bg-white/5 p-4`}>
            <div className="flex flex-col gap-1 border-r border-white/10">
              <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">{t('scene.characters')}</span>
              <span className="text-lg font-black text-white">{characterCount}</span>
            </div>
            <div className={`flex flex-col gap-1 pl-3 ${playCount == null ? '' : 'border-r border-white/10'}`}>
              <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">{t('scene.duration')}</span>
              <span className="text-lg font-black text-white">0:{String(Math.round(template.duration_seconds)).padStart(2, '0')}</span>
            </div>
            {playCount != null && (
              <div className="flex flex-col gap-1 pl-3">
                <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">{t('scene.plays')}</span>
                <span className="text-lg font-black text-white">{playCount.toLocaleString(language === 'TR' ? 'tr-TR' : 'en-US')}</span>
              </div>
            )}
          </div>

          <div className="flex flex-col gap-3">
            <button onClick={() => onPlay(template.id, 'my-voice')} className="flex w-full items-center justify-center gap-2 rounded-xl bg-lime px-6 py-3.5 text-sm font-bold text-ink shadow-glow transition hover:bg-[#d5ff78]">
              <Mic2 className="h-4 w-4" /> {t('scene.play_solo')}
            </button>
            <button onClick={() => onPlay(template.id, 'ai-voice')} className="flex w-full items-center justify-center gap-2 rounded-xl border border-violet/40 bg-violet/15 px-6 py-3.5 text-sm font-bold text-violet transition hover:bg-violet/25">
              <Bot className="h-4 w-4" /> {t('scene.play_ai')}
            </button>
          </div>

          <button onClick={onBack} className="rounded-xl border border-white/10 px-6 py-3 text-sm font-bold text-zinc-400 hover:text-white hover:border-white/20 transition w-full">
            {t('scene.choose_another')}
          </button>

          <p className="text-[11px] leading-5 text-zinc-500">
            {t('scene.solo_hint')}
            <br />
            <span className="mt-2 block">
              <Scale className="h-3 w-3 inline mr-1" /> {template.license} · {template.source}
            </span>
          </p>
        </div>
      </div>

      <hr className="my-12 border-white/10" />

      {/* How to Play Section */}
      <div className="mb-12">
        <h3 className="text-xl font-bold text-white mb-8">{t('scene.how')}</h3>
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <span className="text-xs font-bold text-lime mb-2 block">01 / {t('scene.step_select')}</span>
            <p className="text-sm font-bold text-zinc-200 mb-1">{t('scene.step_select_title')}</p>
            <p className="text-xs text-zinc-500 leading-relaxed">{t('scene.step_select_desc')}</p>
          </div>
          <div>
            <span className="text-xs font-bold text-violet mb-2 block">02 / {t('scene.step_studio')}</span>
            <p className="text-sm font-bold text-zinc-200 mb-1">{t('scene.step_record_title')}</p>
            <p className="text-xs text-zinc-500 leading-relaxed">{t('scene.step_record_desc')}</p>
          </div>
          <div>
            <span className="text-xs font-bold text-emerald-400 mb-2 block">03 / {t('scene.step_processing')}</span>
            <p className="text-sm font-bold text-zinc-200 mb-1">{t('scene.step_mix_title')}</p>
            <p className="text-xs text-zinc-500 leading-relaxed">{t('scene.step_mix_desc')}</p>
          </div>
          <div>
            <span className="text-xs font-bold text-amber-400 mb-2 block">04 / {t('scene.step_result')}</span>
            <p className="text-sm font-bold text-zinc-200 mb-1">{t('scene.step_download_title')}</p>
            <p className="text-xs text-zinc-500 leading-relaxed">{t('scene.step_download_desc')}</p>
          </div>
        </div>
      </div>

      {/* VIP Promo Banner */}
      {!beta && (
        <VipPromo onToast={onToast} />
      )}

    </div>
  )
}
