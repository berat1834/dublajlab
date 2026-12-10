import { describe, expect, it } from 'vitest'
import { findOverlappingLineIds } from './timelineValidation'

describe('timeline validation', () => {
  it('marks both lines when their time ranges overlap', () => {
    expect(
      findOverlappingLineIds([
        { id: 'line-1', start: 0, end: 3, text: 'Bir' },
        { id: 'line-2', start: 2.5, end: 4, text: 'İki' },
      ]),
    ).toEqual(new Set(['line-1', 'line-2']))
  })

  it('allows adjacent time ranges', () => {
    expect(
      findOverlappingLineIds([
        { id: 'line-1', start: 0, end: 3, text: 'Bir' },
        { id: 'line-2', start: 3, end: 5.21, text: 'İki' },
      ]),
    ).toEqual(new Set())
  })
})
