import type { TimelineLine } from '@/types';

export type Slot = { start: number; end: number };

/** Replik en az bu kadar sürer; daha kısa aralık videoda duyulmaz. */
const MIN_LINE_SECONDS = 1;

const round2 = (value: number) => Math.round(value * 100) / 100;

/**
 * Repliği videonun `at` saniyesine taşır ve süresini korur. Video sonuna sığmıyorsa geriye
 * kaydırır: aksi halde sonda durdurulan videoda başlangıç ve bitiş aynı saniye oluyordu.
 */
export function moveLineTo(line: Slot, at: number, duration: number, minSeconds = MIN_LINE_SECONDS): Slot {
  const length = Math.min(duration, Math.max(MIN_LINE_SECONDS, minSeconds, line.end - line.start));
  const start = round2(Math.min(Math.max(0, at), duration - length));
  return { start, end: Math.min(duration, round2(start + length)) };
}

/**
 * Repliğe `seconds` uzunluğunda yer açar: önce bitişi uzatır, video sonu ya da sonraki replik
 * izin vermezse başlangıcı öne çeker. Komşu replikler arasındaki boşluk yetmezse null döner.
 */
export function fitLineTo(lines: TimelineLine[], lineId: string, seconds: number, duration: number): Slot | null {
  const line = lines.find((item) => item.id === lineId);
  if (!line) return null;
  const others = lines.filter((item) => item.id !== lineId);
  const from = others.filter((item) => item.start < line.start).reduce((latest, item) => Math.max(latest, item.end), 0);
  const to = others.filter((item) => item.start >= line.start).reduce((earliest, item) => Math.min(earliest, item.start), duration);
  if (to - from < seconds - 0.01) return null;
  const start = Math.max(from, round2(Math.min(Math.max(line.start, from), to - seconds)));
  return { start, end: Math.min(to, round2(start + seconds)) };
}

/**
 * Önerilen aralıkları repliklere uygular. Kaydı olan repliğin aralığı kaydından kısaysa,
 * komşu replikler izin verdiği ölçüde kayda göre genişletilir (`spoken`: replik → saniye).
 */
export function applySlots(lines: TimelineLine[], slots: Map<string, Slot>, spoken: Map<string, number>, duration: number): TimelineLine[] {
  let placed = lines.map((line) => ({ ...line, ...slots.get(line.id) }));
  for (const [lineId, seconds] of spoken) {
    const line = placed.find((item) => item.id === lineId);
    if (!line || line.end - line.start >= seconds) continue;
    const fitted = fitLineTo(placed, lineId, seconds, duration);
    if (fitted) placed = placed.map((item) => (item.id === lineId ? { ...item, ...fitted } : item));
  }
  return placed;
}
