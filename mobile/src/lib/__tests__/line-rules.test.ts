import { describe, expect, it } from '@jest/globals';

import type { TimelineLine } from '@/types';

import { findTimingProblems, formatRange, formatSecond, parseSeconds } from '../line-rules';
import { applySlots, findFreeSlot, fitLineTo, moveLineTo, type Slot } from '../line-timing';

const line = (id: string, start: number, end: number): TimelineLine => ({ id, start, end, text: 'Selam' });

describe('parseSeconds', () => {
  it('accepts comma and dot', () => {
    expect(parseSeconds('8,67')).toBe(8.67);
    expect(parseSeconds(' 8.678 ')).toBe(8.68);
  });

  it('rejects an empty or invalid field instead of jumping to 0', () => {
    for (const draft of ['', '  ', 'abc', '-3', '1.2.3']) expect(parseSeconds(draft)).toBeNull();
  });
});

describe('formatting', () => {
  it('shows seconds plainly and minutes only when needed', () => {
    expect(formatRange(0, 2)).toBe('0.0 – 2.0 sn');
    expect(formatRange(8.67, 10.67)).toBe('8.7 – 10.7 sn');
    expect(formatRange(58, 61.5)).toBe('58.0 sn – 1:01.5');
    expect(formatSecond(125.04)).toBe('2:05.0');
  });
});

describe('findTimingProblems', () => {
  it('names the overlapping line', () => {
    const problems = findTimingProblems([line('a', 2.5, 4.5), line('b', 2, 4)], 16.77);
    expect(problems.get('a')).toContain('Replik 2');
    expect(problems.get('b')).toContain('Replik 1');
  });

  it('flags empty ranges and lines after the end of the video', () => {
    const problems = findTimingProblems([line('a', 3, 3), line('b', 15, 16.8)], 16.77);
    expect(problems.get('a')).toContain('Bitiş');
    expect(problems.get('b')).toContain('16.77');
  });

  it('accepts lines that touch and a line ending exactly at the end', () => {
    expect(findTimingProblems([line('a', 0, 2), line('b', 2, 16.77)], 16.77).size).toBe(0);
  });
});

describe('findFreeSlot', () => {
  it('appends after the last line', () => {
    expect(findFreeSlot([line('a', 2.5, 4.5)], 16.77, 2)).toEqual({ start: 4.5, end: 6.5 });
  });

  it('uses the widest gap when a line sits at the end', () => {
    expect(findFreeSlot([line('a', 14.77, 16.77), line('b', 0, 2)], 16.77, 2)).toEqual({ start: 2, end: 4 });
  });

  it('returns null when the video is full', () => {
    expect(findFreeSlot([line('a', 0, 2.8)], 3, 2)).toBeNull();
  });
});

describe('random editing', () => {
  // Tekrarlanabilir sözde rastgele sayı üreteci (mulberry32).
  const random = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  it('never produces an empty, reversed or out-of-range line, nor a new overlap', () => {
    for (let seed = 1; seed <= 1500; seed += 1) {
      const next = random(seed);
      const duration = Math.round((0.6 + next() * 60) * 100) / 100;
      let lines: TimelineLine[] = [{ ...line('0', 0, Math.min(2, duration)) }];
      for (let step = 1; step <= 25; step += 1) {
        const hadProblems = findTimingProblems(lines, duration).size > 0;
        const target = lines[Math.floor(next() * lines.length)];
        const action = Math.floor(next() * 4);
        let mayOverlap = false;
        if (action === 0) {
          const slot = findFreeSlot(lines, duration, 2);
          if (slot) lines = [...lines, { ...line(`${step}`, slot.start, slot.end) }];
        } else if (action === 1) {
          // Kullanıcı repliği bilerek başka repliğin üstüne taşıyabilir; uyarı gösterilir.
          const moved = moveLineTo(target, next() * duration * 1.1, duration, next() * 4);
          lines = lines.map((item) => (item.id === target.id ? { ...item, ...moved } : item));
          mayOverlap = true;
        } else if (action === 2) {
          const fitted = fitLineTo(lines, target.id, 0.3 + next() * 4, duration);
          if (fitted) lines = lines.map((item) => (item.id === target.id ? { ...item, ...fitted } : item));
        } else {
          const width = duration / lines.length;
          const slots = new Map<string, Slot>(lines.map((item, index) => [item.id, { start: width * index, end: width * index + width * 0.6 }]));
          lines = applySlots(lines, slots, new Map([[target.id, next() * 4]]), duration);
        }
        for (const item of lines) {
          const context = `seed ${seed}, step ${step}, action ${action}: ${item.start}–${item.end} / ${duration}`;
          if (!(item.start >= 0 && item.end > item.start && item.end <= duration)) throw new Error(`Geçersiz aralık, ${context}`);
        }
        if (!hadProblems && !mayOverlap && findTimingProblems(lines, duration).size) {
          throw new Error(`Yeni çakışma: seed ${seed}, step ${step}, action ${action} ${JSON.stringify(lines.map(({ start, end }) => [start, end]))}`);
        }
      }
    }
  });
});
