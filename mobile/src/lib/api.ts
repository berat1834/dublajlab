import { fetch as expoFetch } from 'expo/fetch';
import { File, Paths, UploadType } from 'expo-file-system';
import type { VideoSource } from 'expo-video';
import type { BlockedUser, DemoPolicy, DubComment, DubSort, DubbingExport, DubbingProject, EngagementProgress, JobResponse, MembershipPlan, PublicDub, TimelineLine, UploadResponse, User, VideoTemplate, VoiceStyle, WeeklyDub } from '@/types';
import { API_BASE_URL, ApiError, messageFromErrorBody, request } from './http';
import { PUBLIC_DUBS_PAGE_SIZE } from './public-dubs';
import { parseUploadResult, uploadFraction } from './upload-progress';

export { API_BASE_URL, ApiError };
export const WEB_BASE_URL = (process.env.EXPO_PUBLIC_WEB_BASE_URL || 'https://www.dublajlab.com.tr').replace(/\/$/, '');
export const MOBILE_OAUTH_CALLBACK = 'dublajlab://oauth-callback';

export function getMobileOAuthToken(url: string): string | null {
  try {
    const callback = new URL(url);
    if (callback.protocol !== 'dublajlab:' || callback.hostname !== 'oauth-callback') return null;
    return callback.searchParams.get('token')
      ?? new URLSearchParams(callback.hash.slice(1)).get('token');
  } catch {
    return null;
  }
}

// Dosya yüklemeleri axios yerine expo/fetch ile yapılır: expo-file-system File nesnesini
// belleğe base64 olarak almadan doğrudan multipart akış olarak gönderebilen tek yol budur.
async function parseUploadResponse<T>(response: Response): Promise<T> {
  if (response.ok) return response.json() as Promise<T>;
  let body: unknown = null;
  try { body = await response.json(); } catch { /* Durum koduna göre oluşturulan mesaj kullanılır. */ }
  throw new ApiError(messageFromErrorBody(response.status, body), response.status);
}

async function postMultipart<T>(path: string, formData: FormData, token?: string | null): Promise<T> {
  try {
    const response = await expoFetch(`${API_BASE_URL}${path}`, { method: 'POST', headers: authHeaders(token), body: formData });
    return await parseUploadResponse<T>(response as unknown as Response);
  } catch (reason) {
    if (reason instanceof ApiError) throw reason;
    throw new Error('Sunucuya ulaşılamadı. İnternet bağlantını kontrol edip tekrar dene.');
  }
}

function authHeaders(token?: string | null) { return token ? { Authorization: `Bearer ${token}` } : undefined; }
export function absoluteApiUrl(path: string) { return /^https?:\/\//i.test(path) ? path : `${API_BASE_URL}${path.startsWith('/') ? path : `/${path}`}`; }
export function videoSource(path: string, token?: string | null): VideoSource {
  const uri = absoluteApiUrl(path);
  const isApiUrl = new URL(uri).origin === new URL(API_BASE_URL).origin;
  return token && isApiUrl ? { uri, headers: { Authorization: `Bearer ${token}` } } : uri;
}
export function templateMediaUrl(path: string) { return /^https?:\/\//i.test(path) ? path : `${WEB_BASE_URL}${path.startsWith('/') ? path : `/${path}`}`; }
export function voicePreviewUrl(style: VoiceStyle) { return `${API_BASE_URL}/api/video/voice-preview/${encodeURIComponent(style)}?v=4`; }

export type UploadProgressHandler = (fraction: number) => void;

// Kaynak video expo-file-system'in yerel yükleme göreviyle gönderilir: expo/fetch yükleme
// ilerlemesi bildiremiyor, birkaç MB'lık video yavaş bağlantıda donmuş gibi görünüyordu.
async function uploadFile(uri: string, _name: string, mimeType: string, token?: string | null, onProgress?: UploadProgressHandler) {
  let result: { status: number; body: string };
  try {
    result = await new File(uri).upload(`${API_BASE_URL}/api/video/upload`, {
      uploadType: UploadType.MULTIPART,
      fieldName: 'file',
      mimeType,
      headers: authHeaders(token),
      sessionType: 'foreground',
      onProgress: onProgress
        ? ({ bytesSent, totalBytes }) => {
          const fraction = uploadFraction(bytesSent, totalBytes);
          if (fraction !== null) onProgress(fraction);
        }
        : undefined,
    });
  } catch {
    throw new Error('Sunucuya ulaşılamadı. İnternet bağlantını kontrol edip tekrar dene.');
  }
  return parseUploadResult<UploadResponse>(result.status, result.body);
}

async function uploadTemplateVideo(template: VideoTemplate, token?: string | null, onProgress?: UploadProgressHandler) {
  if (!template.video_url) throw new Error('Bu sahnenin video dosyası bulunamadı.');
  const extension = template.video_url.split(/[?#]/)[0].match(/\.(mp4|mov|webm)$/i)?.[0] ?? '.mp4';
  const destination = new File(Paths.cache, `${template.id}${extension}`);
  let file: File;
  try {
    file = await File.downloadFileAsync(templateMediaUrl(template.video_url), destination, { idempotent: true });
  } catch {
    // The native error is English and technical.
    throw new Error('Sahne indirilemedi. Bağlantını kontrol edip tekrar dene.');
  }
  return uploadFile(file.uri, `${template.id}${extension}`, 'video/mp4', token, onProgress);
}

async function downloadExport(path: string, fileName: string, token?: string | null) {
  const uri = absoluteApiUrl(path);
  const headers = token && new URL(uri).origin === new URL(API_BASE_URL).origin
    ? { Authorization: 'Bearer ' + token }
    : undefined;
  // The cache folder: the system may clear it, so shared videos do not pile up on the phone.
  return File.downloadFileAsync(uri, new File(Paths.cache, fileName), { idempotent: true, headers });
}

export type ExportOptions = { muteOriginalAudio: boolean; burnSubtitles: boolean; applyLipSync: boolean };
async function submitRecordings(payload: { videoId: string; templateId?: string | null; timeline: TimelineLine[]; recordings: Record<string, string>; token?: string | null; options: ExportOptions }) {
  const ids = payload.timeline.map((line) => line.id);
  const formData = new FormData();
  formData.append('video_id', payload.videoId);
  if (payload.templateId) formData.append('template_id', payload.templateId);
  formData.append('timeline', JSON.stringify(payload.timeline));
  formData.append('recording_ids', JSON.stringify(ids));
  formData.append('mute_original_audio', String(payload.options.muteOriginalAudio));
  formData.append('burn_subtitles', String(payload.options.burnSubtitles));
  formData.append('apply_lip_sync', String(payload.options.applyLipSync));
  for (const id of ids) {
    const uri = payload.recordings[id];
    if (!uri) throw new Error('Video oluşturmak için her repliği kaydetmelisin.');
    formData.append('recordings', new File(uri));
  }
  return postMultipart<JobResponse>('/api/jobs/dubbing-recordings', formData, payload.token);
}

/** AI metni: her replik ayrı satırda ("Sincap: …"), sunucunun 500 karakter sınırına kırpılmış. */
export function aiScriptText(timeline: Pick<TimelineLine, 'text'>[]) {
  return timeline.map((line) => line.text.trim()).filter(Boolean).join('\n').slice(0, 500);
}

// Zaman çizelgesi gönderilince sunucu her repliği kendi başlangıcında, konuşan karaktere göre
// ayrı bir sesle seslendirir; `text` eski sunucular ve altyazı yedeği içindir.
async function submitAi(payload: { videoId: string; templateId?: string | null; timeline: TimelineLine[]; voiceStyle: VoiceStyle; token: string; options: ExportOptions }) {
  return request<JobResponse>('/api/jobs/dubbing-ai', { method: 'POST', body: { video_id: payload.videoId, template_id: payload.templateId || null, text: aiScriptText(payload.timeline), timeline: payload.timeline.filter((line) => line.text.trim()).map(({ id, start, end, text }) => ({ id, start, end, text })), voice_style: payload.voiceStyle, mute_original_audio: payload.options.muteOriginalAudio, burn_subtitles: payload.options.burnSubtitles, apply_lip_sync: payload.options.applyLipSync }, token: payload.token });
}

export const AUTO_PLACE_TIMEOUT_MS = 90_000;

export type AutoTimelineResult = { method: 'speech' | 'vision' | 'estimate'; slots: { start: number; end: number }[] };

/** "Otomatik yerleştir": sunucu replikleri videodaki konuşmaya (VIP) ya da uzunluklarına göre yerleştirir. */
function suggestTimeline(videoId: string, lines: string[], token?: string | null, signal?: AbortSignal) {
  // Sunucudaki yapay zekâ analizi bir dakikayı bulabilir; genel 20 saniyelik sınır yetmez.
  return request<AutoTimelineResult>('/api/video/auto-timeline', { method: 'POST', body: { video_id: videoId, lines }, token, timeoutMs: AUTO_PLACE_TIMEOUT_MS, signal });
}

async function submitSubtitles(payload: { videoId: string; templateId?: string | null; timeline: TimelineLine[]; token?: string | null; muteOriginalAudio?: boolean }) {
  return request<JobResponse>('/api/jobs/dubbing-subtitles', {
    method: 'POST',
    body: {
      video_id: payload.videoId,
      template_id: payload.templateId || null,
      timeline: payload.timeline,
      mute_original_audio: payload.muteOriginalAudio ?? false,
    },
    token: payload.token,
  });
}

export const api = {
  demoPolicy: () => request<DemoPolicy>('/api/system/demo-policy'),
  templates: () => request<VideoTemplate[]>('/api/templates'),
  template: (id: string) => request<VideoTemplate>(`/api/templates/${encodeURIComponent(id)}`),
  publicDubs: (token?: string | null, offset = 0, sort: DubSort = 'new') =>
    request<PublicDub[]>(`/api/public/dubs?limit=${PUBLIC_DUBS_PAGE_SIZE}&offset=${offset}&sort=${sort}`, { token }),
  weeklyDub: (token?: string | null) => request<WeeklyDub>('/api/public/weekly-dub', { token }),
  likeComment: (projectId: string, commentId: string, liking: boolean, token: string) =>
    request<void>(`/api/public/dubs/${projectId}/comments/${commentId}/like`, { method: liking ? 'POST' : 'DELETE', token }),
  publicDub: (id: string, token?: string | null) => request<PublicDub>(`/api/public/dubs/${id}`, { token }),
  publicDubComments: (id: string, token?: string | null) => request<DubComment[]>(`/api/public/dubs/${id}/comments`, { token }),
  addComment: (id: string, body: string, token: string) => request<DubComment>(`/api/public/dubs/${id}/comments`, { method: 'POST', body: { body }, token }),
  deleteComment: (projectId: string, commentId: string, token: string) => request<void>(`/api/public/dubs/${projectId}/comments/${commentId}`, { method: 'DELETE', token }),
  likeDub: (id: string, liking: boolean, token: string) => request<void>(`/api/public/dubs/${id}/like`, { method: liking ? 'POST' : 'DELETE', token }),
  viewDub: (id: string) => request<void>(`/api/public/dubs/${id}/view`, { method: 'POST' }),
  /** With a comment id the report is about that comment; target "user" is about its author instead. */
  report: (projectId: string, commentId: string | null, body: { reason: string; details?: string; target: 'content' | 'user' }, token?: string | null) =>
    request<void>(`/api/public/dubs/${projectId}${commentId ? `/comments/${commentId}` : ''}/report`, { method: 'POST', body, token }),
  /** The maker of an AI dub reports what the AI voice produced. */
  reportAiResult: (outputId: string, body: { reason: string; details?: string }, token: string) =>
    request<void>(`/api/public/ai-results/${encodeURIComponent(outputId)}/report`, { method: 'POST', body, token }),
  blockedUsers: (token: string) => request<BlockedUser[]>('/api/me/blocks', { token }),
  blockUser: (userId: string, token: string) => request<void>('/api/me/blocks', { method: 'POST', body: { user_id: userId }, token }),
  unblockUser: (userId: string, token: string) => request<void>(`/api/me/blocks/${encodeURIComponent(userId)}`, { method: 'DELETE', token }),
  acceptTerms: (token: string) => request<void>('/api/me/accept-terms', { method: 'POST', token }),
  me: (token: string) => request<User>('/api/auth/me', { token }),
  engagement: (token: string) => request<EngagementProgress>('/api/me/engagement', { token }),
  projects: (token: string) => request<DubbingProject[]>('/api/me/projects', { token }),
  exports: (token: string) => request<DubbingExport[]>('/api/me/exports', { token }),
  downloadExport,
  updateProject: (id: string, update: { title?: string; visibility?: 'private' | 'public' }, token: string) => request<DubbingProject>(`/api/me/projects/${id}`, { method: 'PATCH', body: update, token }),
  deleteProject: (id: string, token: string) => request<void>(`/api/me/projects/${id}`, { method: 'DELETE', token }),
  deleteAccount: (confirmation: string, password: string | null, token: string) => request<void>('/api/me/account', { method: 'DELETE', body: { confirmation, password }, token }),
  updateProfile: (displayName: string, avatarUrl: string | null, token: string) => request<User>('/api/me/profile', { method: 'PATCH', body: { display_name: displayName, avatar_url: avatarUrl }, token }),
  startAdminMfaSetup: (password: string, token: string) => request<{ secret: string; otpauth_uri: string }>('/api/auth/mfa/setup', { method: 'POST', body: { password }, token }),
  confirmAdminMfaSetup: (code: string, token: string) => request<{ recovery_codes: string[] }>('/api/auth/mfa/setup/confirm', { method: 'POST', body: { code }, token }),
  register: (email: string, password: string, displayName: string) => request<User>('/api/auth/register', { method: 'POST', body: { email, password, display_name: displayName, accept_terms: true } }),
  resendVerification: (email: string) => request<{ message: string }>('/api/auth/resend-verification', { method: 'POST', body: { email } }),
  login: (email: string, password: string) => request<{ access_token: string; token_type: string; expires_in: number }>('/api/auth/mobile/login', { method: 'POST', body: { email, password } }),
  logout: (token: string) => request<{ message: string }>('/api/auth/logout', { method: 'POST', token }),
  logoutEverywhere: (token: string) => request<{ message: string }>('/api/auth/logout-everywhere', { method: 'POST', token }),
  refreshSession: (token: string) => request<{ access_token: string }>('/api/auth/mobile/refresh', { method: 'POST', token }),
  forgotPassword: (email: string) => request<{ message: string }>('/api/auth/forgot-password', { method: 'POST', body: { email, language: 'TR' } }),
  membershipPlans: () => request<{ plans: MembershipPlan[] }>('/api/membership/plans'),
  checkout: (token: string) => request<{ checkout_url: string }>('/api/payments/checkout?plan=monthly', { method: 'POST', token }),
  oauthLoginUrl: (provider: 'google' | 'discord', appNonce: string) => `${API_BASE_URL}/api/auth/${provider}/login?return_to=${encodeURIComponent(MOBILE_OAUTH_CALLBACK)}&app_nonce=${encodeURIComponent(appNonce)}`,
  uploadFile, uploadTemplateVideo, submitRecordings, submitAi, submitSubtitles, suggestTimeline,
  job: (id: string) => request<JobResponse>(`/api/jobs/${encodeURIComponent(id)}`),
};
