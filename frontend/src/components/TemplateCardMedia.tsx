import { useEffect, useRef, useState } from 'react'
import type { VideoTemplate } from '../types'
import { ThumbIcon, templatePosterUrl } from '../lib/templateUtils'

// Aynı anda yalnızca bir önizleme oynar; yenisi başlayınca öncekini durdurur.
let activeVideo: HTMLVideoElement | null = null

function prefersReducedMotion() {
  return typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
}

function savesData() {
  return typeof navigator !== 'undefined'
    && Boolean((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData)
}

/**
 * Sahne kartının görseli: kapak karesi + sessiz, döngülü video önizlemesi.
 * Önizleme yalnızca masaüstünde, fare kartın üstündeyken oynar. Telefonda kaydırırken
 * video indirilmez (her sahne 1-2 MB; listeyi gezmek 20 MB'a kadar mobil veri harcıyordu);
 * videoyu görmek için karta dokunulur. `preload="none"` ile video yalnızca oynatılacağı an
 * indirilir; "hareketi azalt" ya da veri tasarrufu açıksa hiç oynamaz.
 */
export function TemplateCardMedia({ template }: { template: Pick<VideoTemplate, 'video_url' | 'category'> }) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [playing, setPlaying] = useState(false)
  const [posterFailed, setPosterFailed] = useState(false)
  const poster = templatePosterUrl(template)

  const play = () => {
    const video = videoRef.current
    if (!video || prefersReducedMotion() || savesData()) return
    if (activeVideo && activeVideo !== video) activeVideo.pause()
    activeVideo = video
    void video.play().catch(() => undefined)
  }

  const stop = () => {
    videoRef.current?.pause()
  }

  useEffect(() => {
    const video = videoRef.current
    return () => {
      video?.pause()
      if (activeVideo === video) activeVideo = null
    }
  }, [])

  if (!poster || posterFailed) {
    return (
      <div className="relative z-10 text-white/90">
        <ThumbIcon category={template.category} />
      </div>
    )
  }

  return (
    <div
      className="absolute inset-0"
      onPointerEnter={(event) => { if (event.pointerType === 'mouse') play() }}
      onPointerLeave={(event) => { if (event.pointerType === 'mouse') stop() }}
    >
      <img
        src={poster}
        alt=""
        aria-hidden="true"
        loading="lazy"
        className="absolute inset-0 h-full w-full object-cover object-[50%_25%]"
        onError={() => setPosterFailed(true)}
      />
      {template.video_url ? (
        <video
          ref={videoRef}
          data-testid="template-preview-video"
          src={template.video_url}
          poster={poster}
          muted
          loop
          playsInline
          preload="none"
          aria-hidden="true"
          tabIndex={-1}
          onPlaying={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          className={`absolute inset-0 h-full w-full object-cover object-[50%_25%] transition-opacity duration-300 ${playing ? 'opacity-100' : 'opacity-0'}`}
        />
      ) : null}
    </div>
  )
}
