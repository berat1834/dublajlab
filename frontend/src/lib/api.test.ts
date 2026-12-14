import { afterEach, describe, expect, it, vi } from 'vitest'
import { absoluteApiUrl, downloadFileUrl, processRecordings, processVideo, forgotPassword, resetPassword } from './api'

const queuedJob = {
  job_id: 'job-1',
  status: 'queued',
  progress: 0,
  message: 'Sıraya alındı.',
  output_video_id: null,
  download_url: null,
  error: null,
}

function mockAuthenticatedFetch() {
  vi.stubGlobal('localStorage', {
    getItem: vi.fn(() => 'vip-token'),
  })
  const fetchMock = vi.fn().mockResolvedValue(
    new Response(JSON.stringify(queuedJob), {
      status: 202,
      headers: { 'Content-Type': 'application/json' },
    }),
  )
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('lip-sync API payloads', () => {
  it('sends lip-sync and auth with an AI job', async () => {
    const fetchMock = mockAuthenticatedFetch()

    await processVideo({
      video_id: 'video-1',
      text: 'Merhaba',
      voice_style: 'dramatic',
      mute_original_audio: true,
      burn_subtitles: true,
      apply_lip_sync: true,
    })

    const init = fetchMock.mock.calls[0][1] as RequestInit
    expect(init.credentials).toBe('include')
    expect(init.headers).toMatchObject({ Authorization: 'Bearer vip-token' })
    expect(JSON.parse(String(init.body))).toMatchObject({ apply_lip_sync: true })
  })

  it('sends lip-sync and auth with a microphone job', async () => {
    const fetchMock = mockAuthenticatedFetch()

    await processRecordings({
      videoId: 'video-1',
      timeline: [{ id: 'line-1', start: 0, end: 1, text: 'Merhaba' }],
      recordings: new Map([['line-1', new Blob(['voice'], { type: 'audio/webm' })]]),
      muteOriginalAudio: true,
      burnSubtitles: true,
      applyLipSync: true,
    })

    const init = fetchMock.mock.calls[0][1] as RequestInit
    const formData = init.body as FormData
    expect(init.headers).toMatchObject({ Authorization: 'Bearer vip-token' })
    expect(formData.get('apply_lip_sync')).toBe('true')
  })
})

describe('password reset API', () => {
  it('posts email to forgot-password endpoint', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ message: 'Bağlantı gönderildi.' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    vi.stubGlobal('fetch', fetchMock)
    const res = await forgotPassword('test@example.com', 'EN')
    expect(res.message).toBe('Bağlantı gönderildi.')
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/api/auth/forgot-password'),
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ email: 'test@example.com', language: 'EN' }),
      }),
    )
  })

  it('posts token and new password to reset-password endpoint', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ message: 'Parola güncellendi.' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    vi.stubGlobal('fetch', fetchMock)
    const res = await resetPassword('test-token-123', 'NewPass12345!', 'EN')
    expect(res.message).toBe('Parola güncellendi.')
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/api/auth/reset-password'),
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ token: 'test-token-123', new_password: 'NewPass12345!', language: 'EN' }),
      }),
    )
  })
})

describe('storage download URLs', () => {
  it('keeps an absolute R2 URL unchanged', () => {
    const url = 'https://media.example.com/exports/video.mp4'
    expect(absoluteApiUrl(url)).toBe(url)
  })

  it('adds the API origin to a local download path', () => {
    expect(absoluteApiUrl('/api/video/download/output-1')).toMatch(
      /\/api\/video\/download\/output-1$/,
    )
  })
})

describe('downloadFileUrl', () => {
  const id = '27542d91-fc2a-4630-8466-982257842773'
  const expected = absoluteApiUrl(`/api/video/download/${id}?attachment=true`)

  it('turns a signed storage link into a link that saves the file', () => {
    expect(downloadFileUrl(`https://x.r2.cloudflarestorage.com/media/${id}.mp4?X-Amz-Signature=abc`)).toBe(expected)
  })

  it('handles the local download address', () => {
    expect(downloadFileUrl(`/api/video/download/${id}`)).toBe(expected)
  })

  it('leaves an unknown address as it is', () => {
    expect(downloadFileUrl('https://example.com/video.mp4')).toBe('https://example.com/video.mp4')
  })
})
