import { useEffect, useRef, useState } from 'react'
import type { VideoTemplate } from '../types'
import { ThumbIcon, templatePosterUrl } from '../lib/templateUtils'

// Aynı anda yalnızca bir önizleme oynar; yenisi başlayınca öncekini durdurur.
let activeVideo: HTMLVideoElement | null = null

function prefersReducedMotion() {
  return typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
}

function hasNoHover() {
  return typeof window !== 'undefined' && Boolean(window.matchMedia?.('(hover: none)').matches)
}

/**
 * Sahne kartının görseli: kapak karesi + sessiz, döngülü video önizlemesi.
 * Masaüstünde fare kartın üstündeyken, dokunmatik cihazlarda kart ekranın ortasındayken oynar.
 * `preload="none"` ile video yalnızca oynatılacağı an indirilir; "hareketi azalt" açıksa hiç oynamaz.
 */
export function TemplateCardMedia({ template }: { template: Pick<VideoTemplate, 'video_url' | 'category'> }) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [playing, setPlaying] = useState(false)
  const [posterFailed, setPosterFailed] = useState(false)
  const poster = templatePosterUrl(template)

  const play = () => {
    const video = videoRef.current
    if (!video || prefersReducedMotion()) return
    if (activeVideo && activeVideo !== video) activeVideo.pause()
    activeVideo = video
    void video.play().catch(() => undefined)
  }

  const stop = () => {
    videoRef.current?.pause()
  }

  useEffect(() => {
    const video = videoRef.current
    if (!video || !hasNoHover() || typeof IntersectionObserver === 'undefined') return
    // Dokunmatik cihazlarda ekranın orta bandına giren kart oynar.
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) play()
        else video.pause()
      },
      { rootMargin: '-35% 0px -35% 0px', threshold: 0.01 },
    )
    observer.observe(video)
    return () => {
      observer.disconnect()
      video.pause()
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
