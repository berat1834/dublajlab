import { describe, expect, it } from '@jest/globals';

import { applySlots, fitLineTo, moveLineTo, shrinkLineTo } from '../line-timing';

const line = (id: string, start: number, end: number) => ({ id, start, end, text: 'Olamaz, o da ne?!' });

describe('moveLineTo', () => {
  it('keeps the length when there is room', () => {
    expect(moveLineTo({ start: 0, end: 2 }, 7.345, 16.77)).toEqual({ start: 7.35, end: 9.35 });
  });

  it('shifts the line back when the video is paused at its end', () => {
    expect(moveLineTo({ start: 0, end: 2 }, 16.77, 16.77)).toEqual({ start: 14.77, end: 16.77 });
  });

  it('repairs an empty range and leaves room for the recording', () => {
    expect(moveLineTo({ start: 16.77, end: 16.77 }, 16.77, 16.77, 2.4)).toEqual({ start: 14.37, end: 16.77 });
  });

  it('never leaves a very short video', () => {
    expect(moveLineTo({ start: 0, end: 3 }, 1, 0.8)).toEqual({ start: 0, end: 0.8 });
  });
});

describe('fitLineTo', () => {
  it('extends the end when there is room after the line', () => {
    expect(fitLineTo([line('a', 2, 3)], 'a', 2.5, 16.77)).toEqual({ start: 2, end: 4.5 });
  });

  it('pulls the start back at the end of the video', () => {
    expect(fitLineTo([line('a', 16.77, 16.77)], 'a', 2.4, 16.77)).toEqual({ start: 14.37, end: 16.77 });
  });

  it('stays between the neighbouring lines, whatever their list order', () => {
    const lines = [line('next', 6, 8), line('a', 4.5, 5), line('previous', 0, 3)];
    expect(fitLineTo(lines, 'a', 2, 16.77)).toEqual({ start: 4, end: 6 });
    expect(fitLineTo(lines, 'a', 3.5, 16.77)).toBeNull();
  });
});

describe('applySlots', () => {
  const slots = new Map([['a', { start: 7.59, end: 9.18 }], ['b', { start: 10, end: 12 }]]);

  it('widens a suggested slot that is shorter than the recording', () => {
    const placed = applySlots([line('a', 0, 2), line('b', 2, 4)], slots, new Map([['a', 2.2]]), 16.77);
    expect(placed.map(({ start, end }) => [start, end])).toEqual([[7.59, 9.79], [10, 12]]);
  });

  it('keeps the suggestion for lines without a recording or without room', () => {
    const placed = applySlots([line('a', 0, 2), line('b', 2, 4)], slots, new Map([['a', 12]]), 16.77);
    expect(placed.map(({ start, end }) => [start, end])).toEqual([[7.59, 9.18], [10, 12]]);
  });
});

describe('shrinkLineTo', () => {
  it('ends the line together with speech that stops early', () => {
    expect(shrinkLineTo({ start: 4, end: 9.49 }, 2.135)).toEqual({ start: 4, end: 6.14 });
  });

  it('offers nothing for a small difference or speech longer than the slot', () => {
    expect(shrinkLineTo({ start: 0, end: 3 }, 2.8)).toBeNull();
    expect(shrinkLineTo({ start: 0, end: 3 }, 5)).toBeNull();
  });

  it('never leaves the text on screen too briefly, and settles after one use', () => {
    const slot = shrinkLineTo({ start: 1, end: 4 }, 0.2);
    expect(slot).toEqual({ start: 1, end: 1.5 });
    expect(shrinkLineTo(slot!, 0.2)).toBeNull();
  });
});
