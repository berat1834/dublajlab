// @vitest-environment jsdom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { LanguageProvider } from '../LanguageContext'
import { AiResultReport } from './AiResultReport'

const api = vi.hoisted(() => ({ reportAiResult: vi.fn() }))
vi.mock('../lib/api', () => api)

let container: HTMLDivElement
let root: Root
const onToast = vi.fn()
const click = (label: string) => act(async () => {
  [...container.querySelectorAll('button')].find((item) => item.textContent?.trim() === label)?.click()
})

beforeEach(async () => {
  ;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  window.localStorage.setItem('dublajlab-language', 'TR')
  onToast.mockClear()
  api.reportAiResult.mockReset()
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => root.render(<LanguageProvider><AiResultReport outputId="out-1" onToast={onToast} /></LanguageProvider>))
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
})

it('reports the AI result once and thanks the maker', async () => {
  api.reportAiResult.mockResolvedValue(undefined)
  await click('Sorunlu AI sonucunu bildir')
  await act(async () => container.querySelectorAll<HTMLInputElement>('input[type=radio]')[2].click())
  await click('Bildir')
  expect(api.reportAiResult).toHaveBeenCalledWith('out-1', { reason: 'other', details: '' })
  expect(container.textContent).toBe('Bu sonucu bildirdin, teşekkürler.')
})

it('keeps the form open when sending fails', async () => {
  api.reportAiResult.mockRejectedValue(new Error('Bugünlük bildirim sınırına ulaştın.'))
  await click('Sorunlu AI sonucunu bildir')
  await click('Bildir')
  expect(onToast).toHaveBeenCalledWith('Bugünlük bildirim sınırına ulaştın.', 'error')
  expect(container.querySelector('form')).not.toBeNull()
})
