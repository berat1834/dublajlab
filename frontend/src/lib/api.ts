import type {
  ApiErrorBody,
  DemoPolicy,
  JobResponse,
  UploadResponse,
  TimelineLine,
  VideoTemplate,
  VoiceStyle,
  User,
  AuthResponse,
  DubbingProject,
  DubbingExport,
  EngagementProgress,
} from '../types'
import { emitUnauthorized, UnauthorizedError } from './session'
import { storedLanguage, translate } from '../LanguageContext'

export const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000'
).replace(/\/$/, '')

export type ProductEvent =
  | 'catalog_view'
  | 'source_upload_selected'
  | 'source_template_selected'
  | 'upload_succeeded'
  | 'upload_failed'
  | 'recording_started'
  | 'export_succeeded'
  | 'export_failed'

export function trackProductEvent(event: ProductEvent): void {
  if (import.meta.env.VITE_PRODUCT_METRICS_ENABLED !== 'true') return

  void globalThis.fetch(`${API_BASE_URL}/api/analytics/events`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ event }),
    credentials: 'omit',
    keepalive: true,
  }).then((response) => {
    if (!response.ok) console.warn(`Product metric event was rejected: ${response.status}`)
  }).catch((error: unknown) => {
    console.warn('Product metric event could not be sent.', error)
  })
}

export function voicePreviewUrl(voiceStyle: VoiceStyle): string {
  return `${API_BASE_URL}/api/video/voice-preview/${encodeURIComponent(voiceStyle)}?v=4`
}

// Session cookies live on the API host. `include` is required when production
// uses the same-site api.dublajlab.com.tr subdomain.
function fetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  return globalThis.fetch(input, { ...init, credentials: 'include' })
}

async function parseResponse<T>(response: Response): Promise<T> {
  if (response.ok) {
    return response.json() as Promise<T>
  }

  let body: ApiErrorBody = {}
  try {
    body = (await response.json()) as ApiErrorBody
  } catch {
    // The API may be offline or return a proxy error without JSON.
  }
  const validationMessage = body.errors?.map((error) => error.message).join(' ')
  const statusMessage = translate(
    response.status >= 500 ? 'api.server_error' : 'api.request_failed',
    storedLanguage(),
  )
  const message = validationMessage || body.detail || statusMessage
  if (response.status === 401) {
    emitUnauthorized()
    throw new UnauthorizedError(message)
  }
  throw new Error(message)
}

function backendConnectionError() {
  return new Error(translate('api.network_error', storedLanguage()))
}

/** fetch + parseResponse: the server's own reason, or a plain message when offline. */
async function request<T>(input: string, init: RequestInit = {}): Promise<T> {
  let response: Response
  try {
    response = await fetch(input, init)
  } catch (error) {
    if (error instanceof TypeError) throw backendConnectionError()
    throw error
  }
  return parseResponse<T>(response)
}

/** Upload progress: the fraction of the request body sent, from 0 to 1. */
export type UploadProgressHandler = (fraction: number) => void

// XMLHttpRequest instead of fetch: fetch cannot report upload progress, and a
// multi-megabyte upload on a slow home connection otherwise looks frozen.
export function uploadVideo(file: File, onProgress?: UploadProgressHandler): Promise<UploadResponse> {
  const formData = new FormData()
  formData.append('file', file)
  return new Promise<UploadResponse>((resolve, reject) => {
    const request = new XMLHttpRequest()
    request.open('POST', `${API_BASE_URL}/api/video/upload`)
    request.withCredentials = true
    if (onProgress) {
      request.upload.onprogress = (event) => {
        if (event.lengthComputable && event.total > 0) {
          onProgress(Math.min(event.loaded / event.total, 1))
        }
      }
    }
    request.onload = () => {
      if (request.status === 0) {
        reject(backendConnectionError())
        return
      }
      const response = new Response(request.responseText, {
        status: request.status,
        headers: { 'Content-Type': request.getResponseHeader('Content-Type') || 'application/json' },
      })
      parseResponse<UploadResponse>(response).then(resolve, reject)
    }
    request.onerror = () => reject(backendConnectionError())
    request.onabort = () => reject(backendConnectionError())
    request.send(formData)
  })
}

/**
 * Start a project with a ready-made scene; the server uses its own copy of the video.
 * Returns null when the server has no copy, so the caller can upload the scene instead.
 */
export async function startSceneVideo(templateId: string): Promise<UploadResponse | null> {
  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}/api/video/from-scene/${encodeURIComponent(templateId)}`, {
      method: 'POST',
      headers: getAuthHeaders(),
      credentials: 'include',
    })
  } catch (error) {
    if (error instanceof TypeError) throw backendConnectionError()
    throw error
  }
  if (response.status === 404 || response.status === 405) return null
  return parseResponse<UploadResponse>(response)
}

export async function fetchTemplates(): Promise<VideoTemplate[]> {
  try {
    const response = await fetch(`${API_BASE_URL}/api/templates`)
    return parseResponse<VideoTemplate[]>(response)
  } catch (error) {
    if (error instanceof TypeError) {
      throw backendConnectionError()
    }
    throw error
  }
}

export async function fetchTemplate(templateId: string): Promise<VideoTemplate> {
  try {
    const response = await fetch(
      `${API_BASE_URL}/api/templates/${encodeURIComponent(templateId)}`,
    )
    return parseResponse<VideoTemplate>(response)
  } catch (error) {
    if (error instanceof TypeError) {
      throw backendConnectionError()
    }
    throw error
  }
}

export async function fetchDemoPolicy(): Promise<DemoPolicy> {
  try {
    const response = await fetch(`${API_BASE_URL}/api/system/demo-policy`)
    return parseResponse<DemoPolicy>(response)
  } catch (error) {
    if (error instanceof TypeError) {
      throw backendConnectionError()
    }
    throw error
  }
}

export interface AutoTimelineResult {
  /** "speech": on the detected speech; "vision": Gemini watched the clip; "estimate": spread by length. */
  method: 'speech' | 'vision' | 'estimate'
  slots: { start: number; end: number }[]
}

/** Ask the server where each line should go in the video ("Otomatik yerleştir"). */
export async function suggestTimeline(videoId: string, lines: string[], signal?: AbortSignal): Promise<AutoTimelineResult> {
  try {
    const response = await fetch(`${API_BASE_URL}/api/video/auto-timeline`, {
      method: 'POST',
      headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ video_id: videoId, lines }),
      signal,
    })
    return await parseResponse<AutoTimelineResult>(response)
  } catch (error) {
    if (error instanceof TypeError) {
      throw backendConnectionError()
    }
    throw error
  }
}

export async function processVideo(payload: {
  video_id: string
  text: string
  voice_style: VoiceStyle
  mute_original_audio: boolean
  burn_subtitles: boolean
  apply_lip_sync: boolean
  template_id?: string
  /** Optional: voice each line at its own start time (one voice per "Ad:" speaker). */
  timeline?: TimelineLine[]
}): Promise<JobResponse> {
  try {
    const response = await fetch(`${API_BASE_URL}/api/jobs/dubbing-ai`, {
      method: 'POST',
      headers: {
        ...getAuthHeaders(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    })
    return parseResponse<JobResponse>(response)
  } catch (error) {
    if (error instanceof TypeError) {
      throw backendConnectionError()
    }
    throw error
  }
}

export async function processRecordings(payload: {
  videoId: string
  timeline: TimelineLine[]
  recordings: Map<string, Blob>
  muteOriginalAudio: boolean
  burnSubtitles: boolean
  applyLipSync: boolean
  templateId?: string
}): Promise<JobResponse> {
  const formData = new FormData()
  const recordingIds = payload.timeline.map((line) => line.id)
  formData.append('video_id', payload.videoId)
  formData.append('timeline', JSON.stringify(payload.timeline))
  formData.append('recording_ids', JSON.stringify(recordingIds))
  formData.append('mute_original_audio', String(payload.muteOriginalAudio))
  formData.append('burn_subtitles', String(payload.burnSubtitles))
  formData.append('apply_lip_sync', String(payload.applyLipSync))
  if (payload.templateId) formData.append('template_id', payload.templateId)
  for (const id of recordingIds) {
    const recording = payload.recordings.get(id)
    if (!recording) throw new Error(translate('action.record_each_line', storedLanguage()))
    const extension = recording.type.includes('mp4') ? 'm4a' : 'webm'
    formData.append('recordings', recording, `${id}.${extension}`)
  }

  try {
    const response = await fetch(`${API_BASE_URL}/api/jobs/dubbing-recordings`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: formData,
    })
    return parseResponse<JobResponse>(response)
  } catch (error) {
    if (error instanceof TypeError) {
      throw backendConnectionError()
    }
    throw error
  }
}

export async function fetchJob(
  jobId: string,
  signal?: AbortSignal,
): Promise<JobResponse> {
  try {
    const response = await fetch(
      `${API_BASE_URL}/api/jobs/${encodeURIComponent(jobId)}`,
      { signal },
    )
    return parseResponse<JobResponse>(response)
  } catch (error) {
    if (error instanceof TypeError && !signal?.aborted) {
      throw backendConnectionError()
    }
    throw error
  }
}

function pollingDelay(milliseconds: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      signal.removeEventListener('abort', abort)
      resolve()
    }, milliseconds)
    const abort = () => {
      window.clearTimeout(timeout)
      reject(new DOMException('Polling iptal edildi.', 'AbortError'))
    }
    if (signal.aborted) {
      abort()
      return
    }
    signal.addEventListener('abort', abort, { once: true })
  })
}

const JOB_WAIT_LIMIT_MS = 10 * 60 * 1000
// About a minute of failed checks in a row before giving up.
const JOB_CHECK_RETRIES = 8

export async function waitForJobCompletion(
  jobId: string,
  onUpdate: (job: JobResponse) => void,
  signal: AbortSignal,
): Promise<JobResponse> {
  const deadline = Date.now() + JOB_WAIT_LIMIT_MS
  let failedChecks = 0
  while (Date.now() < deadline) {
    let job: JobResponse
    try {
      job = await fetchJob(jobId, signal)
    } catch (error) {
      if (signal.aborted) throw error
      // A phone switching from Wi-Fi to mobile data loses a check or two while the
      // dub keeps rendering on the server: ask again instead of failing the dub.
      failedChecks += 1
      if (failedChecks > JOB_CHECK_RETRIES) throw error
      await pollingDelay(Math.min(1000 * 2 ** failedChecks, 8000), signal)
      continue
    }
    failedChecks = 0
    onUpdate(job)
    if (job.status === 'completed') return job
    if (job.status === 'failed') {
      throw new Error(job.error || job.message || translate('error.job_failed', storedLanguage()))
    }
    await pollingDelay(1000, signal)
  }
  throw new Error(translate('error.job_timeout', storedLanguage()))
}

export function absoluteApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path
  return `${API_BASE_URL}${path.startsWith('/') ? path : `/${path}`}`
}

/**
 * "İndir" bağlantısı. Video başka bir alan adında (R2) durduğu için tarayıcı `download`
 * özelliğini yok sayar ve videoyu aynı sekmede açar; bu adres dosyayı doğrudan indirtir,
 * sayfadan çıkılmaz. Paylaşılan adresler oynatılabilir kalsın diye yalnızca İndir'de kullanılır.
 */
export function downloadFileUrl(sourceUrl: string): string {
  const outputId = sourceUrl.split(/[?#]/)[0].match(/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(?:\.mp4)?$/i)?.[1]
  return outputId ? `${API_BASE_URL}/api/video/download/${outputId}?attachment=true` : absoluteApiUrl(sourceUrl)
}

// ═══════════════════════════ AUTH API ═══════════════════════════

function getAuthHeaders(): HeadersInit {
  const adminToken = typeof sessionStorage === 'undefined' ? null : sessionStorage.getItem('admin_mfa_token')
  const adminExpiresAt = typeof sessionStorage === 'undefined'
    ? 0
    : Number(sessionStorage.getItem('admin_mfa_expires_at') || 0)
  if (adminToken && adminExpiresAt > Date.now()) {
    return { Authorization: `Bearer ${adminToken}` }
  }
  if (adminToken) clearAdminMfaSession()
  return getPrimaryAuthHeaders()
}

function getPrimaryAuthHeaders(): HeadersInit {
  const token = localStorage.getItem('token')
  return token ? { Authorization: `Bearer ${token}` } : {}
}

export function clearAdminMfaSession() {
  if (typeof sessionStorage === 'undefined') return
  sessionStorage.removeItem('admin_mfa_token')
  sessionStorage.removeItem('admin_mfa_expires_at')
}

export function getAdminMfaSessionExpiry(): number {
  if (typeof sessionStorage === 'undefined') return 0
  const token = sessionStorage.getItem('admin_mfa_token')
  const expiresAt = Number(sessionStorage.getItem('admin_mfa_expires_at') || 0)
  if (token && expiresAt > Date.now()) return expiresAt
  if (token) clearAdminMfaSession()
  return 0
}

export async function login(email: string, password: string): Promise<AuthResponse> {
  const response = await fetch(`${API_BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  })
  const result = await parseResponse<AuthResponse>(response)
  clearAdminMfaSession()
  return result
}

export async function logout(): Promise<void> {
  // request(): offline gives the plain "could not reach the server" text, not "Failed to fetch".
  await request<{ message: string }>(`${API_BASE_URL}/api/auth/logout`, {
    method: 'POST',
    headers: getPrimaryAuthHeaders(),
  })
  clearAdminMfaSession()
  localStorage.removeItem('token')
}

/** Ends the session on every device, this one included. */
export async function logoutEverywhere(): Promise<void> {
  await request<{ message: string }>(`${API_BASE_URL}/api/auth/logout-everywhere`, {
    method: 'POST',
    headers: getPrimaryAuthHeaders(),
  })
  clearAdminMfaSession()
  localStorage.removeItem('token')
}

export async function createCheckout(): Promise<{ checkout_url: string }> {
  const response = await fetch(`${API_BASE_URL}/api/payments/checkout?plan=monthly`, {
    method: 'POST',
    headers: getAuthHeaders(),
  })
  return parseResponse<{ checkout_url: string }>(response)
}

export async function getMembershipPlans(): Promise<{
  checkout_enabled: boolean
}> {
  const response = await fetch(`${API_BASE_URL}/api/membership/plans`)
  return parseResponse<{ checkout_enabled: boolean }>(response)
}

export async function startAdminMfaSetup(password: string): Promise<{ secret: string; otpauth_uri: string }> {
  const response = await fetch(`${API_BASE_URL}/api/auth/mfa/setup`, {
    method: 'POST',
    headers: { ...getPrimaryAuthHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  })
  return parseResponse(response)
}

export async function confirmAdminMfaSetup(code: string): Promise<{ recovery_codes: string[] }> {
  const response = await fetch(`${API_BASE_URL}/api/auth/mfa/setup/confirm`, {
    method: 'POST',
    headers: { ...getPrimaryAuthHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ code }),
  })
  return parseResponse(response)
}

export async function verifyAdminMfa(code: string): Promise<number> {
  const response = await fetch(`${API_BASE_URL}/api/auth/mfa/verify`, {
    method: 'POST',
    headers: { ...getPrimaryAuthHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ code }),
  })
  const result = await parseResponse<{ access_token: string; expires_in: number }>(response)
  const expiresAt = Date.now() + result.expires_in * 1000
  if (typeof sessionStorage !== 'undefined') {
    sessionStorage.setItem('admin_mfa_token', result.access_token)
    sessionStorage.setItem('admin_mfa_expires_at', String(expiresAt))
  }
  return expiresAt
}

export async function register(email: string, password: string, display_name: string): Promise<User> {
  const response = await fetch(`${API_BASE_URL}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    // The register button stays closed until the terms box is ticked.
    body: JSON.stringify({ email, password, display_name, accept_terms: true }),
  })
  return parseResponse<User>(response)
}

export async function resendVerification(email: string): Promise<{ message: string }> {
  const response = await fetch(`${API_BASE_URL}/api/auth/resend-verification`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  })
  return parseResponse<{ message: string }>(response)
}

export async function forgotPassword(email: string, language: 'TR' | 'EN'): Promise<{ message: string }> {
  const response = await fetch(`${API_BASE_URL}/api/auth/forgot-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, language }),
  })
  return parseResponse<{ message: string }>(response)
}

export async function resetPassword(token: string, new_password: string, language: 'TR' | 'EN'): Promise<{ message: string }> {
  const response = await fetch(`${API_BASE_URL}/api/auth/reset-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, new_password, language }),
  })
  return parseResponse<{ message: string }>(response)
}

export async function getMe(): Promise<User> {
  const response = await fetch(`${API_BASE_URL}/api/auth/me`, {
    method: 'GET',
    headers: getAuthHeaders(),
  })
  return parseResponse<User>(response)
}

export async function getMeFromSessionCookie(): Promise<User> {
  const response = await fetch(`${API_BASE_URL}/api/auth/me`, {
    method: 'GET',
  })
  return parseResponse<User>(response)
}

export async function updateProfile(display_name: string, avatar_url: string | null): Promise<User> {
  const response = await fetch(`${API_BASE_URL}/api/me/profile`, {
    method: 'PATCH',
    headers: {
      ...getAuthHeaders(),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ display_name, avatar_url }),
  })
  return parseResponse<User>(response)
}

export async function deleteAccount(confirmation: string, password?: string): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/api/me/account`, {
    method: 'DELETE',
    headers: {
      ...getAuthHeaders(),
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ confirmation, password: password || null })
  })

  if (!response.ok) {
    const errorData = await response.json().catch(() => null)
    throw new Error(errorData?.detail || translate('account.delete_failed', storedLanguage()))
  }
}

// ═══════════════════════════ USER LIBRARY API ═══════════════════════════

export async function getUserProjects(): Promise<DubbingProject[]> {
  const response = await fetch(`${API_BASE_URL}/api/me/projects`, {
    method: 'GET',
    headers: getAuthHeaders(),
  })
  return parseResponse<DubbingProject[]>(response)
}

export async function getEngagementProgress(): Promise<EngagementProgress> {
  const response = await fetch(`${API_BASE_URL}/api/me/engagement`, {
    method: 'GET',
    headers: getAuthHeaders(),
  })
  return parseResponse<EngagementProgress>(response)
}

export async function getUserExports(): Promise<DubbingExport[]> {
  const response = await fetch(`${API_BASE_URL}/api/me/exports`, {
    method: 'GET',
    headers: getAuthHeaders(),
  })
  return parseResponse<DubbingExport[]>(response)
}

export async function deleteUserProject(projectId: string): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/api/me/projects/${projectId}`, {
    method: 'DELETE',
    headers: getAuthHeaders(),
  })
  if (!response.ok) {
    let body: ApiErrorBody = {}
    try {
      body = (await response.json()) as ApiErrorBody
    } catch {
      // empty
    }
    throw new Error(body.detail || translate('library.delete_error', storedLanguage()))
  }
}

export async function renameProject(projectId: string, title: string): Promise<DubbingProject> {
  const response = await fetch(`${API_BASE_URL}/api/me/projects/${projectId}`, {
    method: 'PATCH',
    headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ title }),
  })
  return parseResponse<DubbingProject>(response)
}

export async function updateProjectVisibility(projectId: string, visibility: 'public' | 'private'): Promise<DubbingProject> {
  const response = await fetch(`${API_BASE_URL}/api/me/projects/${projectId}`, {
    method: 'PATCH',
    headers: {
      ...getAuthHeaders(),
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ visibility })
  })
  return parseResponse<DubbingProject>(response)
}

// ═══════════════════════════ PUBLIC DUBS API ═══════════════════════════

export interface PublicDub {
  project_id: string
  user_id?: string | null
  is_mine?: boolean
  title: string
  display_name: string
  created_at: string
  duration_seconds: string | null
  download_url: string | null
  view_count: number
  like_count: number
  liked_by_me: boolean
  comment_count?: number
  top_comment?: { id: string; user_id?: string | null; display_name: string; body: string; like_count: number } | null
}

export type DubSort = 'new' | 'top'

export interface WeeklyDub {
  week_start: string
  week_end: string
  source: 'auto' | 'admin' | null
  dub: PublicDub | null
  hidden_by_block?: boolean
}

/** Page size of the public feed; the backend default is the same. */
export const PUBLIC_DUBS_PAGE_SIZE = 24

export async function getPublicDubs(offset = 0, sort: DubSort = 'new', limit = PUBLIC_DUBS_PAGE_SIZE): Promise<PublicDub[]> {
  const query = new URLSearchParams({ limit: String(limit), offset: String(offset), sort })
  const response = await fetch(`${API_BASE_URL}/api/public/dubs?${query}`, {
    method: 'GET'
  })
  return parseResponse<PublicDub[]>(response)
}

/**
 * Appends a feed page, skipping dubs already shown. A dub published while the
 * visitor scrolls shifts later pages by one, so a page can repeat an item.
 */
export function appendUniqueDubs(current: PublicDub[], page: PublicDub[]): PublicDub[] {
  const seen = new Set(current.map((dub) => dub.project_id))
  return [...current, ...page.filter((dub) => !seen.has(dub.project_id))]
}

export async function getPublicDub(projectId: string): Promise<PublicDub> {
  const response = await fetch(`${API_BASE_URL}/api/public/dubs/${encodeURIComponent(projectId)}`, {
    method: 'GET'
  })
  return parseResponse<PublicDub>(response)
}

export async function getWeeklyDub(): Promise<WeeklyDub> {
  return parseResponse<WeeklyDub>(await fetch(`${API_BASE_URL}/api/public/weekly-dub`))
}

export async function toggleLikeComment(projectId: string, commentId: string, liking: boolean): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/api/public/dubs/${projectId}/comments/${commentId}/like`, {
    method: liking ? 'POST' : 'DELETE',
    headers: getAuthHeaders(),
  })
  await parseResponse<{ message: string }>(response)
}

/** With a comment id the report is about that comment; target "user" is about its author instead. */
export async function reportContent(
  projectId: string,
  commentId: string | null,
  report: { reason: string; details: string; target: 'content' | 'user' },
): Promise<void> {
  const comment = commentId ? `/comments/${commentId}` : ''
  await request<unknown>(`${API_BASE_URL}/api/public/dubs/${projectId}${comment}/report`, {
    method: 'POST',
    headers: {
      ...getAuthHeaders(),
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(report)
  })
}

/** The maker of an AI dub reports what the AI voice produced. */
export async function reportAiResult(outputId: string, report: { reason: string; details: string }): Promise<void> {
  await request<unknown>(`${API_BASE_URL}/api/public/ai-results/${encodeURIComponent(outputId)}/report`, {
    method: 'POST',
    headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify(report),
  })
}

export interface BlockedUser {
  user_id: string
  display_name: string
}

export async function getBlockedUsers(): Promise<BlockedUser[]> {
  return request<BlockedUser[]>(`${API_BASE_URL}/api/me/blocks`, { headers: getAuthHeaders() })
}

export async function blockUser(userId: string): Promise<void> {
  await ensureNoContent(await fetch(`${API_BASE_URL}/api/me/blocks`, {
    method: 'POST',
    headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ user_id: userId }),
  }))
}

export async function unblockUser(userId: string): Promise<void> {
  await ensureNoContent(await fetch(`${API_BASE_URL}/api/me/blocks/${encodeURIComponent(userId)}`, {
    method: 'DELETE',
    headers: getAuthHeaders(),
  }))
}

export async function acceptTerms(): Promise<void> {
  await request<unknown>(`${API_BASE_URL}/api/me/accept-terms`, { method: 'POST', headers: getAuthHeaders() })
}

export async function toggleLikePublicDub(projectId: string, isLiking: boolean): Promise<void> {
  const method = isLiking ? 'POST' : 'DELETE'
  await request<unknown>(`${API_BASE_URL}/api/public/dubs/${projectId}/like`, {
    method,
    headers: getAuthHeaders()
  })
}

export async function recordViewPublicDub(projectId: string): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/api/public/dubs/${projectId}/view`, {
    method: 'POST'
  })
  if (!response.ok) {
    // Silently fail view counts, not critical
  }
}

export interface CommentResponse {
  id: string
  project_id: string
  user_id: string
  display_name: string
  body: string
  created_at: string
  is_mine: boolean
  like_count?: number
  liked_by_me?: boolean
}

export async function getPublicDubComments(projectId: string): Promise<CommentResponse[]> {
  return request<CommentResponse[]>(`${API_BASE_URL}/api/public/dubs/${projectId}/comments`, {
    headers: getAuthHeaders()
  })
}

export async function addPublicDubComment(projectId: string, body: string): Promise<CommentResponse> {
  return request<CommentResponse>(`${API_BASE_URL}/api/public/dubs/${projectId}/comments`, {
    method: 'POST',
    headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ body })
  })
}

export async function deletePublicDubComment(projectId: string, commentId: string): Promise<void> {
  await request<unknown>(`${API_BASE_URL}/api/public/dubs/${projectId}/comments/${commentId}`, {
    method: 'DELETE',
    headers: getAuthHeaders()
  })
}

// ═══════════════════════════ ADMIN API ═══════════════════════════

export interface ContentReport {
  id: string
  project_id: string
  reporter_user_id: string | null
  reason: string
  details: string | null
  project_title?: string | null
  project_owner_name?: string | null
  /** Dolu ise kullanıcı bildirilen dublajı silmiştir; bildirim kayıt olarak kalır. */
  content_deleted_at?: string | null
  project_hidden?: boolean
  target_type?: 'dub' | 'comment' | 'user' | 'ai_result'
  comment_id?: string | null
  comment_body?: string | null
  reported_user_id?: string | null
  reported_user_name?: string | null
  comment_hidden?: boolean
  user_disabled?: boolean
  status: string
  created_at: string
}

export async function getAdminReports(): Promise<ContentReport[]> {
  const response = await fetch(`${API_BASE_URL}/api/admin/reports`, {
    method: 'GET',
    headers: getAuthHeaders(),
  })
  return parseResponse<ContentReport[]>(response)
}

export async function getAdminUsers(query = ''): Promise<User[]> {
  const params = new URLSearchParams()
  if (query.trim()) params.set('q', query.trim())
  const suffix = params.size ? `?${params.toString()}` : ''
  const response = await fetch(`${API_BASE_URL}/api/admin/users${suffix}`, {
    method: 'GET',
    headers: getAuthHeaders(),
  })
  return parseResponse<User[]>(response)
}

export async function updateUserMembership(
  userId: string,
  tier: 'free' | 'vip',
  durationDays = 30,
): Promise<User> {
  const response = await fetch(`${API_BASE_URL}/api/admin/users/${userId}/membership`, {
    method: 'PATCH',
    headers: {
      ...getAuthHeaders(),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ tier, duration_days: durationDays }),
  })
  return parseResponse<User>(response)
}

export async function updateReportStatus(reportId: string, status: string): Promise<ContentReport> {
  const response = await fetch(`${API_BASE_URL}/api/admin/reports/${reportId}?status=${status}`, {
    method: 'PATCH',
    headers: getAuthHeaders(),
  })
  return parseResponse<ContentReport>(response)
}

export async function setUserActive(userId: string, active: boolean): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/api/admin/users/${userId}/active?active=${active}`, {
    method: 'PATCH',
    headers: getAuthHeaders(),
  })
  await parseResponse<User>(response)
}

async function ensureNoContent(response: Response): Promise<void> {
  if (!response.ok) await parseResponse<never>(response)
}

export async function selectWeeklyDub(projectId: string): Promise<void> {
  await ensureNoContent(await fetch(`${API_BASE_URL}/api/admin/weekly-dub`, {
    method: 'POST',
    headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ project_id: projectId }),
  }))
}

export async function resetWeeklyDub(): Promise<void> {
  await ensureNoContent(await fetch(`${API_BASE_URL}/api/admin/weekly-dub`, {
    method: 'DELETE',
    headers: getAuthHeaders(),
  }))
}

export async function restoreHiddenProject(projectId: string): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/api/admin/projects/${projectId}/moderation?moderation_status=visible`, {
    method: 'PATCH',
    headers: getAuthHeaders(),
  })
  await parseResponse<unknown>(response)
}

export interface AdminOpsMetrics {
  app_status: string;
  database_connected: boolean;
  redis_configured: boolean;
  redis_connected: boolean;
  redis_error: string | null;
  media_root_exists: boolean;
  media_root_writable: boolean;
  storage_provider: string;
  storage_configured: boolean;
  storage_accessible: boolean;
  ffmpeg_available: boolean;
  ffprobe_available: boolean;
  lipsync_enabled: boolean;
  lipsync_provider: string;
  shopier_enabled: boolean;
  shopier_checkout_available: boolean;
  product_metrics_enabled: boolean;
  resend_webhook_configured: boolean;
  product_metrics_30d: Array<{
    date: string;
    event: ProductEvent;
    count: number;
  }>;

  total_users: number;
  active_vip_users: number;
  total_projects: number;
  completed_exports: number;
  failed_exports: number;
  public_dubs_count: number;
  pending_payments: number;
  paid_payments: number;
  failed_payments: number;
  comments_count: number;
  reports_count: number;
  email_events_24h: number;
  email_delivered_24h: number;
  email_delayed_24h: number;
  email_bounced_24h: number;
  email_complained_24h: number;
  email_failed_24h: number;
  email_last_event_at: string | null;

  recent_failed_jobs: Array<{
    id: string;
    title: string;
    created_at: string | null;
    status: string;
  }>;
}

export interface AdminComment {
  id: string
  project_id: string
  user_id: string
  display_name: string
  body: string
  status: string
  created_at: string
}

export interface AdminAuditLog {
  id: string
  admin_user_id: string
  action: string
  target_type: string
  target_id: string
  details?: string | null
  created_at: string
}

export async function getAdminComments(): Promise<AdminComment[]> {
  const response = await fetch(`${API_BASE_URL}/api/admin/comments?comment_status=visible`, {
    headers: getAuthHeaders(),
  })
  return parseResponse<AdminComment[]>(response)
}

export async function hideAdminComment(commentId: string): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/api/admin/comments/${commentId}/hide`, {
    method: 'PATCH',
    headers: getAuthHeaders(),
  })
  await parseResponse<{ message: string }>(response)
}

export async function getAdminAuditLogs(): Promise<AdminAuditLog[]> {
  const response = await fetch(`${API_BASE_URL}/api/admin/audit-logs`, {
    headers: getAuthHeaders(),
  })
  return parseResponse<AdminAuditLog[]>(response)
}

export async function getAdminOpsMetrics(): Promise<AdminOpsMetrics> {
  const response = await fetch(`${API_BASE_URL}/api/admin/ops/metrics`, {
    method: 'GET',
    headers: getAuthHeaders(),
  })
  return parseResponse<AdminOpsMetrics>(response)
}
