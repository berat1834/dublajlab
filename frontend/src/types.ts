export type VoiceStyle =
  | 'announcer'
  | 'robot'
  | 'dramatic'
  | 'documentary'
  | 'energetic'

export interface UploadResponse {
  video_id: string
  original_filename: string
  duration_seconds: number
  size_bytes: number
  preview_url: string
}

export interface ProcessResponse {
  job_id: string
  status: 'completed'
  output_video_id: string
  download_url: string
}

export type JobStatus = 'queued' | 'processing' | 'completed' | 'failed'

export interface JobResponse {
  job_id: string
  status: JobStatus
  progress: number
  message: string
  output_video_id: string | null
  download_url: string | null
  error: string | null
  /** The expressive voice service failed, so a flatter backup voice was used. */
  backup_voice?: boolean
}

export interface DemoPolicy {
  enabled: boolean
  max_file_size_mb: number
  max_video_duration_seconds: number
  max_recording_size_mb: number
  max_exports_per_ip_per_day: number
  media_ttl_hours: number
  files_are_temporary: boolean
  lipsync_enabled: boolean
  /** Free beta; missing on older servers. */
  beta_access?: boolean
  beta_daily_ai_limit?: number
}

export interface ApiErrorBody {
  detail?: string
  errors?: Array<{ field: string; message: string }>
}

export interface TimelineLine {
  id: string
  start: number
  end: number
  text: string
}

export interface TemplateLine extends TimelineLine {
  /** The line for AI voice, with character name and mood: "[sinirli] Ad: metin". */
  ai_text?: string | null
}

export interface VideoTemplate {
  id: string
  title: string
  category: string
  description: string
  duration_seconds: number
  video_url: string | null
  license: string
  source: string
  is_demo?: boolean
  lines: TemplateLine[]
  play_count?: number
  character_count?: number
}

export type Tab = 'home' | 'play' | 'privacy' | 'terms' | 'account_deletion' | 'scenes' | 'scene_detail' | 'dubs' | 'daily' | 'login' | 'register' | 'forgot_password' | 'reset_password' | 'library' | 'admin' | 'admin_ops' | 'account' | 'membership' | 'not_found'

export interface User {
  id: string
  email: string
  display_name: string
  avatar_url?: string | null
  role: string
  membership_tier: 'free' | 'vip'
  membership_expires_at?: string | null
  has_active_vip: boolean
  mfa_enabled: boolean
  has_password?: boolean
  discord_linked?: boolean
  email_verified?: boolean
  email_verification_required?: boolean
  /** False: ask before the next upload, publish or comment. Missing on an older server. */
  terms_accepted?: boolean
}

export interface AuthResponse {
  access_token?: string | null
  token_type: string
  expires_in: number
}

export interface DubbingExport {
  id: string
  project_id: string
  output_video_id: string
  download_url?: string
  duration_seconds?: string
  file_size_bytes?: string
  retention_expires_at?: string | null
  created_at: string
}

export interface DubbingProject {
  id: string
  user_id?: string
  source_type: string
  template_id?: string
  title: string
  duration_seconds?: string
  status: JobStatus | string
  visibility: string
  moderation_status: string
  created_at: string
  updated_at: string
}

export interface DailyTaskProgress {
  key: 'complete_dub' | 'explore_scenes' | 'give_feedback'
  progress: number
  target: number
  xp: number
  completed: boolean
}

export interface AchievementProgress {
  key: 'first_dub' | 'scene_explorer' | 'helpful_voice' | 'three_day_streak'
  progress: number
  target: number
  unlocked: boolean
}

export interface EngagementProgress {
  current_streak: number
  longest_streak: number
  active_today: boolean
  today_xp: number
  daily_bonus_xp: number
  all_tasks_completed: boolean
  tasks: DailyTaskProgress[]
  achievements: AchievementProgress[]
}
