import type { TimelineLine } from '@/types';

/** Sunucunun kabul ettiği sınırlar (backend/models.py ve routers/jobs.py ile aynı). */
export const MAX_LINES = 20;
export const MAX_LINE_CHARS = 300;
const EPSILON_SECONDS = 0.001;

/** Zaman alanına yazılan metni saniyeye çevirir; boş ya da sayı olmayan girişte null döner. */
export function parseSeconds(draft: string): number | null {
  const text = draft.trim().replace(',', '.');
  if (!text) return null;
  const value = Number(text);
  return Number.isFinite(value) && value >= 0 ? Math.round(value * 100) / 100 : null;
}

/** "8.7 – 10.7 sn"; bir dakikadan uzun videoda "1:08.7 – 1:10.7". */
export function formatRange(start: number, end: number): string {
  if (end < 59.95) return `${start.toFixed(1)} – ${end.toFixed(1)} sn`;
  return `${formatSecond(start)} – ${formatSecond(end)}`;
}

export function formatSecond(seconds: number): string {
  const tenths = Math.round(Math.max(0, seconds) * 10);
  if (tenths < 600) return `${(tenths / 10).toFixed(1)} sn`;
  return `${Math.floor(tenths / 600)}:${((tenths % 600) / 10).toFixed(1).padStart(4, '0')}`;
}

/**
 * Dublajı engelleyen zaman sorunları: replik kimliği → kullanıcıya gösterilecek açıklama.
 * Sunucu bunları reddeder; kullanıcı nedenini kartın üstünde görmelidir.
 */
export function findTimingProblems(lines: TimelineLine[], duration: number): Map<string, string> {
  const problems = new Map<string, string>();
  lines.forEach((line, index) => {
    if (line.end <= line.start) {
      problems.set(line.id, 'Bitiş, başlangıçtan sonra olmalı.');
    } else if (line.end > duration + EPSILON_SECONDS) {
      problems.set(line.id, `Video ${duration.toFixed(2)} saniyede bitiyor; bitişi en fazla bu yap.`);
    } else {
      const other = lines.findIndex((item, position) => position !== index
        && line.start < item.end - EPSILON_SECONDS && item.start < line.end - EPSILON_SECONDS);
      if (other >= 0) problems.set(line.id, `Bu aralık Replik ${other + 1} ile çakışıyor.`);
    }
  });
  return problems;
}
