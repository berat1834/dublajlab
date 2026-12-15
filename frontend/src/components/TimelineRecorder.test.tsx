// @vitest-environment jsdom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { LanguageProvider } from '../LanguageContext'
import { TimelineRecorder, type RecorderDraft } from './TimelineRecorder'

class FakeMediaRecorder {
  static isTypeSupported = () => true
  state = 'inactive'
  mimeType = 'audio/webm'
  ondataavailable: ((event: { data: Blob }) => void) | null = null
  onstop: (() => void) | null = null
  start() { this.state = 'recording' }
  stop() {
    this.state = 'inactive'
    this.ondataavailable?.({ data: new Blob(['voice']) })
    this.onstop?.()
  }
}

let container: HTMLDivElement
let root: Root
let now = 0

const button = (label: string) =>
  [...container.querySelectorAll('button')].find((item) => item.textContent?.includes(label))
const times = () => [...container.querySelectorAll<HTMLInputElement>('input[type=number]')].map((input) => Number(input.value))

async function record(seconds: number) {
  await act(async () => (button('Kaydı başlat') ?? button('Yeniden kaydet'))?.click())
  now += seconds * 1000
  await act(async () => button('Kaydı durdur')?.click())
}

const video = { currentTime: 0, muted: false, play: vi.fn(), pause: vi.fn() } as unknown as HTMLVideoElement

beforeEach(async () => {
  ;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  window.localStorage.setItem('dublajlab-language', 'TR')
  vi.stubGlobal('MediaRecorder', FakeMediaRecorder)
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia: async () => ({ getTracks: () => [] }) },
  })
  URL.createObjectURL = () => 'blob:voice'
  URL.revokeObjectURL = () => undefined
  now = 0
  vi.spyOn(performance, 'now').mockImplementation(() => now)
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => {
    root.render(
      <LanguageProvider>
        <TimelineRecorder
          duration={18}
          videoRef={{ current: video }}
          initialLines={[{ id: 'a', start: 4, end: 9.5, text: 'Dalgalar çok güzel!' }]}
          onError={vi.fn()}
          onProcess={vi.fn()}
        />
      </LanguageProvider>,
    )
  })
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  window.localStorage.clear()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('shortens the slot to a recording that ends early', async () => {
  await record(2)
  await act(async () => button('Aralığı kayda göre ayarla')?.click())
  expect(times()).toEqual([4, 6])
  expect(button('Aralığı kayda göre ayarla')).toBeUndefined()
})

it('still extends the slot for a recording that is too long', async () => {
  await record(8)
  await act(async () => button('Aralığı kayda göre ayarla')?.click())
  expect(times()).toEqual([4, 12])
})

it('offers nothing when the recording already matches the slot', async () => {
  await record(5.4)
  expect(button('Aralığı kayda göre ayarla')).toBeUndefined()
})

it('moves a line to the current video second without cutting its recording', async () => {
  await record(8)
  video.currentTime = 7
  await act(async () => button('Videonun durduğu saniyeden başlat')?.click())
  expect(times()).toEqual([7, 15])
})

it('keeps recordings and edits while the recorder is off screen, but not for another project', async () => {
  const draftRef = { current: null as RecorderDraft | null }
  const show = (draftKey: string | null) =>
    act(async () => {
      root.render(
        <LanguageProvider>
          {draftKey ? (
            <TimelineRecorder
              key={draftKey}
              draftKey={draftKey}
              draftRef={draftRef}
              duration={18}
              videoRef={{ current: video }}
              initialLines={[{ id: 'a', start: 4, end: 9.5, text: 'Selam' }]}
              onError={vi.fn()}
              onProcess={vi.fn()}
            />
          ) : null}
        </LanguageProvider>,
      )
    })

  await show('video-1')
  await record(5.5)
  expect(button('Yeniden kaydet')).toBeTruthy()
  await show(null)
  await show('video-1')
  expect(button('Yeniden kaydet')).toBeTruthy()
  await show('video-2')
  expect(button('Yeniden kaydet')).toBeUndefined()
})
