import type { VideoTemplate } from '@/types';

import { getDatabase } from './database';

const CACHE_ROW_ID = 1;

/** Stores the latest valid scene response for fast startup and offline fallback. */
export async function cacheScenes(scenes: VideoTemplate[]) {
  const db = await getDatabase();
  await db.runAsync(
    `INSERT INTO scene_cache (id, payload, cached_at)
     VALUES (?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       payload = excluded.payload,
       cached_at = excluded.cached_at`,
    CACHE_ROW_ID,
    JSON.stringify(scenes),
    new Date().toISOString(),
  );
}

export async function readCachedScenes(): Promise<VideoTemplate[]> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ payload: string }>(
    'SELECT payload FROM scene_cache WHERE id = ?',
    CACHE_ROW_ID,
  );
  if (!row) return [];

  try {
    const parsed = JSON.parse(row.payload) as unknown;
    return Array.isArray(parsed) ? (parsed as VideoTemplate[]) : [];
  } catch {
    // A damaged cache must never prevent the remote catalog from opening.
    await db.runAsync('DELETE FROM scene_cache WHERE id = ?', CACHE_ROW_ID);
    return [];
  }
}
