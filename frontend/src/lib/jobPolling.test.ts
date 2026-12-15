// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'

import { waitForJobCompletion } from './api'

function jobResponse(status: string) {
  return new Response(
    JSON.stringify({ job_id: 'j1', status, progress: status === 'completed' ? 100 : 40, message: '' }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  )
}

describe('waiting for a dub', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('keeps waiting through a short connection drop', async () => {
    vi.useFakeTimers()
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jobResponse('processing'))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(jobResponse('completed'))
    vi.stubGlobal('fetch', fetchMock)

    const result = waitForJobCompletion('j1', () => {}, new AbortController().signal)
    await vi.runAllTimersAsync()

    await expect(result).resolves.toMatchObject({ status: 'completed' })
    expect(fetchMock).toHaveBeenCalledTimes(4)
  })

  it('gives up when the server stays unreachable', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))

    const result = waitForJobCompletion('j1', () => {}, new AbortController().signal)
    const settled = expect(result).rejects.toThrow('Sunucuya ulaşılamadı')
    await vi.runAllTimersAsync()

    await settled
  })
})
