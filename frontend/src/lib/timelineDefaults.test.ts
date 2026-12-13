import { describe, expect, it } from 'vitest'
import { createInitialTimelineLines, createNextTimelineLine } from './timelineDefaults'

describe('timeline defaults', () => {
  it('starts with one short blank line instead of covering the whole video', () => {
    expect(createInitialTimelineLines(12)).toEqual([
      { id: 'line-1', start: 0, end: 3, text: '' },
    ])
  })

  it('keeps the first line within a short video', () => {
    expect(createInitialTimelineLines(1.75)[0]).toMatchObject({
      start: 0,
      end: 1.75,
      text: '',
    })
  })

  it('adds another blank line after the previous interval', () => {
    expect(createNextTimelineLine(10, [{ start: 0, end: 3 }], 'line-new')).toEqual({
      id: 'line-new',
      start: 3,
      end: 6,
      text: '',
    })
  })

  it('does not create an overlapping line when no video time remains', () => {
    expect(createNextTimelineLine(5.21, [{ start: 0, end: 5.21 }], 'line-new')).toBeNull()
  })

  it('uses the free time before a line that sits at the end of the video', () => {
    expect(createNextTimelineLine(16.77, [{ start: 14.77, end: 16.77 }], 'line-new')).toMatchObject({ start: 0, end: 3 })
  })
})
