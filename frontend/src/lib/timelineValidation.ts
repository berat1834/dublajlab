import type { TimelineLine } from '../types'

const TIMELINE_EPSILON_SECONDS = 0.001

export function findOverlappingLineIds(lines: TimelineLine[]): Set<string> {
  const ordered = [...lines].sort(
    (left, right) => left.start - right.start || left.end - right.end,
  )
  const overlapping = new Set<string>()

  let active = ordered[0]
  for (let index = 1; index < ordered.length; index += 1) {
    const current = ordered[index]
    if (current.start < active.end - TIMELINE_EPSILON_SECONDS) {
      overlapping.add(active.id)
      overlapping.add(current.id)
    }
    if (current.end > active.end) active = current
  }

  return overlapping
}

/**
 * Bir repliğin kaydının videoda kullanılabileceği en son an: sonraki repliğin başlangıcı
 * (zamana göre sıralı), yoksa video sonu. Bu andan sonra kaydedilen ses hiçbir şekilde
 * kullanılamaz; aralık en fazla buraya kadar uzatılabilir.
 */
export function latestUsableEnd(lines: TimelineLine[], lineId: string, duration: number): number {
  const line = lines.find((item) => item.id === lineId)
  if (!line) return duration
  const nextStart = lines
    .filter((item) => item.id !== lineId && item.start >= line.start + TIMELINE_EPSILON_SECONDS)
    .reduce((earliest, item) => Math.min(earliest, item.start), duration)
  return Math.max(line.end, Math.min(duration, nextStart))
}
