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
