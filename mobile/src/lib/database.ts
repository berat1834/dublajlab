import * as SQLite from 'expo-sqlite';

const DATABASE_NAME = 'dublajlab-mobile.db';

/**
 * Sıralı şema migration'ları. Dizideki konum, `PRAGMA user_version` değeridir:
 * cihazdaki veritabanı yalnızca henüz uygulanmamış adımları çalıştırır.
 * Var olan bir adım asla değiştirilmez; yeni şema değişikliği sona eklenir.
 */
const MIGRATIONS: string[] = [
  // 1 · Sahne kataloğu önbelleği (önceki sürümlerde migration'sız oluşturuluyordu).
  `CREATE TABLE IF NOT EXISTS scene_cache (
     id INTEGER PRIMARY KEY NOT NULL,
     payload TEXT NOT NULL,
     cached_at TEXT NOT NULL
   );`,
  // 2 · Dublaj Koçu deneme geçmişi. Puanlar sorgulanabilir sütunlarda, tam analiz JSON'da;
  //     ses dosyasının kendisi uygulamanın belge klasöründe, burada yalnızca yolu tutulur.
  `CREATE TABLE IF NOT EXISTS coach_attempts (
     id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
     template_id TEXT NOT NULL,
     template_title TEXT NOT NULL,
     line_id TEXT NOT NULL,
     line_text TEXT NOT NULL,
     slot_seconds REAL NOT NULL,
     total_score INTEGER NOT NULL,
     fit_score INTEGER NOT NULL,
     start_score INTEGER,
     tempo_score INTEGER NOT NULL,
     level_score INTEGER,
     result_json TEXT NOT NULL,
     audio_uri TEXT,
     created_at TEXT NOT NULL
   );
   CREATE INDEX IF NOT EXISTS idx_coach_attempts_created ON coach_attempts (created_at DESC);
   CREATE INDEX IF NOT EXISTS idx_coach_attempts_line ON coach_attempts (template_id, line_id);`,
  // 3 · Kayıt haritası: denemenin yaklaşık konumu (kullanıcı açarsa) ve cihaz ayarları.
  //     Konum yalnızca bu cihazda tutulur, sunucuya gönderilmez.
  `ALTER TABLE coach_attempts ADD COLUMN latitude REAL;
   ALTER TABLE coach_attempts ADD COLUMN longitude REAL;
   CREATE TABLE IF NOT EXISTS app_settings (
     key TEXT PRIMARY KEY NOT NULL,
     value TEXT NOT NULL
   );`,
];

let databasePromise: Promise<SQLite.SQLiteDatabase> | null = null;

async function openAndMigrate() {
  const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const current = row?.user_version ?? 0;
  for (let version = current; version < MIGRATIONS.length; version += 1) {
    await db.withTransactionAsync(async () => {
      await db.execAsync(MIGRATIONS[version]);
      // PRAGMA parametre kabul etmez; değer koddaki sabit bir tam sayıdır.
      await db.execAsync(`PRAGMA user_version = ${version + 1}`);
    });
  }
  return db;
}

/** Uygulama genelinde tek SQLite bağlantısı; ilk çağrıda migration'lar uygulanır. */
export function getDatabase() {
  if (!databasePromise) {
    databasePromise = openAndMigrate().catch((reason: unknown) => {
      // Başarısız açılış önbelleğe alınmaz; sonraki çağrı yeniden dener.
      databasePromise = null;
      throw reason;
    });
  }
  return databasePromise;
}
