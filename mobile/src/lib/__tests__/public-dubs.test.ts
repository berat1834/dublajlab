import { describe, expect, it } from '@jest/globals';

import type { PublicDub } from '@/types';
import { refreshDubs, appendUniqueDubs } from '../public-dubs';

const dub = (id: string) => ({ project_id: id, title: id }) as PublicDub;

describe('appendUniqueDubs', () => {
  it('appends the next page in order', () => {
    expect(appendUniqueDubs([dub('a'), dub('b')], [dub('c')]).map((d) => d.project_id)).toEqual(['a', 'b', 'c']);
  });

  it('skips dubs that a shifted page repeats', () => {
    expect(appendUniqueDubs([dub('a'), dub('b')], [dub('b'), dub('c')]).map((d) => d.project_id)).toEqual(['a', 'b', 'c']);
  });
});

describe('refreshDubs', () => {
  it('updates known dubs without reordering or adding', () => {
    const item = (project_id: string, like_count: number) => ({ project_id, like_count }) as PublicDub;
    expect(refreshDubs([item('a', 1), item('b', 2)], [item('c', 9), item('b', 5)]))
      .toEqual([item('a', 1), item('b', 5)]);
  });
});
