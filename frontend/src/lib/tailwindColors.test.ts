import { expect, it } from 'vitest'
import config from '../../tailwind.config'

const colors = config.theme.extend.colors as Record<string, string | Record<string, string>>
const sources = Object.values(
  import.meta.glob('../**/*.tsx', { query: '?raw', import: 'default', eager: true }),
) as string[]

// Ayarda adı geçen bir rengin eksik tonu hata vermez, yalnızca hiç boyanmaz.
it('every shade used of a customised colour is defined', () => {
  const names = Object.keys(colors).filter((name) => !name.includes('-')).join('|')
  const used = new Set(sources.flatMap((text) =>
    [...text.matchAll(new RegExp(`-(${names})-(\\d{2,3})\\b`, 'g'))].map((match) => `${match[1]}-${match[2]}`)))
  const missing = [...used].filter((shade) => {
    const [name, tone] = shade.split('-')
    const color = colors[name]
    return typeof color === 'string' || !(tone in color)
  })
  expect(used.size).toBeGreaterThan(5)
  expect(missing).toEqual([])
})
