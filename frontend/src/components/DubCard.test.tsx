// @vitest-environment jsdom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { LanguageProvider } from '../LanguageContext'
import type { PublicDub } from '../lib/api'
import type { User } from '../types'
import { DailyDub } from './DailyDub'
import { DubCard } from './DubCard'
import { ShowcaseDubs } from './ShowcaseDubs'

const api = vi.hoisted(() => ({
  absoluteApiUrl: (path: string) => path,
  appendUniqueDubs: (a: PublicDub[], b: PublicDub[]) => [...a, ...b],
  PUBLIC_DUBS_PAGE_SIZE: 24,
  blockUser: vi.fn().mockResolvedValue(undefined),
  getPublicDubs: vi.fn(),
  reportContent: vi.fn().mockResolvedValue(undefined),
  downloadFileUrl: (path: string) => path,
  getEngagementProgress: vi.fn(),
  getPublicDub: vi.fn(),
  getPublicDubComments: vi.fn(),
  getWeeklyDub: vi.fn(),
  recordViewPublicDub: vi.fn().mockResolvedValue(undefined),
  toggleLikeComment: vi.fn(),
  toggleLikePublicDub: vi.fn(),
}))
vi.mock('../lib/api', () => api)

const dub: PublicDub = {
  project_id: 'p1', title: 'Vapur', display_name: 'Ayşe', created_at: '2026-12-13T10:00:00Z',
  duration_seconds: '5', download_url: '/v.mp4', view_count: 4, like_count: 2, liked_by_me: false,
  comment_count: 7, top_comment: { id: 'c1', display_name: 'Can', body: 'Çok güldüm', like_count: 3 },
}
const user = { id: 'u1', display_name: 'Deniz' } as User

let container: HTMLDivElement
let root: Root
const onToast = vi.fn()
const button = (label: string) => [...container.querySelectorAll('button')].find(
  (item) => item.getAttribute('aria-label') === label || item.textContent?.trim() === label,
)
const render = (node: React.ReactNode) => act(async () => root.render(<LanguageProvider>{node}</LanguageProvider>))
const card = (values: Partial<PublicDub> = {}, currentUser: User | null = user) =>
  render(<DubCard dub={{ ...dub, ...values }} currentUser={currentUser} onToast={onToast} setActiveTab={vi.fn()} />)

beforeEach(() => {
  ;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  window.localStorage.setItem('dublajlab-language', 'TR')
  onToast.mockClear()
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
})

it('shows the comment count and the top comment under the video', async () => {
  await card()
  expect(button('Yorumlar')?.textContent?.trim()).toBe('7')
  expect(container.textContent).toContain('Can Çok güldüm')
})

it('works with a server that does not send comments yet', async () => {
  await card({ comment_count: undefined, top_comment: undefined })
  expect(button('Yorumlar')?.textContent?.trim()).toBe('0')
  expect(container.textContent).toContain('İlk yorumu sen yaz!')
})

it('takes the like back when the server refuses it', async () => {
  api.toggleLikePublicDub.mockRejectedValueOnce(new Error('500'))
  await card()
  await act(async () => button('Beğen')?.click())
  expect(button('Beğen')?.textContent?.trim()).toBe('2')
  expect(onToast).toHaveBeenCalledWith('Olmadı. Sayfayı yenileyip tekrar dene.', 'error')
})

it('likes a comment and refreshes the card when the window closes', async () => {
  api.getPublicDubComments.mockResolvedValue([{ id: 'c1', project_id: 'p1', user_id: 'x', display_name: 'Can', body: 'Çok güldüm', created_at: dub.created_at, is_mine: false, like_count: 3, liked_by_me: false }])
  api.toggleLikeComment.mockResolvedValue(undefined)
  api.getPublicDub.mockResolvedValue({ ...dub, comment_count: 8 })
  await card()
  await act(async () => button('Yorumlar')?.click())
  await act(async () => button('Yorumu beğen')?.click())
  expect(api.toggleLikeComment).toHaveBeenCalledWith('p1', 'c1', true)
  expect(button('Yorum beğenisini geri al')?.textContent?.trim()).toBe('4')
  await act(async () => button('Yorumları kapat')?.click())
  expect(button('Yorumlar')?.textContent?.trim()).toBe('8')
})

it('weekly page shows the real winner, or says there is none', async () => {
  const week = { week_start: '2026-12-14', week_end: '2026-12-20' }
  const page = <DailyDub setActiveTab={vi.fn()} currentUser={null} onToast={onToast} />
  api.getWeeklyDub.mockResolvedValue({ ...week, source: 'admin', dub })
  await render(page)
  expect(container.textContent).toContain('14 Aralık – 20 Aralık · Editörün seçimi')
  expect(container.textContent).toContain('Vapur')

  await act(async () => root.unmount())
  root = createRoot(container)
  api.getWeeklyDub.mockResolvedValue({ ...week, source: null, dub: null })
  await render(page)
  expect(container.textContent).toContain('Bu hafta henüz seçilmedi')
})

const click = (label: string) => act(async () => button(label)?.click())

it('reports the dub or its owner, but never your own dub', async () => {
  await card({ user_id: 'u2' })
  await click('Bildir veya engelle')
  await click('Ayşe adlı kullanıcıyı')
  await click('Bildir')
  expect(api.reportContent).toHaveBeenCalledWith('p1', null, { reason: 'copyright', details: '', target: 'user' })

  await card({ user_id: 'u1', is_mine: true })
  expect(button('Bildir veya engelle')).toBeUndefined()
})

it('asks a visitor to log in before blocking, and an older server offers no block', async () => {
  await card({ user_id: 'u2' }, null)
  await click('Bildir veya engelle')
  expect(button('Engelle')).toBeUndefined()
  expect(button('Engellemek için giriş yap')).toBeTruthy()
  await card({ user_id: undefined }, null)
  expect(button('Engellemek için giriş yap')).toBeUndefined()
})

it('removes the blocked person from the list and from the comments', async () => {
  const theirs = { ...dub, project_id: 'p2', title: 'Martı', user_id: 'c' }
  const other = { ...dub, user_id: 'u2', top_comment: { ...dub.top_comment!, user_id: 'c' } }
  api.getPublicDubs.mockResolvedValue([theirs, other])
  api.getPublicDub.mockResolvedValue({ ...other, comment_count: 6, top_comment: null })
  api.getPublicDubComments.mockResolvedValue([{ id: 'c1', project_id: 'p1', user_id: 'c', display_name: 'Can', body: 'Çok güldüm', created_at: dub.created_at, is_mine: false }])
  await render(<ShowcaseDubs currentUser={user} onToast={onToast} setActiveTab={vi.fn()} />)
  expect(container.textContent).toContain('Martı')

  const second = container.querySelectorAll('article')[1]
  await act(async () => second.querySelector<HTMLButtonElement>('[aria-label="Yorumlar"]')?.click())
  await act(async () => container.querySelector<HTMLButtonElement>('.max-h-\\[80vh\\] [aria-label="Bildir veya engelle"]')?.click())
  await click('Engelle')
  expect(api.blockUser).not.toHaveBeenCalled()
  await click('Evet, engelle')
  expect(api.blockUser).toHaveBeenCalledWith('c')
  expect(container.textContent).not.toContain('Martı')
  expect(container.textContent).not.toContain('Çok güldüm')
})
