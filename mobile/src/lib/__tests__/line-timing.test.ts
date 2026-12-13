import { describe, expect, it } from '@jest/globals';

import { fitLineTo, moveLineTo } from '../line-timing';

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
