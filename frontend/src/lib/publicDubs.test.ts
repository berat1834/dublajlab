import { afterEach, describe, expect, it, vi } from 'vitest'
import { appendUniqueDubs, getPublicDubs, PUBLIC_DUBS_PAGE_SIZE, type PublicDub } from './api'

function dub(id: string): PublicDub {
  return {
    project_id: id,
    title: `Dub ${id}`,
    display_name: 'tester',
    created_at: '2026-12-12T00:00:00Z',
    duration_seconds: null,
    download_url: null,
    view_count: 0,
    like_count: 0,
    liked_by_me: false,
  } as PublicDub
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('getPublicDubs', () => {
  it('requests the first page by default', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } }))
    vi.stubGlobal('fetch', fetchMock)
    await getPublicDubs()
    expect(String(fetchMock.mock.calls[0][0])).toMatch(new RegExp(`/api/public/dubs\\?limit=${PUBLIC_DUBS_PAGE_SIZE}&offset=0&sort=new$`))
  })

  it('requests a later page by offset', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } }))
    vi.stubGlobal('fetch', fetchMock)
    await getPublicDubs(48)
    expect(String(fetchMock.mock.calls[0][0])).toMatch(/offset=48&sort=new$/)
  })
})

describe('appendUniqueDubs', () => {
  it('appends the next page in order', () => {
    expect(appendUniqueDubs([dub('a'), dub('b')], [dub('c')]).map((d) => d.project_id)).toEqual(['a', 'b', 'c'])
  })

  it('skips dubs that a shifted page repeats', () => {
    expect(appendUniqueDubs([dub('a'), dub('b')], [dub('b'), dub('c')]).map((d) => d.project_id)).toEqual(['a', 'b', 'c'])
  })
})
