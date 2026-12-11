import { describe, expect, it } from 'vitest'
import { findOverlappingLineIds, latestUsableEnd } from './timelineValidation'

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

describe('latest usable recording end', () => {
  const lines = [
    { id: 'a', start: 0.4, end: 2.7, text: 'Bir' },
    { id: 'b', start: 3, end: 5.8, text: 'İki' },
    { id: 'c', start: 6.1, end: 8.6, text: 'Üç' },
  ]

  it('stops at the next line instead of the end of the video', () => {
    expect(latestUsableEnd(lines, 'a', 30)).toBe(3)
    expect(latestUsableEnd(lines, 'b', 30)).toBe(6.1)
  })

  it('uses the video end for the last line', () => {
    expect(latestUsableEnd(lines, 'c', 9.4)).toBe(9.4)
  })

  it('finds the next line by time even when the list is out of order', () => {
    expect(latestUsableEnd([lines[2], lines[0], lines[1]], 'a', 30)).toBe(3)
  })

  it('never ends before the line itself', () => {
    const overlapping = [
      { id: 'x', start: 0, end: 4, text: 'X' },
      { id: 'y', start: 3, end: 5, text: 'Y' },
    ]
    expect(latestUsableEnd(overlapping, 'x', 30)).toBe(4)
  })
})
