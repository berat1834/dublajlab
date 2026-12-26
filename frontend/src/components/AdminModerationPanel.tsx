import type { ToastKind } from './AppToast'
import { useLanguage } from '../LanguageContext'
import { useCallback, useEffect, useState } from 'react'
import { getAdminComments, getAdminReports, hideAdminComment, restoreHiddenProject, setUserActive, updateReportStatus, type AdminComment, type ContentReport } from '../lib/api'
import { Check, Eye, MessageSquareOff, RefreshCw, Shield, EyeOff, UserCheck, UserX, X } from 'lucide-react'

import { WeeklyDubAdmin } from './WeeklyDubAdmin'

interface AdminModerationPanelProps {
  onToast: (message: string, kind?: ToastKind) => void
}

const REPORT_REASONS = ['copyright', 'inappropriate', 'misleading', 'personal_data', 'other']
const REPORT_STATES = ['pending', 'reviewed', 'dismissed', 'action_taken']

/** What "action_taken" does for each kind of report; the server does it in the same step. */
function reportAction(report: ContentReport) {
  if (report.target_type === 'comment') {
    return { done: Boolean(report.comment_hidden), icon: MessageSquareOff, label: 'mod.hide_comment', confirm: 'mod.comment_hide_confirm', success: 'mod.comment_hidden' }
  }
  if (report.target_type === 'user') {
    return { done: Boolean(report.user_disabled) || !report.reported_user_id, icon: UserX, label: 'mod.close_user', confirm: 'mod.close_user_confirm', success: 'mod.user_closed' }
  }
  // An AI result was reported by its own maker: there is nothing to hide, only to read.
  return { done: report.target_type === 'ai_result' || Boolean(report.content_deleted_at || report.project_hidden), icon: EyeOff, label: 'mod.hide_project', confirm: 'mod.hide_confirm', success: 'mod.hidden_success' }
}

export function AdminModerationPanel({ onToast }: AdminModerationPanelProps) {
  const { t, language } = useLanguage()
  const [reports, setReports] = useState<ContentReport[]>([])
  const [comments, setComments] = useState<AdminComment[]>([])
  const [loading, setLoading] = useState(true)

  const [refreshing, setRefreshing] = useState(false)

  const loadReports = useCallback(async () => {
    try {
      const [reportData, commentData] = await Promise.all([getAdminReports(), getAdminComments()])
      setReports(reportData)
      setComments(commentData)
    } catch {
      onToast(t('mod.reports_error'), 'error')
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [onToast, t])

  useEffect(() => {
    void loadReports()
  }, [loadReports])

  const handleUpdateStatus = async (reportId: string, status: string, message = t('mod.status_updated')) => {
    try {
      const updated = await updateReportStatus(reportId, status)
      setReports((items) => items.map(r => r.id === reportId ? { ...r, status: updated.status } : r))
      onToast(message, 'success')
    } catch {
      onToast(t('mod.action_failed'), 'error')
    }
  }

  // Sunucu "action_taken" durumunda dublajı aynı işlemde gizler; ikisi ya birlikte olur ya hiç olmaz.
  const handleAction = async (report: ContentReport) => {
    const action = reportAction(report)
    if (!window.confirm(t(action.confirm).replace('{name}', report.reported_user_name ?? ''))) return
    await handleUpdateStatus(report.id, 'action_taken', t(action.success))
    // Aynı dublajın diğer bildirimleri de artık "gizli" görünmeli.
    await loadReports()
  }

  const handleRestoreProject = async (projectId: string) => {
    if (!window.confirm(t('mod.restore_confirm'))) return
    try {
      await restoreHiddenProject(projectId)
      onToast(t('mod.restored'), 'success')
    } catch {
      onToast(t('mod.action_failed'), 'error')
      return
    }
    await loadReports()
  }

  const handleReopenUser = async (userId: string, name: string) => {
    if (!window.confirm(t('mod.reopen_user_confirm').replace('{name}', name))) return
    try {
      await setUserActive(userId, true)
      onToast(t('mod.user_reopened'), 'success')
    } catch {
      onToast(t('mod.action_failed'), 'error')
      return
    }
    await loadReports()
  }

  const handleHideComment = async (commentId: string) => {
    if (!window.confirm(t('mod.comment_hide_confirm'))) return
    try {
      await hideAdminComment(commentId)
      setComments((items) => items.filter((comment) => comment.id !== commentId))
      onToast(t('mod.comment_hidden'), 'success')
    } catch {
      onToast(t('mod.action_failed'), 'error')
    }
  }

  if (loading) {
    return (
      <div className="max-w-6xl mx-auto py-12 px-4 flex justify-center">
        <div className="w-8 h-8 border-4 border-violet-500 border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }

  return (
    <div className="max-w-6xl mx-auto py-8 px-4">
      <div className="flex flex-wrap items-center gap-3 mb-8">
        <div className="p-3 bg-violet-500/10 rounded-xl">
          <Shield className="w-6 h-6 text-violet-400" />
        </div>
        <div>
          <h1 className="text-2xl font-black text-white tracking-tight">{t('mod.panel_title')}</h1>
          <p className="text-sm text-zinc-400 mt-1">{t('mod.subtitle')}</p>
        </div>
        <button
          type="button"
          disabled={refreshing}
          onClick={() => { setRefreshing(true); void loadReports() }}
          className="ml-auto inline-flex shrink-0 items-center gap-2 rounded-xl border border-white/10 px-4 py-2.5 text-xs font-bold text-zinc-200 transition hover:bg-white/5 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} /> {t('mod.refresh')}
        </button>
      </div>

      <div className="bg-zinc-900 border border-white/10 rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm text-zinc-300">
            <thead className="text-xs text-zinc-400 uppercase bg-white/5 border-b border-white/10">
              <tr>
                <th className="px-6 py-4 font-semibold">{t('common.date')}</th>
                <th className="px-6 py-4 font-semibold">{t('mod.reason')}</th>
                <th className="px-6 py-4 font-semibold">{t('common.details')}</th>
                <th className="px-6 py-4 font-semibold">{t('mod.content')}</th>
                <th className="px-6 py-4 font-semibold">{t('mod.status')}</th>
                <th className="px-6 py-4 font-semibold text-right">{t('admin.action')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {reports.map((report) => {
                const action = reportAction(report)
                const ActionIcon = action.icon
                const target = report.target_type ?? 'dub'
                return (
                <tr key={report.id} className="hover:bg-white/5 transition-colors">
                  <td className="px-6 py-4 whitespace-nowrap">
                    {new Date(report.created_at).toLocaleDateString(language === 'TR' ? 'tr-TR' : 'en-US')}
                  </td>
                  <td className="px-6 py-4 font-medium text-white">
                    {REPORT_REASONS.includes(report.reason) ? t(`report.${report.reason}`) : report.reason}
                  </td>
                  <td className="px-6 py-4 max-w-xs truncate" title={report.details || ''}>
                    {report.details || '-'}
                  </td>
                  <td className="px-6 py-4">
                    {target === 'comment' && (
                      <div className="mb-2 max-w-xs">
                        <p className="text-xs font-bold text-zinc-400">{t('mod.target_comment')} · {report.reported_user_name || '-'}</p>
                        <p className="mt-1 whitespace-pre-wrap break-words text-white">{report.comment_body}</p>
                        {report.comment_hidden && <p className="mt-1 text-xs font-semibold text-red-400">{t('mod.comment_is_hidden')}</p>}
                      </div>
                    )}
                    {target === 'user' && (
                      <div className="mb-2 max-w-xs">
                        <p className="text-xs font-bold text-zinc-400">{t('mod.target_user')}</p>
                        <p className="mt-1 break-words font-medium text-white">{report.reported_user_name || '-'}</p>
                        {report.comment_body && <p className="mt-1 whitespace-pre-wrap break-words text-xs text-zinc-300">{t('mod.target_comment')}: {report.comment_body}</p>}
                        {report.user_disabled && <p className="mt-1 text-xs font-semibold text-red-400">{t('mod.user_is_closed')}</p>}
                        {!report.reported_user_id && <p className="mt-1 text-xs font-semibold text-amber-400">{t('mod.user_gone')}</p>}
                      </div>
                    )}
                    {target === 'ai_result' && <p className="mb-1 max-w-xs text-xs font-bold text-zinc-400">{t('mod.target_ai')}</p>}
                    <p className={`max-w-xs truncate ${target === 'dub' ? 'font-medium text-white' : 'text-xs text-zinc-400'}`} title={report.project_title || ''}>{target !== 'dub' && `${t('mod.under_video')} `}{report.project_title || t('mod.unknown_content')}</p>
                    {report.project_owner_name && <p className="mt-1 text-xs text-zinc-400">{t('mod.owner')} {report.project_owner_name}</p>}
                    <p className="mt-1 font-mono text-[10px] text-zinc-500" title={report.project_id}>{report.project_id.split('-')[0]}...</p>
                    {/* The admin must see the dub before hiding or dismissing it. */}
                    {/* The Dubs page shows only visible public dubs; a hidden one would not open. */}
                    {/* An AI result is usually private, so its link would not open either. */}
                    {target !== 'ai_result' && !report.content_deleted_at && !report.project_hidden && (
                      <a href={`/dublajlar?dub=${encodeURIComponent(report.project_id)}`} target="_blank" rel="noopener noreferrer" className="mt-1 inline-block text-xs font-bold text-lime underline">
                        {t('mod.view_content')}
                      </a>
                    )}
                    {report.content_deleted_at && <p className="mt-1 text-xs font-semibold text-amber-400">{t('mod.content_deleted')}</p>}
                    {report.project_hidden && <p className="mt-1 text-xs font-semibold text-red-400">{t('mod.content_hidden')}</p>}
                  </td>
                  <td className="px-6 py-4">
                    <span className={`inline-flex items-center px-2 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider ${
                      report.status === 'pending' ? 'bg-amber-500/10 text-amber-500' :
                      report.status === 'action_taken' ? 'bg-red-500/10 text-red-500' :
                      report.status === 'dismissed' ? 'bg-zinc-500/10 text-zinc-500' :
                      'bg-lime-500/10 text-lime-500'
                    }`}>
                      {REPORT_STATES.includes(report.status) ? t(target === 'user' && report.status === 'action_taken' ? 'mod.state.user_closed' : `mod.state.${report.status}`) : report.status}
                    </span>
                  </td>
                  <td className="px-6 py-4 text-right">
                    <div className="flex justify-end gap-2">
                      {target === 'user' && report.user_disabled && report.reported_user_id && (
                        <button
                          onClick={() => handleReopenUser(report.reported_user_id ?? '', report.reported_user_name ?? '')}
                          className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/10 px-3 py-1.5 text-xs font-bold text-zinc-200 transition-colors hover:bg-white/5"
                        >
                          <UserCheck className="h-3.5 w-3.5" /> {t('mod.reopen_user')}
                        </button>
                      )}
                      {target === 'dub' && report.project_hidden && (
                        <button
                          onClick={() => handleRestoreProject(report.project_id)}
                          className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/10 px-3 py-1.5 text-xs font-bold text-zinc-200 transition-colors hover:bg-white/5"
                        >
                          <Eye className="h-3.5 w-3.5" /> {t('mod.restore_project')}
                        </button>
                      )}
                      {report.status === 'pending' && <>
                        {action.done ? (
                          <button
                            onClick={() => handleUpdateStatus(report.id, 'reviewed')}
                            className="p-2 text-white/60 hover:text-lime-400 hover:bg-lime-400/10 rounded-lg transition-colors"
                            title={t('mod.mark_reviewed')}
                            aria-label={t('mod.mark_reviewed')}
                          >
                            <Check className="w-4 h-4" />
                          </button>
                        ) : (
                          <button
                            onClick={() => handleAction(report)}
                            className="p-2 text-white/60 hover:text-red-400 hover:bg-red-400/10 rounded-lg transition-colors"
                            title={t(action.label)}
                            aria-label={t(action.label)}
                          >
                            <ActionIcon className="w-4 h-4" />
                          </button>
                        )}
                        <button
                          onClick={() => handleUpdateStatus(report.id, 'dismissed')}
                          className="p-2 text-white/60 hover:text-zinc-300 hover:bg-white/10 rounded-lg transition-colors"
                          title={t('admin.reject_report')}
                          aria-label={t('admin.reject_report')}
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </>}
                    </div>
                  </td>
                </tr>
                )
              })}
              {reports.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-6 py-8 text-center text-zinc-500">
                    {t('admin.no_reports')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <WeeklyDubAdmin onToast={onToast} />

      <div className="mt-8 overflow-hidden rounded-2xl border border-white/10 bg-zinc-900">
        <div className="border-b border-white/10 p-5"><h2 className="font-bold text-white">{t('mod.visible_comments')}</h2></div>
        <div className="divide-y divide-white/5">
          {comments.map((comment) => (
            <div key={comment.id} className="flex items-start justify-between gap-4 p-5">
              <div className="min-w-0"><p className="text-xs font-bold text-zinc-400">{comment.display_name}</p><p className="mt-1 break-words text-sm text-white">{comment.body}</p><p className="mt-2 text-[10px] text-zinc-600">{new Date(comment.created_at).toLocaleString(language === 'TR' ? 'tr-TR' : 'en-US')}</p></div>
              <button type="button" onClick={() => void handleHideComment(comment.id)} className="shrink-0 rounded-lg p-2 text-zinc-400 hover:bg-red-400/10 hover:text-red-300" aria-label={t('mod.hide_comment')} title={t('mod.hide_comment')}><MessageSquareOff className="h-4 w-4" /></button>
            </div>
          ))}
          {!comments.length && <p className="p-6 text-center text-sm text-zinc-500">{t('mod.no_comments')}</p>}
        </div>
      </div>
    </div>
  )
}
