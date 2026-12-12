import { describe, expect, it } from '@jest/globals';

import type { PublicDub } from '@/types';
import { appendUniqueDubs } from '../public-dubs';

const dub = (id: string) => ({ project_id: id, title: id }) as PublicDub;

describe('appendUniqueDubs', () => {
  it('appends the next page in order', () => {
    expect(appendUniqueDubs([dub('a'), dub('b')], [dub('c')]).map((d) => d.project_id)).toEqual(['a', 'b', 'c']);
  });

  it('skips dubs that a shifted page repeats', () => {
    expect(appendUniqueDubs([dub('a'), dub('b')], [dub('b'), dub('c')]).map((d) => d.project_id)).toEqual(['a', 'b', 'c']);
  });
});
