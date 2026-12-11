// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { fetchTemplates } from './api'

async function failure(): Promise<Error> {
  try {
    await fetchTemplates()
  } catch (reason) {
    return reason as Error
  }
  throw new Error('İstek başarısız olmalıydı.')
}

describe('API error messages shown to visitors', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => vi.unstubAllGlobals())

  it('never shows developer instructions when the server is unreachable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))

    const error = await failure()

    expect(error.message).toBe('Sunucuya ulaşılamadı. İnternet bağlantını kontrol edip tekrar dene.')
    expect(error.message).not.toMatch(/localhost|backend/i)
  })

  it('uses the selected language for a server error without detail', async () => {
    localStorage.setItem('dublajlab-language', 'EN')
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('Bad gateway', { status: 502 })))

    const error = await failure()

    expect(error.message).toBe('The server could not complete the request right now. Please try again shortly.')
    expect(error.message).not.toMatch(/terminal/i)
  })

  it('still prefers the server detail when one is provided', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ detail: 'Sahne bulunamadı.' }), { status: 404 }),
    ))

    const error = await failure()

    expect(error.message).toBe('Sahne bulunamadı.')
  })
})
