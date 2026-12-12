import type { TimelineLine } from '../types'
import { findOverlappingLineIds } from './timelineValidation'

const DURATION_EPSILON_SECONDS = 0.001
/** Same limit as the backend (AI_TIMELINE_MAX_CHARS in models.py). */
export const AI_TIMELINE_MAX_CHARS = 1000

/** Lines that must be fixed before an AI export: empty, out of range or overlapping. */
export function findInvalidAiLines(lines: TimelineLine[], duration: number): Set<string> {
  const overlapping = findOverlappingLineIds(lines)
  return new Set(
    lines
      .filter(
        (line) =>
          !line.text.trim() ||
          line.start < 0 ||
          line.end <= line.start ||
          line.end > duration + DURATION_EPSILON_SECONDS ||
          overlapping.has(line.id),
      )
      .map((line) => line.id),
  )
}

