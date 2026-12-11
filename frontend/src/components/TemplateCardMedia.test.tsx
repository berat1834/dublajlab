// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { TemplateCardMedia } from './TemplateCardMedia'

const template = { video_url: '/templates/tos-kopruda-ayrilik.mp4', category: 'Dram' }

function mockMatchMedia(matches: Record<string, boolean>) {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: Boolean(matches[query]), addEventListener() {}, removeEventListener() {} }))
}

// React, onPointerEnter/Leave olaylarını pointerover/pointerout üzerinden üretir.
function pointer(target: Element, type: 'pointerover' | 'pointerout') {
  const event = new MouseEvent(type, { bubbles: true, relatedTarget: document.body })
  Object.defineProperty(event, 'pointerType', { value: 'mouse' })
  target.dispatchEvent(event)
}

describe('TemplateCardMedia', () => {
  let container: HTMLDivElement
  let root: Root
  let play: ReturnType<typeof vi.fn<() => Promise<void>>>
  let pause: ReturnType<typeof vi.fn<() => void>>

  beforeEach(() => {
    ;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    play = vi.fn<() => Promise<void>>().mockResolvedValue(undefined)
    pause = vi.fn<() => void>()
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(play)
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(pause)
    mockMatchMedia({})
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  const renderMedia = async (value: Parameters<typeof TemplateCardMedia>[0]['template']) => {
    await act(async () => root.render(<TemplateCardMedia template={value} />))
  }

  it('shows the poster and does not download the video up front', async () => {
    await renderMedia(template)
    expect(container.querySelector('img')?.getAttribute('src')).toBe('/templates/tos-kopruda-ayrilik.jpg')
    expect(container.querySelector('video')?.getAttribute('preload')).toBe('none')
    expect(play).not.toHaveBeenCalled()
  })

  it('plays muted on mouse hover and pauses when the mouse leaves', async () => {
    await renderMedia(template)
    const area = container.firstElementChild as HTMLElement
    await act(async () => pointer(area, 'pointerover'))
    expect(play).toHaveBeenCalledTimes(1)
    expect(container.querySelector('video')?.muted).toBe(true)
    await act(async () => pointer(area, 'pointerout'))
    expect(pause).toHaveBeenCalled()
  })

  it('never plays when the user prefers reduced motion', async () => {
    mockMatchMedia({ '(prefers-reduced-motion: reduce)': true })
    await renderMedia(template)
    await act(async () => pointer(container.firstElementChild as HTMLElement, 'pointerover'))
    expect(play).not.toHaveBeenCalled()
  })

  it('falls back to the category icon when there is no clip', async () => {
    await renderMedia({ video_url: null, category: 'Komedi' })
    expect(container.querySelector('video')).toBeNull()
    expect(container.querySelector('svg')).not.toBeNull()
  })
})
