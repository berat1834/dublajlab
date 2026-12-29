/* eslint-disable react-refresh/only-export-components */
import {
  Clapperboard,
  Laugh,
  Presentation,
  Rocket,
  Theater,
} from 'lucide-react'
import type { TimelineLine, VideoTemplate } from '../types'

const ENGLISH_TEMPLATES: Record<string, { title: string; category: string; description: string; lines: string[] }> = {
  'kmd-kayinpeder': {
    title: 'Meeting Her Father', category: 'Comedy',
    description: 'The boyfriend is at the door and her father is not smiling.',
    lines: ['Who are you?', 'I am a friend of hers, sir.', 'Is that bottle for me, then?', 'It is for you, sir.', 'Shoes off, then come in.'],
  },
  'kmd-telefon-sifresi': {
    title: 'The Phone Password', category: 'Comedy',
    description: 'Her father has the phone and the boyfriend starts to sweat.',
    lines: ['What is the password?', 'Tell me right now.', 'Password? What password?', 'I forgot it, I swear!', 'So who is Honey?', 'That is my mother, sir!', 'We can call her!'],
  },
  'kmd-ofis-dedikodusu': {
    title: 'Office Gossip', category: 'Comedy',
    description: 'The boss gave someone a raise. But who?',
    lines: ['The boss gave a raise!', 'Who got it?', 'He did, of course!', 'Then I quit.', 'Wait for payday first.'],
  },
  'kmd-aci-tursu': {
    title: 'The Hot Pickle', category: 'Comedy',
    description: 'Her father tries a pickle and is too proud to complain.',
    lines: ['Did you make this pickle?', 'Yes, do you like it?', 'It is good.', 'It has ten hot peppers.', 'Are you well? You are red.', 'Fine. Water.'],
  },
  'kmd-kira-gunu': {
    title: 'Rent Day', category: 'Comedy',
    description: 'Two flatmates, unpaid rent and one big misunderstanding.',
    lines: ['Rent paid?', 'What rent?', 'The rent! It is three months!', 'I thought it was your flat.', 'I thought it was yours!', 'Let us leave.'],
  },
  'kmd-musteri-hizmetleri': {
    title: 'Customer Service', category: 'Comedy',
    description: 'A man on hold for three hours finally loses it.',
    lines: ['Three hours I have waited!', 'And you say press one again!', 'I want a human voice!', 'Please, just one human!', 'This call is being recorded.'],
  },
  'kmd-kirilan-kupa': {
    title: 'The Broken Trophy', category: 'Comedy',
    description: 'A midnight confession: the trophy is now in two pieces.',
    lines: ['I have to tell you something.', 'Your cup broke.', 'But how?', 'It fell by itself, I swear.', 'Maybe I threw it.', 'It was grandpa’s!', 'We can glue it.'],
  },
  'kmd-kotu-tavsiye': {
    title: 'Terrible Advice', category: 'Comedy',
    description: 'That friend with an answer for everything is at it again.',
    lines: ['Look, I have three tips.', 'One: Never think!', 'Two: If you think, go to sleep!', 'Three: I forgot, but it was big!', 'Come on, trust me, order the tea!'],
  },
  'kmd-saka-yaptim': {
    title: 'Just Kidding', category: 'Comedy',
    description: 'Her father bursts out laughing. The boyfriend is not so sure.',
    lines: ['Scared? I was joking!', 'You should see your face!', 'You are so funny, sir!', 'I am never coming back.'],
  },
  'kmd-zam-gorusmesi': {
    title: 'Asking for a Raise', category: 'Comedy',
    description: 'He wants a raise, but the boss has a very different solution.',
    lines: ['No raise for three years, boss.', 'What raise?', 'My raise! I cannot pay the rent.', 'Then skip the flat.', 'And where do I sleep?', 'Here. You never leave.'],
  },
  'kmd-bitmeyen-tokalasma': {
    title: 'The Endless Handshake', category: 'Comedy',
    description: 'Shaking hands is easy. Getting your hand back is not.',
    lines: ['So we have a deal. Give me your hand!', 'Congratulations.', 'Let go of my hand.', 'Not until I get my raise!', 'My hand is numb.', 'Done deal, done!'],
  },
  'kmd-sir-tutamayan': {
    title: 'Bad at Secrets', category: 'Comedy',
    description: 'She spread the secret before she even heard it.',
    lines: ['I will tell you a secret.', 'Go on, I tell nobody.', 'Everybody knows, I told them.', 'I put it in the group too.', 'But I have not told you yet!'],
  },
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
    lines: template.lines.map((line, index) => {
      const text = translation.lines[index] || line.text
      const prefix = line.ai_text?.match(AI_PREFIX)?.[0]
      return { ...line, text, ai_text: prefix ? `${prefix}${text}` : null }
    }),
  }
}

/** "[sinirli] Kayınpeder: " — mood and character name in front of an AI line. */
const AI_PREFIX = /^(?:\[[^\]]+\]\s*)?(?:[^\s:]+(?: [^\s:]+)?:\s+)?/

/** Scene lines for the AI editor: every character speaks with an own voice and mood. */
export function aiSceneLines(template: VideoTemplate | null): TimelineLine[] | undefined {
  return template?.lines.map(({ id, start, end, text, ai_text }) => ({ id, start, end, text: ai_text || text }))
}

/** Hazır sahne videosunun yanındaki kapak karesi (`/templates/<id>.jpg`); yoksa null. */
export function templatePosterUrl(template: Pick<VideoTemplate, 'video_url'>): string | null {
  const url = template.video_url
  if (!url || !url.startsWith('/templates/') || !url.endsWith('.mp4')) return null
  return url.replace(/\.mp4$/, '.jpg')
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
