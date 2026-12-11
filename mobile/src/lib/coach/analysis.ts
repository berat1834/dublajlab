/**
 * Dublaj Koçu analiz motoru.
 *
 * Kayıt sırasında mikrofondan ~100 ms aralıkla okunan ses seviyesi (dBFS) örneklerini
 * kullanarak konuşmanın nerede başlayıp bittiğini bulur ve repliğin videoya nasıl
 * oturacağını puanlar. Saf TypeScript'tir; native modüle bağlı değildir ve birim
 * testleriyle doğrulanır.
 *
 * Backend her kaydı repliğin başlangıç anına yerleştirir ve aralık uzunluğunda keser
 * (ffmpeg `atrim=0:slot` + `adelay=start`). Bu yüzden:
 *  - kaydın başındaki sessizlik sesi videoda geciktirir (dudaklardan sonra duyulur),
 *  - aralığı aşan konuşma final videoda kesilir.
 * Puanlar doğrudan bu iki gerçeğe göre hesaplanır.
 */

export type LevelSample = {
  /** Kayıt başlangıcından itibaren milisaniye. */
  t: number;
  /** Ses seviyesi, dBFS (0 en yüksek; -160 sessizlik). */
  db: number;
};

export type CoachInput = {
  samples: LevelSample[];
  recordingSeconds: number;
  slotSeconds: number;
  text: string;
};

export type CoachScores = {
  /** Konuşmanın aralığa sığması; kesilen kısım puanı düşürür. */
  fit: number;
  /** Konuşmanın kayıt başlar başlamaz gelmesi. Ölçüm yoksa null. */
  start: number | null;
  /** Aralığın ne kadarının konuşmayla dolduğu. */
  tempo: number;
  /** Ses seviyesi ve patlama (clipping). Ölçüm yoksa null. */
  level: number | null;
};

export type CoachResult = {
  version: 1;
  total: number;
  verdict: string;
  scores: CoachScores;
  tips: string[];
  meteringAvailable: boolean;
  speechDetected: boolean;
  recordingSeconds: number;
  slotSeconds: number;
  speechStart: number;
  speechEnd: number;
  speechSeconds: number;
  /** Final videoda kesilecek konuşma süresi (sn). */
  cutSeconds: number;
  averageDb: number | null;
  silenceRatio: number;
  clippingRatio: number;
  charsPerSecond: number | null;
  targetCharsPerSecond: number | null;
  /** 0–1 arası çubuk yükseklikleri; dalga formu çizimi için. */
  waveform: number[];
};

export const WAVEFORM_BARS = 48;
export const SCORE_WEIGHTS = { fit: 0.35, start: 0.25, tempo: 0.2, level: 0.2 } as const;

const FLOOR_DB = -70;
const CLIP_DB = -1;
const QUIET_SPEECH_DB = -32;
const SILENT_SPEECH_DB = -48;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const round1 = (value: number) => Math.round(value * 10) / 10;

/** Doğrusal geçiş: `full` değerine kadar 100, `zero` değerinde 0. */
function ramp(value: number, full: number, zero: number) {
  if (full === zero) return value <= full ? 100 : 0;
  return Math.round(clamp(((zero - value) / (zero - full)) * 100, 0, 100));
}

/** Türkçe karakterler dahil harf ve rakamları sayar; noktalama ve boşluk tempo hesabına girmez. */
export function countSpokenCharacters(text: string) {
  return text.match(/[0-9a-zA-ZçğıöşüÇĞİÖŞÜâîûÂÎÛ]/g)?.length ?? 0;
}

/** Konuşma sayılabilecek en düşük ortalama seviye; düz (dinamiksiz) kayıtları ayırmak için. */
const FLAT_SPEECH_MIN_DB = -40;

/**
 * Konuşma eşiği: ortam gürültüsünün 12 dB üstü, -50 ile -20 dB arasında sınırlı.
 *
 * Gürültü tabanı en sessiz üç örneğin ortalamasıdır. Kayıtta neredeyse her zaman kısa bir
 * sessizlik vardır (başlarken tepki süresi, bitirirken düğmeye uzanma); yüzdelik yerine en
 * sessiz örnekler kullanılır, çünkü kişi kaydın çoğunda konuşuyorsa yüzdelik konuşmanın
 * kendisine denk gelir. Tek bir sıfır okuması ortalamayı ancak sınırlı ölçüde aşağı çeker.
 *
 * Seviye kayıt boyunca neredeyse sabitse (aralık < 6 dB) bu ya kesintisiz konuşmadır ya da
 * yalnızca gürültüdür; mutlak seviyeye göre karar verilir.
 */
export function speechThreshold(levels: number[]) {
  if (!levels.length) return -20;
  const sorted = [...levels].sort((a, b) => a - b);
  const quietest = sorted.slice(0, 3);
  const floor = quietest.reduce((sum, value) => sum + value, 0) / quietest.length;
  const peak = sorted[sorted.length - 1];
  if (peak - floor < 6) {
    return peak >= FLAT_SPEECH_MIN_DB ? clamp(floor - 1, -50, -20) : Math.max(peak + 1, -50);
  }
  return clamp(floor + 12, -50, -20);
}

type SpeechWindow = { startMs: number; endMs: number; startIndex: number; endIndex: number };

/** Tek bir tık sesi konuşma sayılmasın diye en az iki ardışık örnek eşiği geçmelidir. */
export function detectSpeech(samples: LevelSample[], threshold: number): SpeechWindow | null {
  let startIndex = -1;
  for (let index = 0; index < samples.length - 1; index += 1) {
    if (samples[index].db >= threshold && samples[index + 1].db >= threshold) { startIndex = index; break; }
  }
  if (startIndex < 0) return null;
  let endIndex = startIndex + 1;
  for (let index = samples.length - 1; index > startIndex; index -= 1) {
    if (samples[index].db >= threshold && samples[index - 1].db >= threshold) { endIndex = index; break; }
  }
  // Her örnek kendinden önceki aralığın tepe seviyesidir; konuşma önceki örnek anında başlamıştır.
  const startMs = startIndex > 0 ? samples[startIndex - 1].t : 0;
  return { startMs, endMs: samples[endIndex].t, startIndex, endIndex };
}

export function buildWaveform(samples: LevelSample[], recordingSeconds: number, bars = WAVEFORM_BARS) {
  const heights = new Array<number>(bars).fill(0);
  const totalMs = Math.max(recordingSeconds * 1000, samples[samples.length - 1]?.t ?? 0, 1);
  for (const sample of samples) {
    const index = Math.min(bars - 1, Math.floor((sample.t / totalMs) * bars));
    heights[index] = Math.max(heights[index], clamp((sample.db - FLOOR_DB) / -FLOOR_DB, 0, 1));
  }
  return heights.map((height) => Math.round(Math.max(0.04, height) * 100) / 100);
}

function weightedTotal(scores: CoachScores) {
  let sum = 0;
  let weight = 0;
  for (const key of Object.keys(SCORE_WEIGHTS) as (keyof CoachScores)[]) {
    const score = scores[key];
    if (score === null) continue;
    sum += score * SCORE_WEIGHTS[key];
    weight += SCORE_WEIGHTS[key];
  }
  return weight ? Math.round(sum / weight) : 0;
}

export function verdictFor(total: number, speechDetected: boolean) {
  if (!speechDetected) return 'Ses algılanmadı';
  if (total >= 85) return 'Harika uyum';
  if (total >= 70) return 'İyi, küçük ayarlar yeter';
  if (total >= 50) return 'Gelişiyor';
  return 'Bir deneme daha';
}

export function analyzeTake({ samples, recordingSeconds, slotSeconds, text }: CoachInput): CoachResult {
  const slot = Math.max(0.1, slotSeconds);
  const recording = Math.max(0.1, recordingSeconds);
  const ordered = samples
    .filter((sample) => Number.isFinite(sample.db) && Number.isFinite(sample.t))
    .map((sample) => ({ t: sample.t, db: clamp(sample.db, FLOOR_DB, 0) }))
    .sort((a, b) => a.t - b.t);
  const characters = countSpokenCharacters(text);
  const targetCharsPerSecond = characters ? round1(characters / slot) : null;
  const meteringAvailable = ordered.length >= 3 && ordered.some((sample) => sample.db > FLOOR_DB);

  const base = {
    version: 1 as const,
    meteringAvailable,
    recordingSeconds: round1(recording),
    slotSeconds: round1(slot),
    targetCharsPerSecond,
    waveform: buildWaveform(ordered, recording),
  };

  if (!meteringAvailable) {
    // Ölçüm alınamadıysa (ör. web) bütün kayıt konuşma kabul edilir; yalnızca süre puanlanır.
    const cutSeconds = Math.max(0, recording - slot);
    const scores: CoachScores = {
      fit: ramp(cutSeconds, 0, slot * 0.5),
      start: null,
      tempo: ramp(-Math.min(recording / slot, 1), -0.75, -0.25),
      level: null,
    };
    const total = weightedTotal(scores);
    const tips = cutSeconds > 0.1
      ? [`Kayıt aralıktan ${cutSeconds.toFixed(1)} sn uzun; fazlası videoda kesilir.`]
      : recording / slot < 0.75 ? ['Kayıt aralığı tam doldurmuyor; biraz daha yavaş okuyabilirsin.'] : ['Kayıt süresi aralığa uyuyor.'];
    return {
      ...base, total, verdict: verdictFor(total, true), scores, tips, speechDetected: true,
      speechStart: 0, speechEnd: round1(recording), speechSeconds: round1(recording), cutSeconds: round1(cutSeconds),
      averageDb: null, silenceRatio: 0, clippingRatio: 0,
      charsPerSecond: characters ? round1(characters / recording) : null,
    };
  }

  const threshold = speechThreshold(ordered.map((sample) => sample.db));
  const speech = detectSpeech(ordered, threshold);
  if (!speech) {
    const scores: CoachScores = { fit: 0, start: 0, tempo: 0, level: 0 };
    return {
      ...base, total: 0, verdict: verdictFor(0, false), scores,
      tips: ['Konuşma algılanmadı. Mikrofonu kapatan bir şey olmadığından emin ol ve telefona daha yakın konuş.'],
      speechDetected: false, speechStart: 0, speechEnd: 0, speechSeconds: 0, cutSeconds: 0,
      averageDb: null, silenceRatio: 1, clippingRatio: 0, charsPerSecond: null,
    };
  }

  const speechStart = speech.startMs / 1000;
  const speechEnd = speech.endMs / 1000;
  const speechSeconds = Math.max(0.1, speechEnd - speechStart);
  const cutSeconds = Math.max(0, speechEnd - slot);
  const window = ordered.slice(speech.startIndex, speech.endIndex + 1);
  const voiced = window.filter((sample) => sample.db >= threshold);
  const averageDb = voiced.reduce((sum, sample) => sum + sample.db, 0) / Math.max(1, voiced.length);
  const silenceRatio = 1 - voiced.length / Math.max(1, window.length);
  const clippingRatio = window.filter((sample) => sample.db >= CLIP_DB).length / Math.max(1, window.length);
  const fillRatio = Math.min(speechSeconds, slot) / slot;

  const scores: CoachScores = {
    fit: ramp(cutSeconds, 0, slot * 0.5),
    start: ramp(speechStart, 0.25, 1.25),
    tempo: ramp(-fillRatio, -0.75, -0.25),
    level: Math.max(0, ramp(-averageDb, -QUIET_SPEECH_DB, -SILENT_SPEECH_DB) - Math.round(Math.min(40, clippingRatio * 400))),
  };
  const total = weightedTotal(scores);

  const tips: string[] = [];
  if (cutSeconds >= 0.15) tips.push(`Konuşmanın son ${cutSeconds.toFixed(1)} sn'si videoda kesilecek. Daha erken başla ya da biraz hızlı oku.`);
  if (speechStart > 0.4) tips.push(`Sesin kayıttan ${speechStart.toFixed(1)} sn sonra başlıyor; videoda dudaklardan geç duyulur. Geri sayım biter bitmez konuş.`);
  if (fillRatio < 0.7 && cutSeconds < 0.15) tips.push(`Konuşma aralığın yalnızca %${Math.round(fillRatio * 100)}'ini dolduruyor. Daha yavaş ve vurgulu okuyabilirsin.`);
  if (clippingRatio > 0.05) tips.push('Ses yer yer patlıyor. Telefonu ağzından biraz uzaklaştır.');
  else if (averageDb < QUIET_SPEECH_DB) tips.push('Sesin kısık geliyor. Telefona biraz yaklaş ya da daha güçlü konuş.');
  if (silenceRatio > 0.35) tips.push('Replik ortasında uzun duraklamalar var; cümleyi tek nefeste okumayı dene.');
  if (!tips.length) tips.push('Zamanlama ve ses seviyesi dengeli. Aynen devam!');

  return {
    ...base, total, verdict: verdictFor(total, true), scores, tips: tips.slice(0, 3), speechDetected: true,
    speechStart: round1(speechStart), speechEnd: round1(speechEnd), speechSeconds: round1(speechSeconds),
    cutSeconds: round1(cutSeconds), averageDb: round1(averageDb),
    silenceRatio: Math.round(silenceRatio * 100) / 100, clippingRatio: Math.round(clippingRatio * 100) / 100,
    charsPerSecond: characters ? round1(characters / speechSeconds) : null,
  };
}
