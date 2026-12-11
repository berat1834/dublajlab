import { RecordingPresets, type RecordingOptions } from 'expo-audio';

/**
 * Ölçüm (metering) açık kayıt ayarı; koç ses seviyesini buradan okur.
 * Modül düzeyinde sabit tutulur ki `useAudioRecorder` her render'da yeni kaydedici oluşturmasın.
 */
export const COACH_RECORDING_OPTIONS: RecordingOptions = { ...RecordingPresets.HIGH_QUALITY, isMeteringEnabled: true };

/** Ses seviyesi bu aralıkla okunur; analiz çözünürlüğü ~0,1 sn'dir. */
export const METERING_INTERVAL_MS = 100;

/** 3-2-1 geri sayımında her adımın süresi. */
export const COUNTDOWN_STEP_MS = 700;

/**
 * Titreşim süreleri (ms). Eski Android motorları ~50 ms altını hissettirmeyebilir,
 * bu yüzden en kısa titreşim bile bunun üstünde tutulur.
 */
export const VIBRATION_MS = { tick: 60, go: 120, slotEnd: 250 } as const;

/**
 * Hazır sahnede kayıt, replik aralığı dolduktan bu kadar sonra kendiliğinden durur.
 * Kısa kuyruk, aralığı taşan konuşmanın koç sonucunda kırmızı (kesilecek) görünmesini sağlar;
 * videoda bu kısım zaten kesilir.
 */
export const AUTO_STOP_TAIL_SECONDS = 0.5;
