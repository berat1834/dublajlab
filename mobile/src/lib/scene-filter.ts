import type { VideoTemplate } from '@/types';

export type SceneSort = 'popular' | 'short';

/** Sahnelerdeki kategoriler, katalogda ilk göründükleri sırayla. */
export function sceneCategories(scenes: Pick<VideoTemplate, 'category'>[]): string[] {
  return [...new Set(scenes.map((scene) => scene.category))];
}

export function filterScenes(
  scenes: VideoTemplate[],
  { query, category, sort }: { query: string; category: string | null; sort: SceneSort },
): VideoTemplate[] {
  const normalized = query.trim().toLocaleLowerCase('tr-TR');
  return scenes
    .filter((scene) => !category || scene.category === category)
    .filter((scene) => `${scene.title} ${scene.category}`.toLocaleLowerCase('tr-TR').includes(normalized))
    .sort((a, b) => sort === 'short'
      ? a.duration_seconds - b.duration_seconds
      : (b.play_count ?? 0) - (a.play_count ?? 0));
}

/** Sahne videosunun web'de yanında duran kapak karesi (`/templates/<id>.jpg`); yoksa null. */
export function scenePosterPath(videoUrl: string | null | undefined): string | null {
  return videoUrl && /^\/templates\/[^?#]+\.mp4$/.test(videoUrl) ? videoUrl.replace(/\.mp4$/, '.jpg') : null;
}
