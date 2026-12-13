import type { TimelineLine } from '../types'
import { findFreeSlot, type Slot } from './lineTiming'

const DEFAULT_LINE_DURATION_SECONDS = 3

export function createInitialTimelineLines(duration: number): TimelineLine[] {
  return [
    {
      id: 'line-1',
      start: 0,
      end: Number(Math.min(duration, DEFAULT_LINE_DURATION_SECONDS).toFixed(2)),
      text: '',
    },
  ]
}

/** A blank line after the last one, or in the widest gap when the end is taken. */
export function createNextTimelineLine(
  duration: number,
  lines: Slot[],
  id: string,
): TimelineLine | null {
  const slot = findFreeSlot(lines, duration, DEFAULT_LINE_DURATION_SECONDS)
  return slot ? { id, ...slot, text: '' } : null
}
