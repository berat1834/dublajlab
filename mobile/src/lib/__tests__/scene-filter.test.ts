import { describe, expect, it } from '@jest/globals';

import type { VideoTemplate } from '@/types';

import { filterScenes, sceneCategories, scenePosterPath } from '../scene-filter';

const scene = (id: string, title: string, category: string, duration_seconds: number, play_count = 0) =>
  ({ id, title, category, duration_seconds, play_count }) as VideoTemplate;

const scenes = [
  scene('a', 'Kira Günü', 'Komedi', 13),
  scene('b', 'Köprüde Ayrılık', 'Dram', 10, 4),
  scene('c', 'İtiraf Anı', 'Komedi', 12, 2),
];
const ids = (list: VideoTemplate[]) => list.map((item) => item.id);

describe('scene filters', () => {
  it('lists each category once in catalogue order', () => {
    expect(sceneCategories(scenes)).toEqual(['Komedi', 'Dram']);
  });

  it('combines category, Turkish search and sorting without changing the input', () => {
    expect(ids(filterScenes(scenes, { query: '', category: 'Komedi', sort: 'short' }))).toEqual(['c', 'a']);
    expect(ids(filterScenes(scenes, { query: ' itiraf ', category: null, sort: 'popular' }))).toEqual(['c']);
    expect(ids(filterScenes(scenes, { query: 'itiraf', category: 'Dram', sort: 'popular' }))).toEqual([]);
    expect(ids(filterScenes(scenes, { query: '', category: null, sort: 'popular' }))).toEqual(['b', 'c', 'a']);
    expect(ids(scenes)).toEqual(['a', 'b', 'c']);
  });

  it('finds the cover only for catalogue videos', () => {
    expect(scenePosterPath('/templates/kmd-kira-gunu.mp4')).toBe('/templates/kmd-kira-gunu.jpg');
    expect(scenePosterPath('https://example.com/a.mp4')).toBeNull();
    expect(scenePosterPath(null)).toBeNull();
  });
});
