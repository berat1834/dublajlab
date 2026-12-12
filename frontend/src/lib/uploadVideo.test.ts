import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { uploadVideo } from './api'

type Listener = ((event: ProgressEvent) => void) | null

class FakeXhr {
  static last: FakeXhr | null = null
  method = ''
  url = ''
  withCredentials = false
  status = 0
  responseText = ''
  body: unknown = null
  upload: { onprogress: Listener } = { onprogress: null }
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  onabort: (() => void) | null = null

  constructor() {
    FakeXhr.last = this
  }

  open(method: string, url: string) {
    this.method = method
    this.url = url
  }

  send(body: unknown) {
    this.body = body
  }

  getResponseHeader() {
    return 'application/json'
  }

  progress(loaded: number, total: number) {
    this.upload.onprogress?.({ lengthComputable: true, loaded, total } as ProgressEvent)
  }

  respond(status: number, body: unknown) {
    this.status = status
    this.responseText = JSON.stringify(body)
    this.onload?.()
  }
}

const uploaded = {
  video_id: 'abc',
  original_filename: 'clip.mp4',
  duration_seconds: 5.2,
  size_bytes: 10,
  preview_url: '/api/video/preview/abc',
}

describe('uploadVideo', () => {
  beforeEach(() => {
    FakeXhr.last = null
    vi.stubGlobal('XMLHttpRequest', FakeXhr)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('posts the file with credentials and reports progress', async () => {
    const onProgress = vi.fn()
    const promise = uploadVideo(new File(['0123456789'], 'clip.mp4'), onProgress)
    const xhr = FakeXhr.last!

    expect(xhr.method).toBe('POST')
    expect(xhr.url).toMatch(/\/api\/video\/upload$/)
    expect(xhr.withCredentials).toBe(true)
    expect((xhr.body as FormData).get('file')).toBeInstanceOf(File)

    xhr.progress(25, 100)
    xhr.progress(100, 100)
    xhr.respond(201, uploaded)

    await expect(promise).resolves.toEqual(uploaded)
    expect(onProgress.mock.calls).toEqual([[0.25], [1]])
  })

  it('rejects with the server message on an error status', async () => {
    const promise = uploadVideo(new File(['x'], 'clip.mp4'))
    FakeXhr.last!.respond(413, { detail: 'Video süresi izin verilen sınırı aşıyor.' })

    await expect(promise).rejects.toThrow('Video süresi izin verilen sınırı aşıyor.')
  })

  it('rejects with a connection error when the request fails', async () => {
    const promise = uploadVideo(new File(['x'], 'clip.mp4'))
    FakeXhr.last!.onerror?.()

    await expect(promise).rejects.toThrow()
  })
})
