// @vitest-environment jsdom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LanguageProvider } from '../LanguageContext'
import { TemplateGallery } from './TemplateGallery'

vi.mock('../lib/api', async (original) => ({
  ...(await original<typeof import('../lib/api')>()),
  fetchTemplates: vi.fn().mockResolvedValue(
    Array.from({ length: 9 }, (_, index) => ({
      id: `s${index}`, title: `Sahne ${index}`, description: '', category: 'Komedi',
      duration_seconds: 10, license: 'CC BY', source: '', video_url: null, lines: [],
    })),
  ),
}))

describe('TemplateGallery', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    ;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    window.localStorage.setItem('dublajlab-language', 'TR')
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
    window.localStorage.clear()
  })

  const render = (compact: boolean) =>
    act(async () => {
      root.render(<LanguageProvider><TemplateGallery compact={compact} onSelect={onSelect} onPlay={onPlay} /></LanguageProvider>)
    })
  const onSelect = vi.fn()
  const onPlay = vi.fn()
  const cards = () => container.querySelectorAll('article').length
  const button = (text: string) => [...container.querySelectorAll('button')].find((item) => item.textContent?.includes(text))

  it('shows a few scenes first in compact mode and all on request', async () => {
    await render(true)
    expect(cards()).toBe(6)
    await act(async () => button('Tüm sahneleri göster (9)')?.click())
    expect(cards()).toBe(9)
    await act(async () => button('Daha az göster')?.click())
    expect(cards()).toBe(6)
  })

  it('opens the preview from the picture and the studio from the button', async () => {
    await render(false)
    await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Sahne 0: Önizle"]')?.click())
    expect(onSelect).toHaveBeenCalledWith('s0')
    expect(onPlay).not.toHaveBeenCalled()
    await act(async () => button('Dublaj yap')?.click())
    expect(onPlay).toHaveBeenCalledWith('s0')
  })

  it('shows every scene on the scenes page', async () => {
    await render(false)
    expect(cards()).toBe(9)
    expect(button('Tüm sahneleri göster')).toBeUndefined()
  })
})
