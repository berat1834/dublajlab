import { describe, expect, it } from 'vitest'
import type { VideoTemplate } from '../types'
import { aiSceneLines, localizeTemplate } from './templateUtils'

const scene = {
  id: 'kmd-musteri-hizmetleri', title: '', category: '', description: '', duration_seconds: 19,
  video_url: null, license: '', source: '',
  lines: [
    { id: 'a', start: 0, end: 1, text: 'Merhaba!', ai_text: '[sinirli] Müşteri: Merhaba!' },
    { id: 'b', start: 1, end: 2, text: 'Evet.', ai_text: 'Kadın Temsilci: Evet.' },
    { id: 'c', start: 2, end: 3, text: 'Bir: Dur.' },
  ],
} as VideoTemplate

describe('aiSceneLines', () => {
  it('uses the character and mood version of a line when there is one', () => {
    expect(aiSceneLines(scene)).toEqual([
      { id: 'a', start: 0, end: 1, text: '[sinirli] Müşteri: Merhaba!' },
      { id: 'b', start: 1, end: 2, text: 'Kadın Temsilci: Evet.' },
      { id: 'c', start: 2, end: 3, text: 'Bir: Dur.' },
    ])
    expect(aiSceneLines(null)).toBeUndefined()
  })

  it('keeps character and mood in front of the English text', () => {
    expect(aiSceneLines(localizeTemplate(scene, 'EN'))?.map((line) => line.text)).toEqual([
      '[sinirli] Müşteri: Three hours I have waited!',
      'Kadın Temsilci: And you say press one again!',
      'I want a human voice!',
    ])
  })
})
