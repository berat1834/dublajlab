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

/** Konuşma aralıktan bu kadar erken biterse yazı sesten sonra fark edilir biçimde ekranda kalır. */
const SHORT_SPEECH_SECONDS = 0.3;
/** Kısaltılan aralık bundan kısa olmaz; yazı okunamadan kaybolurdu. */
const MIN_FITTED_SECONDS = 0.5;

/** Konuşma aralıktan kısaysa yazıyla sesin birlikte biteceği aralık; fark küçükse null. */
export function shrinkLineTo(line: Slot, seconds: number): Slot | null {
  const length = Math.max(MIN_FITTED_SECONDS, seconds);
  if (line.end - line.start - length < SHORT_SPEECH_SECONDS) return null;
  return { start: line.start, end: round2(line.start + length) };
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

/** Bundan kısa boşluğa yeni replik eklenmez. */
const MIN_FREE_SECONDS = 0.5;

/**
 * Yeni replik için boş aralık: önce son replikten sonrası, orada yer yoksa en geniş boşluk.
 * Son replik video sonuna taşınmış olsa da öndeki boş yere replik eklenebilir.
 */
export function findFreeSlot(lines: Slot[], duration: number, seconds: number): Slot | null {
  const ordered = [...lines].sort((left, right) => left.start - right.start);
  const gaps: Slot[] = [];
  let cursor = 0;
  for (const line of ordered) {
    if (line.start > cursor) gaps.push({ start: cursor, end: line.start });
    cursor = Math.max(cursor, line.end);
  }
  const tail = { start: cursor, end: duration };
  const widest = gaps.reduce<Slot>((best, gap) => (gap.end - gap.start > best.end - best.start ? gap : best), { start: 0, end: 0 });
  const gap = tail.end - tail.start >= MIN_FREE_SECONDS ? tail : widest;
  if (gap.end - gap.start < MIN_FREE_SECONDS) return null;
  // Boşluğun içine doğru yuvarlanır; aşağı yuvarlanan başlangıç önceki replikle çakışırdı.
  const start = Math.max(0, Math.ceil(gap.start * 100 - 1e-6) / 100);
  return { start, end: Math.min(gap.end, round2(start + seconds)) };
}
