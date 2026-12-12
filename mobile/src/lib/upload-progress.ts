import { ApiError, messageFromErrorBody } from './http';

/** Yüklenen kaynak videonun gönderilen oranını (0–1) ekranda gösterilecek metne çevirir. */
export function uploadProgressLabel(fraction: number): string {
  if (fraction >= 1) return 'Video kontrol ediliyor…';
  return `Video yükleniyor… %${Math.max(0, Math.round(fraction * 100))}`;
}

/** Gönderilen bayt sayısından ilerleme oranı; toplam bilinmiyorsa null. */
export function uploadFraction(bytesSent: number, totalBytes: number): number | null {
  if (!(totalBytes > 0)) return null;
  return Math.min(bytesSent / totalBytes, 1);
}

/** Yerel yükleme görevinin sonucunu (durum kodu + metin gövde) API cevabına çevirir. */
export function parseUploadResult<T>(status: number, body: string): T {
  let parsed: unknown = null;
  try { parsed = body ? JSON.parse(body) : null; } catch { /* JSON olmayan proxy hataları durum koduna göre mesajlanır. */ }
  if (status >= 200 && status < 300 && parsed !== null) return parsed as T;
  throw new ApiError(messageFromErrorBody(status, parsed), status);
}
