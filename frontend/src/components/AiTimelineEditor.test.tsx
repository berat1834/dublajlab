// @vitest-environment jsdom

import { act, createRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LanguageProvider } from '../LanguageContext'
import type { TimelineLine } from '../types'
import { findInvalidAiLines } from '../lib/aiTimeline'
import * as api from '../lib/api'
import { AiTimelineEditor } from './AiTimelineEditor'

function setTextareaValue(element: HTMLTextAreaElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set
  setter?.call(element, value)
  element.dispatchEvent(new Event('input', { bubbles: true }))
}

describe('findInvalidAiLines', () => {
  const line = (id: string, start: number, end: number, text = 'Sincap: Selam!'): TimelineLine => ({ id, start, end, text })

  it('flags empty, overlapping and out-of-range lines', () => {
    const invalid = findInvalidAiLines(
      [line('ok', 0, 2), line('empty', 2, 3, '  '), line('a', 4, 6), line('b', 5, 7), line('late', 7, 12)],
      10,
    )
    expect([...invalid].sort()).toEqual(['a', 'b', 'empty', 'late'])
  })
})

describe('AiTimelineEditor', () => {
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

  it('adds timed lines, starts a line at the video time and reports validity', async () => {
    const videoRef = createRef<HTMLVideoElement>() as { current: HTMLVideoElement | null }
    videoRef.current = { currentTime: 7.34 } as HTMLVideoElement
    const onChange = vi.fn()

    await act(async () => {
      root.render(
        <LanguageProvider>
          <AiTimelineEditor duration={18} videoRef={videoRef} onChange={onChange} onError={vi.fn()} />
        </LanguageProvider>,
      )
    })
    expect(onChange).toHaveBeenLastCalledWith([{ id: 'line-1', start: 0, end: 3, text: '' }], false)

    const addButton = [...container.querySelectorAll('button')].find((button) => button.textContent?.includes('Replik ekle'))
    await act(async () => addButton?.click())
    const textareas = container.querySelectorAll('textarea')
    expect(textareas).toHaveLength(2)

    await act(async () => {
      setTextareaValue(textareas[0], 'Sincap: Bugün bu kelebek benim!')
      setTextareaValue(textareas[1], 'Tavşan: Ne yapıyorsunuz siz?!')
    })
    const startHere = [...container.querySelectorAll('button')].filter((button) => button.textContent?.includes('Videonun durduğu saniyeden başlat'))
    await act(async () => startHere[1].click())

    const [lines, valid] = onChange.mock.calls[onChange.mock.calls.length - 1]
    expect(valid).toBe(true)
    expect(lines[1]).toMatchObject({ start: 7.34, end: 10.34, text: 'Tavşan: Ne yapıyorsunuz siz?!' })
  })
})

describe('AiTimelineEditor auto placement', () => {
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
    vi.unstubAllGlobals()
  })

  it('applies the suggested slots and announces the method', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ method: 'speech', slots: [{ start: 2, end: 4 }, { start: 15, end: 17.5 }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    vi.stubGlobal('fetch', fetchMock)
    const onChange = vi.fn()
    const onNotice = vi.fn()

    await act(async () => {
      root.render(
        <LanguageProvider>
          <AiTimelineEditor
            duration={18}
            videoRef={createRef<HTMLVideoElement>()}
            videoId="video-1"
            initialLines={[
              { id: 'a', start: 0, end: 3, text: 'Sincap: Bugün bu kelebek benim!' },
              { id: 'b', start: 3, end: 6, text: 'Tavşan: Ne yapıyorsunuz siz?!' },
            ]}
            onChange={onChange}
            onError={vi.fn()}
            onNotice={onNotice}
          />
        </LanguageProvider>,
      )
    })
    const autoButton = [...container.querySelectorAll('button')].find((button) => button.textContent?.includes('Otomatik yerleştir'))
    await act(async () => autoButton?.click())

    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string)
    expect(body).toEqual({ video_id: 'video-1', lines: ['Sincap: Bugün bu kelebek benim!', 'Tavşan: Ne yapıyorsunuz siz?!'] })
    const [lines, valid] = onChange.mock.calls[onChange.mock.calls.length - 1]
    expect(valid).toBe(true)
    expect(lines.map((line: TimelineLine) => [line.start, line.end])).toEqual([[2, 4], [15, 17.5]])
    expect(onNotice).toHaveBeenCalledWith('Replikler videodaki konuşmalara yerleştirildi.')
  })

  it.each(['cancel', 'timeout'])('leaves the times unchanged on %s and can be used again', async (reason) => {
    vi.useFakeTimers()
    try {
      vi.stubGlobal('fetch', vi.fn((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
      })))
      const onChange = vi.fn()
      const onError = vi.fn()
      await act(async () => {
        root.render(
          <LanguageProvider>
            <AiTimelineEditor
              duration={18}
              videoRef={createRef<HTMLVideoElement>()}
              videoId="video-1"
              initialLines={[{ id: 'a', start: 0, end: 3, text: 'Oo, kuşlara bak!' }]}
              onChange={onChange}
              onError={onError}
            />
          </LanguageProvider>,
        )
      })
      const find = (label: string) => [...container.querySelectorAll('button')].find((button) => button.textContent?.includes(label))
      expect(find('İptal')).toBeUndefined()
      await act(async () => find('Otomatik yerleştir')?.click())
      expect(find('Yerleştiriliyor')).toBeDefined()

      await act(async () => {
        if (reason === 'cancel') find('İptal')?.click()
        else await vi.advanceTimersByTimeAsync(90_000)
      })

      expect(find('Otomatik yerleştir')?.disabled).toBe(false)
      expect(find('İptal')).toBeUndefined()
      expect(onChange.mock.calls[onChange.mock.calls.length - 1][0][0]).toMatchObject({ start: 0, end: 3 })
      if (reason === 'cancel') expect(onError).not.toHaveBeenCalled()
      else expect(onError).toHaveBeenCalledWith(expect.stringContaining('çok uzun sürdü'))
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps the times of a ready-made scene when the video could not be analysed', async () => {
    vi.spyOn(api, 'suggestTimeline').mockResolvedValue({ method: 'estimate', slots: [{ start: 4, end: 5 }] })
    const onChange = vi.fn()
    const onNotice = vi.fn()
    await act(async () => {
      root.render(
        <LanguageProvider>
          <AiTimelineEditor duration={10} videoRef={createRef<HTMLVideoElement>()} videoId="v1"
            initialLines={[{ id: 'scene-1', start: 0.2, end: 1.8, text: 'Sen kimsin?' }]}
            onChange={onChange} onError={vi.fn()} onNotice={onNotice} />
        </LanguageProvider>,
      )
    })
    const place = [...container.querySelectorAll('button')].find((button) => button.textContent?.includes('Otomatik yerleştir'))
    await act(async () => place?.click())
    expect(onNotice).toHaveBeenCalledWith(expect.stringContaining('hazır zamanları korundu'))
    expect(container.textContent).toContain('hazır zamanları korundu')
    expect(onChange.mock.lastCall?.[0][0]).toMatchObject({ start: 0.2, end: 1.8 })
  })
})
