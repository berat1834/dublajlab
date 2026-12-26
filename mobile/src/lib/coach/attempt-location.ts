import * as Location from 'expo-location';

import { getDatabase } from '@/lib/database';

export type Coordinate = { latitude: number; longitude: number };

const SETTING_KEY = 'record_attempt_location';
/** Konum bu hassasiyete yuvarlanır (~1 km); uygulama yalnızca yaklaşık konum izni ister. */
const COORDINATE_DECIMALS = 2;
const LAST_KNOWN_MAX_AGE_MS = 10 * 60 * 1000;
const CURRENT_POSITION_TIMEOUT_MS = 4000;

export function approximateCoordinate(coordinate: Coordinate): Coordinate {
  const factor = 10 ** COORDINATE_DECIMALS;
  return {
    latitude: Math.round(coordinate.latitude * factor) / factor,
    longitude: Math.round(coordinate.longitude * factor) / factor,
  };
}

export function isValidCoordinate(value: Partial<Coordinate> | null | undefined): value is Coordinate {
  return Boolean(
    value
      && typeof value.latitude === 'number' && Number.isFinite(value.latitude) && Math.abs(value.latitude) <= 90
      && typeof value.longitude === 'number' && Number.isFinite(value.longitude) && Math.abs(value.longitude) <= 180,
  );
}

export async function isAttemptLocationEnabled(): Promise<boolean> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM app_settings WHERE key = ?', SETTING_KEY);
  return row?.value === '1';
}

/**
 * Kayıt konumunu açar ya da kapatır. Açarken konum izni istenir; izin verilmezse ayar kapalı kalır.
 * Dönen değer ayarın son durumudur.
 */
export async function setAttemptLocationEnabled(enabled: boolean): Promise<boolean> {
  if (enabled) {
    const permission = await Location.requestForegroundPermissionsAsync();
    if (!permission.granted) return false;
  }
  const db = await getDatabase();
  await db.runAsync(
    'INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    SETTING_KEY,
    enabled ? '1' : '0',
  );
  return enabled;
}

/** Güncel konumu en fazla `timeoutMs` bekler; süre dolarsa null döner ve zamanlayıcıyı temizler. */
async function currentPositionWithin(accuracy: Location.Accuracy, timeoutMs: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Location.getCurrentPositionAsync({ accuracy }),
      new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), timeoutMs); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Güncel konumu önce dengeli doğrulukla (Wi-Fi/baz istasyonu) ister; alınamazsa GPS'i açan
 * yüksek doğrulukla bir kez daha dener. Dengeli istek GPS'i hiç açmaz: Wi-Fi'ı kapalı
 * telefonlarda, kapalı alanda ve emülatörde tek başına "konum yok" hatasıyla biter.
 * İzin yaklaşık olduğu için Android iki durumda da konumu kabalaştırarak verir.
 * Her deneme en fazla `timeoutMs` sürer; ikisi de olmazsa null döner.
 */
export async function findCurrentPosition(timeoutMs: number): Promise<Location.LocationObject | null> {
  for (const accuracy of [Location.Accuracy.Balanced, Location.Accuracy.High]) {
    try {
      const position = await currentPositionWithin(accuracy, timeoutMs);
      if (position) return position;
    } catch {
      // Sonraki doğruluk düzeyi denenir.
    }
  }
  return null;
}

/**
 * Deneme kaydedilirken yaklaşık konumu alır. Ayar kapalıysa, izin yoksa ya da konum birkaç
 * saniyede alınamazsa null döner; kaydı hiçbir koşulda bekletmez veya engellemez.
 * Kayıt anında izin istenmez (kullanıcı ayarı açarken zaten verir).
 */
export async function captureAttemptLocation(): Promise<Coordinate | null> {
  try {
    if (!(await isAttemptLocationEnabled())) return null;
    const permission = await Location.getForegroundPermissionsAsync();
    if (!permission.granted) return null;
    const lastKnown = await Location.getLastKnownPositionAsync({ maxAge: LAST_KNOWN_MAX_AGE_MS });
    const position = lastKnown ?? await findCurrentPosition(CURRENT_POSITION_TIMEOUT_MS);
    if (!position) return null;
    const coordinate = { latitude: position.coords.latitude, longitude: position.coords.longitude };
    return isValidCoordinate(coordinate) ? approximateCoordinate(coordinate) : null;
  } catch {
    return null;
  }
}

/** Kaydedilmiş tüm deneme konumlarını siler; denemeler ve puanlar kalır. */
export async function clearAttemptLocations() {
  const db = await getDatabase();
  await db.runAsync('UPDATE coach_attempts SET latitude = NULL, longitude = NULL');
}
