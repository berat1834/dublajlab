// @vitest-environment jsdom

import { act, createRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LanguageProvider } from '../LanguageContext'
import type { TimelineLine } from '../types'
import { findInvalidAiLines } from '../lib/aiTimeline'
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
    const startHere = [...container.querySelectorAll('button')].filter((button) => button.textContent?.includes('Şu anki an'))
    await act(async () => startHere[1].click())

    const [lines, valid] = onChange.mock.calls[onChange.mock.calls.length - 1]
    expect(valid).toBe(true)
    expect(lines[1]).toMatchObject({ start: 7.34, end: 10.34, text: 'Tavşan: Ne yapıyorsunuz siz?!' })
  })
})
