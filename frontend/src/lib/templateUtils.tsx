/* eslint-disable react-refresh/only-export-components */
import {
  Clapperboard,
  Laugh,
  Presentation,
  Rocket,
  Theater,
} from 'lucide-react'
import type { VideoTemplate } from '../types'

const ENGLISH_TEMPLATES: Record<string, { title: string; category: string; description: string; lines: string[] }> = {
  'tos-kopruda-ayrilik': {
    title: 'Breakup on the Bridge', category: 'Drama',
    description: 'Two former lovers argue on a bridge: a quick, emotional exchange.',
    lines: ['Look Celia, listen to me.', 'You do your robots, I go to space.', 'You are scared of my robot hand, right?'],
  },
  'tos-yayin-basliyor': {
    title: 'We Are Going Live', category: 'Comedy',
    description: 'A fast scene of the crew hyping everyone up before the shoot.',
    lines: ['You are a rockstar!', 'We have ten minutes.', 'Live in one minute, go!'],
  },
  'tos-itiraf-ani': {
    title: 'The Confession', category: 'Comedy',
    description: 'An old director teaches a young man how to speak from the heart.',
    lines: ['She is your passion!', 'Be honest, but be tender.', 'Remind her what love is.'],
  },
  'tos-kalbimi-kirdin': {
    title: 'You Broke My Heart', category: 'Drama',
    description: 'A short showdown between a woman with a robot hand and her ex.',
    lines: ['You broke my heart.', 'I know.', 'You forgot me on earth.', 'I know.', 'I should crush you.'],
  },
  'tos-cikarilacak-ders': {
    title: 'A Lesson Learned', category: 'Science Fiction',
    description: 'A short, funny debrief after a chaotic shoot.',
    lines: ['You know what?', 'There is a lesson here.', 'Could have gone worse.'],
  },
}

export function localizeTemplate(template: VideoTemplate, language: 'TR' | 'EN'): VideoTemplate {
  if (language === 'TR') return template
  const translation = ENGLISH_TEMPLATES[template.id]
  if (!translation) return template
  return {
    ...template,
    title: translation.title,
    category: translation.category,
    description: translation.description,
    lines: template.lines.map((line, index) => ({
      ...line,
      text: translation.lines[index] || line.text,
    })),
  }
}

/** Hazır sahne videosunun yanındaki kapak karesi (`/templates/<id>.jpg`); yoksa null. */
export function templatePosterUrl(template: Pick<VideoTemplate, 'video_url'>): string | null {
  const url = template.video_url
  if (!url || !url.startsWith('/templates/') || !url.endsWith('.mp4')) return null
  return url.replace(/\.mp4$/, '.jpg')
}

/** Kartın kapak görseli; yüklenemezse altta kategori degradesi görünmeye devam eder. */
export function TemplatePoster({ template }: { template: Pick<VideoTemplate, 'video_url' | 'title'> }) {
  const poster = templatePosterUrl(template)
  if (!poster) return null
  return (
    <img
      src={poster}
      alt=""
      aria-hidden="true"
      loading="lazy"
      className="absolute inset-0 h-full w-full object-cover"
      onError={(event) => { event.currentTarget.style.display = 'none' }}
    />
  )
}

/** Map category names to a CSS class for the placeholder thumbnail gradient. */
export function thumbClass(category: string): string {
  const lower = category.toLocaleLowerCase('tr-TR')
  if (lower.includes('komedi') || lower.includes('tepki') || lower.includes('comedy')) return 'thumb-comedy'
  if (lower.includes('dram')) return 'thumb-drama'
  if (lower.includes('bilim') || lower.includes('kurgu') || lower.includes('science')) return 'thumb-scifi'
  if (lower.includes('tanıtım') || lower.includes('ürün') || lower.includes('demo') || lower.includes('presentation')) return 'thumb-product'
  return 'thumb-default'
}

/** Map category to a decorative icon rendered on the placeholder thumbnail. */
export function ThumbIcon({ category }: { category: string }) {
  const lower = category.toLocaleLowerCase('tr-TR')
  const cls = 'h-8 w-8 drop-shadow-lg'
  if (lower.includes('komedi') || lower.includes('tepki') || lower.includes('comedy')) return <Laugh className={cls} />
  if (lower.includes('dram')) return <Theater className={cls} />
  if (lower.includes('bilim') || lower.includes('kurgu') || lower.includes('science')) return <Rocket className={cls} />
  if (lower.includes('tanıtım') || lower.includes('ürün') || lower.includes('demo') || lower.includes('presentation')) return <Presentation className={cls} />
  return <Clapperboard className={cls} />
}

/** Assign a simple difficulty label based on line count and duration. */
export function difficulty(template: VideoTemplate): { label: string; color: string } {
  if (template.lines.length <= 2 && template.duration_seconds <= 8) {
    return { label: 'Kolay', color: 'text-emerald-400 bg-emerald-400/10 border-emerald-400/20' }
  }
  return { label: 'Orta', color: 'text-amber-300 bg-amber-300/10 border-amber-300/20' }
}
