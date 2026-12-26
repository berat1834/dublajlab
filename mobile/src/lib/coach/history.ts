import { Directory, File, Paths } from 'expo-file-system';

import { getDatabase } from '@/lib/database';

import type { CoachResult } from './analysis';
import { approximateCoordinate, isValidCoordinate, type Coordinate } from './attempt-location';

/** Cihazda saklanan en fazla deneme; eskiler ses dosyalarıyla birlikte silinir. */
export const MAX_STORED_ATTEMPTS = 60;
const AUDIO_FOLDER = 'coach-attempts';

export type CoachAttempt = {
  id: number;
  templateId: string;
  templateTitle: string;
  lineId: string;
  lineText: string;
  slotSeconds: number;
  total: number;
  result: CoachResult;
  audioUri: string | null;
  createdAt: string;
  /** Yaklaşık kayıt konumu; kullanıcı kayıt haritasını açmadıysa null. */
  location: Coordinate | null;
};

export type NewCoachAttempt = {
  templateId: string;
  templateTitle: string;
  lineId: string;
  lineText: string;
  result: CoachResult;
  /** Kaydedicinin geçici dosyası; kalıcı klasöre kopyalanır. */
  sourceUri: string | null;
  location?: Coordinate | null;
};

type AttemptRow = {
  id: number;
  template_id: string;
  template_title: string;
  line_id: string;
  line_text: string;
  slot_seconds: number;
  total_score: number;
  result_json: string;
  audio_uri: string | null;
  created_at: string;
  latitude: number | null;
  longitude: number | null;
};

function toAttempt(row: AttemptRow): CoachAttempt | null {
  try {
    return {
      id: row.id,
      templateId: row.template_id,
      templateTitle: row.template_title,
      lineId: row.line_id,
      lineText: row.line_text,
      slotSeconds: row.slot_seconds,
      total: row.total_score,
      result: JSON.parse(row.result_json) as CoachResult,
      audioUri: row.audio_uri,
      createdAt: row.created_at,
      location: isValidCoordinate({ latitude: row.latitude ?? undefined, longitude: row.longitude ?? undefined })
        // Eski kayıtlar ~100 m hassasiyetle saklanmıştı; onlar da artık semt düzeyinde görünür.
        ? approximateCoordinate({ latitude: row.latitude as number, longitude: row.longitude as number })
        : null,
    };
  } catch {
    // Bozuk bir satır geçmiş ekranının tamamını düşürmemeli.
    return null;
  }
}

function deleteAudio(uri: string | null) {
  if (!uri) return;
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch { /* Dosya zaten silinmişse kayıt yine de temizlenir. */ }
}

/** Kaydedicinin önbellekteki dosyasını, sistem temizliğinden etkilenmeyen belge klasörüne kopyalar. */
async function persistAudio(sourceUri: string | null) {
  if (!sourceUri) return null;
  try {
    const folder = new Directory(Paths.document, AUDIO_FOLDER);
    if (!folder.exists) folder.create({ idempotent: true, intermediates: true });
    const extension = sourceUri.split(/[?#]/)[0].match(/\.[a-z0-9]{2,4}$/i)?.[0] ?? '.m4a';
    const destination = new File(folder, `attempt-${Date.now()}${extension}`);
    await new File(sourceUri).copy(destination);
    return destination.uri;
  } catch {
    // Ses kopyalanamazsa puan yine kaydedilir; yalnızca tekrar dinleme olmaz.
    return null;
  }
}

export async function saveCoachAttempt(attempt: NewCoachAttempt): Promise<CoachAttempt> {
  const db = await getDatabase();
  const audioUri = await persistAudio(attempt.sourceUri);
  const createdAt = new Date().toISOString();
  const { scores } = attempt.result;
  const location = isValidCoordinate(attempt.location) ? attempt.location : null;
  const inserted = await db.runAsync(
    `INSERT INTO coach_attempts
       (template_id, template_title, line_id, line_text, slot_seconds, total_score,
        fit_score, start_score, tempo_score, level_score, result_json, audio_uri, created_at,
        latitude, longitude)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    attempt.templateId, attempt.templateTitle, attempt.lineId, attempt.lineText,
    attempt.result.slotSeconds, attempt.result.total,
    scores.fit, scores.start, scores.tempo, scores.level,
    JSON.stringify(attempt.result), audioUri, createdAt,
    location?.latitude ?? null, location?.longitude ?? null,
  );
  await pruneOldAttempts();
  return {
    id: inserted.lastInsertRowId,
    templateId: attempt.templateId,
    templateTitle: attempt.templateTitle,
    lineId: attempt.lineId,
    lineText: attempt.lineText,
    slotSeconds: attempt.result.slotSeconds,
    total: attempt.result.total,
    result: attempt.result,
    audioUri,
    createdAt,
    location,
  };
}

async function pruneOldAttempts() {
  const db = await getDatabase();
  const stale = await db.getAllAsync<{ id: number; audio_uri: string | null }>(
    'SELECT id, audio_uri FROM coach_attempts ORDER BY created_at DESC, id DESC LIMIT -1 OFFSET ?',
    MAX_STORED_ATTEMPTS,
  );
  if (!stale.length) return;
  stale.forEach((row) => deleteAudio(row.audio_uri));
  await db.runAsync(`DELETE FROM coach_attempts WHERE id IN (${stale.map(() => '?').join(',')})`, ...stale.map((row) => row.id));
}

export async function listCoachAttempts(): Promise<CoachAttempt[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<AttemptRow>(
    `SELECT id, template_id, template_title, line_id, line_text, slot_seconds, total_score,
            result_json, audio_uri, created_at, latitude, longitude
       FROM coach_attempts
      ORDER BY created_at DESC, id DESC`,
  );
  return rows.map(toAttempt).filter((attempt): attempt is CoachAttempt => attempt !== null);
}

export async function deleteCoachAttempt(id: number) {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ audio_uri: string | null }>('SELECT audio_uri FROM coach_attempts WHERE id = ?', id);
  deleteAudio(row?.audio_uri ?? null);
  await db.runAsync('DELETE FROM coach_attempts WHERE id = ?', id);
}

export async function clearCoachAttempts() {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{ audio_uri: string | null }>('SELECT audio_uri FROM coach_attempts');
  rows.forEach((row) => deleteAudio(row.audio_uri));
  await db.runAsync('DELETE FROM coach_attempts');
}
