// @vitest-environment jsdom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { LanguageProvider } from '../LanguageContext'
import type { ContentReport } from '../lib/api'
import { AdminModerationPanel } from './AdminModerationPanel'

const api = vi.hoisted(() => ({
  getAdminReports: vi.fn(),
  getAdminComments: vi.fn(),
  hideAdminComment: vi.fn(),
  restoreHiddenProject: vi.fn(),
  setUserActive: vi.fn(),
  updateReportStatus: vi.fn(),
}))
vi.mock('../lib/api', () => api)
vi.mock('./WeeklyDubAdmin', () => ({ WeeklyDubAdmin: () => null }))

const report = (values: Partial<ContentReport>): ContentReport => ({
  id: 'r1', project_id: 'abcd-1', reporter_user_id: null, reason: 'copyright', details: null,
  project_title: 'Vapur Sahnesi', project_owner_name: 'Ayşe', content_deleted_at: null,
  status: 'pending', created_at: '2026-12-13T20:00:00Z', ...values,
})

let container: HTMLDivElement
let root: Root
const onToast = vi.fn()
const button = (label: string) => [...container.querySelectorAll('button')].find(
  (item) => item.textContent?.includes(label) || item.getAttribute('aria-label') === label,
)

async function show(reports: ContentReport[]) {
  api.getAdminReports.mockResolvedValue(reports)
  await act(async () => root.render(<LanguageProvider><AdminModerationPanel onToast={onToast} /></LanguageProvider>))
}

beforeEach(() => {
  ;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  window.localStorage.setItem('dublajlab-language', 'TR')
  vi.clearAllMocks()
  api.getAdminComments.mockResolvedValue([])
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
})

it('shows what was reported and who owns it', async () => {
  await show([report({})])
  expect(container.textContent).toContain('Vapur Sahnesi')
  expect(container.textContent).toContain('Ayşe')
  expect(container.textContent).toContain('Telif Hakkı İhlali')
  expect(container.textContent).not.toContain('silindi')
  expect(button('Dublajı gizle')).toBeTruthy()
})

it('keeps a report of deleted content and offers "reviewed" instead of hiding', async () => {
  await show([report({ content_deleted_at: '2026-12-13T21:00:00Z' })])
  expect(container.textContent).toContain('İçerik kullanıcı tarafından silindi')
  expect(button('Dublajı gizle')).toBeUndefined()

  api.updateReportStatus.mockResolvedValue({ ...report({}), status: 'reviewed', project_title: null })
  await act(async () => button('İncelendi olarak işaretle')?.click())
  expect(api.updateReportStatus).toHaveBeenCalledWith('r1', 'reviewed')
  expect(container.textContent).toContain('Vapur Sahnesi')
  expect(container.textContent).toContain('İncelendi')
})

it('says the dub was hidden only when the server did it', async () => {
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  await show([report({})])
  api.updateReportStatus.mockRejectedValueOnce(new Error('500'))
  await act(async () => button('Dublajı gizle')?.click())
  expect(onToast.mock.calls).toEqual([['Olmadı. Sayfayı yenileyip tekrar dene.', 'error']])

  api.updateReportStatus.mockResolvedValue(report({ status: 'action_taken' }))
  await act(async () => button('Dublajı gizle')?.click())
  expect(api.updateReportStatus).toHaveBeenLastCalledWith('r1', 'action_taken')
  expect(onToast).toHaveBeenLastCalledWith('Dublaj gizlendi ve bildirim kapatıldı.', 'success')
})

it('restores a hidden dub after confirmation', async () => {
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  await show([report({ status: 'action_taken', project_hidden: true })])
  expect(container.textContent).toContain('Şu an gizli')
  await act(async () => button('Geri aç')?.click())
  expect(api.restoreHiddenProject).not.toHaveBeenCalled()

  confirm.mockReturnValue(true)
  api.getAdminReports.mockResolvedValue([report({ status: 'reviewed', project_hidden: false })])
  await act(async () => button('Geri aç')?.click())
  expect(api.restoreHiddenProject).toHaveBeenCalledWith('abcd-1')
  expect(onToast).toHaveBeenLastCalledWith('Dublaj yeniden yayında.', 'success')
  expect(button('Geri aç')).toBeUndefined()
})

it('loads new reports with the refresh button', async () => {
  await show([])
  api.getAdminReports.mockResolvedValue([report({})])
  await act(async () => button('Yenile')?.click())
  expect(container.textContent).toContain('Vapur Sahnesi')
})

it('hides a reported comment', async () => {
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  await show([report({ target_type: 'comment', comment_id: 'c1', comment_body: 'Kötü söz', reported_user_name: 'Can' })])
  expect(container.textContent).toContain('Kötü söz')
  expect(button('Dublajı gizle')).toBeUndefined()
  api.updateReportStatus.mockResolvedValue(report({ status: 'action_taken' }))
  await act(async () => button('Yorumu gizle')?.click())
  expect(api.updateReportStatus).toHaveBeenCalledWith('r1', 'action_taken')
})

it('closes a reported account and opens it again', async () => {
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
  const reported = { target_type: 'user' as const, reported_user_id: 'u9', reported_user_name: 'Can' }
  await show([report(reported)])
  api.updateReportStatus.mockResolvedValue(report({ ...reported, status: 'action_taken' }))
  api.getAdminReports.mockResolvedValue([report({ ...reported, status: 'action_taken', user_disabled: true })])
  await act(async () => button('Hesabı kapat')?.click())
  expect(confirm.mock.calls[0][0]).toContain('Can')
  expect(container.textContent).toContain('Hesap kapalı')
  await act(async () => button('Hesabı geri aç')?.click())
  expect(api.setUserActive).toHaveBeenCalledWith('u9', true)
})
