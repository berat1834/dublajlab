import type { DemoPolicy } from '@/types';

/** 720p + 4 Mbit/sn: 60 saniyelik çekim yaklaşık 30 MB tutar; sunucu sınırı 50 MB'tır. */
export const CAMERA_VIDEO_QUALITY = '720p';
export const CAMERA_VIDEO_BITRATE = 4_000_000;

const MEGABYTE = 1024 * 1024;
const SIGNED_IN = { seconds: 60, megabytes: 50 };
const GUEST = { seconds: 30, megabytes: 20 };

export type RecordingLimits = { maxDuration: number; maxFileSize: number };
type GuestPolicy = Pick<DemoPolicy, 'enabled' | 'max_video_duration_seconds' | 'max_file_size_mb'>;

/**
 * Kameranın duracağı süre (sn) ve boyut (bayt). Kayıt, sınırı birkaç kare aşabildiği için sunucunun
 * kabul ettiğinden 1 saniye ve 2 MB önce durur; yoksa 60 saniyelik çekim 60,1 saniye olup reddedilir.
 */
export function recordingLimits(signedIn: boolean, policy?: GuestPolicy | null): RecordingLimits {
  const limit = signedIn ? SIGNED_IN
    : policy?.enabled ? { seconds: policy.max_video_duration_seconds, megabytes: policy.max_file_size_mb }
      : GUEST;
  return {
    maxDuration: Math.max(1, Math.ceil(limit.seconds) - 1),
    maxFileSize: Math.max(1, limit.megabytes - 2) * MEGABYTE,
  };
}

/** 65 → "1:05" */
export function formatClock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}
