import { describe, expect, it } from '@jest/globals';

import { analyzeTake, buildWaveform, countSpokenCharacters, detectSpeech, speechThreshold, WAVEFORM_BARS, type LevelSample } from '../analysis';

const STEP_MS = 100;

/** Belirli bir aralıkta konuşma içeren sentetik ölçüm dizisi üretir. */
function take({ seconds, speechFrom, speechTo, speechDb = -18, noiseDb = -55 }: { seconds: number; speechFrom: number; speechTo: number; speechDb?: number; noiseDb?: number }): LevelSample[] {
  const samples: LevelSample[] = [];
  for (let t = STEP_MS; t <= seconds * 1000; t += STEP_MS) {
    const speaking = t > speechFrom * 1000 && t <= speechTo * 1000;
    samples.push({ t, db: speaking ? speechDb : noiseDb });
  }
  return samples;
}

const LINE = 'Bu sahnede hepimiz biraz kahramanız.';

describe('analyzeTake', () => {
  it('rewards speech that starts immediately and fits the slot', () => {
    const result = analyzeTake({ samples: take({ seconds: 2.6, speechFrom: 0.1, speechTo: 2.4 }), recordingSeconds: 2.6, slotSeconds: 2.5, text: LINE });
    expect(result.speechDetected).toBe(true);
    expect(result.cutSeconds).toBe(0);
    expect(result.scores.fit).toBe(100);
    expect(result.scores.start).toBe(100);
    expect(result.total).toBeGreaterThanOrEqual(90);
    expect(result.verdict).toBe('Harika uyum');
    expect(result.tips).toEqual(['Zamanlama ve ses seviyesi dengeli. Aynen devam!']);
  });

  it('reports how much speech the export will cut when the take overruns the slot', () => {
    const result = analyzeTake({ samples: take({ seconds: 3.4, speechFrom: 0.1, speechTo: 3.3 }), recordingSeconds: 3.4, slotSeconds: 2.5, text: LINE });
    expect(result.cutSeconds).toBeCloseTo(0.8, 1);
    expect(result.scores.fit).toBeLessThan(50);
    expect(result.tips[0]).toMatch(/son 0\.8 sn'si videoda kesilecek/);
  });

  it('penalizes a late start because leading silence delays the voice in the video', () => {
    const result = analyzeTake({ samples: take({ seconds: 2.5, speechFrom: 1.0, speechTo: 2.4 }), recordingSeconds: 2.5, slotSeconds: 2.5, text: LINE });
    expect(result.speechStart).toBeCloseTo(1.0, 1);
    expect(result.scores.start).toBeLessThan(40);
    expect(result.tips.some((tip) => tip.includes('geç duyulur'))).toBe(true);
  });

  it('suggests a slower read when speech fills little of the slot', () => {
    const result = analyzeTake({ samples: take({ seconds: 4, speechFrom: 0.1, speechTo: 1.3 }), recordingSeconds: 4, slotSeconds: 4, text: LINE });
    expect(result.scores.tempo).toBeLessThan(20);
    expect(result.tips.some((tip) => tip.includes('yavaş ve vurgulu'))).toBe(true);
  });

  it('flags quiet and clipping voices', () => {
    const quiet = analyzeTake({ samples: take({ seconds: 2.5, speechFrom: 0.1, speechTo: 2.4, speechDb: -40, noiseDb: -65 }), recordingSeconds: 2.5, slotSeconds: 2.5, text: LINE });
    expect(quiet.scores.level).toBeLessThan(60);
    expect(quiet.tips.some((tip) => tip.includes('kısık'))).toBe(true);

    const loud = analyzeTake({ samples: take({ seconds: 2.5, speechFrom: 0.1, speechTo: 2.4, speechDb: -0.5 }), recordingSeconds: 2.5, slotSeconds: 2.5, text: LINE });
    expect(loud.clippingRatio).toBeGreaterThan(0.5);
    expect(loud.tips.some((tip) => tip.includes('patlıyor'))).toBe(true);
  });

  it('detects a take without speech', () => {
    const result = analyzeTake({ samples: take({ seconds: 2, speechFrom: 5, speechTo: 6 }), recordingSeconds: 2, slotSeconds: 2, text: LINE });
    expect(result.speechDetected).toBe(false);
    expect(result.total).toBe(0);
    expect(result.verdict).toBe('Ses algılanmadı');
  });

  it('falls back to duration-only scoring when metering is unavailable', () => {
    const result = analyzeTake({ samples: [], recordingSeconds: 3, slotSeconds: 2.5, text: LINE });
    expect(result.meteringAvailable).toBe(false);
    expect(result.scores.start).toBeNull();
    expect(result.scores.level).toBeNull();
    expect(result.cutSeconds).toBeCloseTo(0.5, 1);
    expect(result.total).toBeGreaterThan(0);
  });

  it('computes pace in spoken characters per second', () => {
    const result = analyzeTake({ samples: take({ seconds: 3, speechFrom: 0, speechTo: 2.9 }), recordingSeconds: 3, slotSeconds: 3, text: LINE });
    expect(result.targetCharsPerSecond).toBeCloseTo(countSpokenCharacters(LINE) / 3, 1);
    expect(result.charsPerSecond).not.toBeNull();
  });
});

describe('building blocks', () => {
  it('counts Turkish letters and ignores punctuation and spaces', () => {
    expect(countSpokenCharacters('Şu, ığdır! 12')).toBe(9);
  });

  it('keeps the speech threshold inside sane bounds', () => {
    expect(speechThreshold([-62, -60, -61, -20, -18])).toBe(-49);
    expect(speechThreshold([-30, -29, -31, -5, -4])).toBe(-20);
  });

  it('treats a flat loud signal as continuous speech and a flat quiet one as noise', () => {
    const continuous = Array.from({ length: 20 }, (_, index) => ({ t: (index + 1) * 100, db: -25 }));
    expect(detectSpeech(continuous, speechThreshold(continuous.map((sample) => sample.db)))).not.toBeNull();
    const hum = Array.from({ length: 20 }, (_, index) => ({ t: (index + 1) * 100, db: -45 }));
    expect(detectSpeech(hum, speechThreshold(hum.map((sample) => sample.db)))).toBeNull();
  });

  it('still finds speech when the speaker talks through almost the whole take', () => {
    const result = analyzeTake({ samples: take({ seconds: 2.5, speechFrom: 0.1, speechTo: 2.4, speechDb: -40, noiseDb: -65 }), recordingSeconds: 2.5, slotSeconds: 2.5, text: LINE });
    expect(result.speechDetected).toBe(true);
    expect(result.speechSeconds).toBeGreaterThan(2);
  });

  it('ignores a single click spike before the real speech', () => {
    const samples: LevelSample[] = [{ t: 100, db: -60 }, { t: 200, db: -5 }, { t: 300, db: -60 }, { t: 400, db: -60 }, { t: 500, db: -15 }, { t: 600, db: -15 }, { t: 700, db: -60 }];
    expect(detectSpeech(samples, -40)?.startMs).toBe(400);
  });

  it('builds a normalized waveform with a fixed bar count', () => {
    const bars = buildWaveform(take({ seconds: 2, speechFrom: 0.5, speechTo: 1.5 }), 2);
    expect(bars).toHaveLength(WAVEFORM_BARS);
    expect(Math.max(...bars)).toBeLessThanOrEqual(1);
    expect(Math.min(...bars)).toBeGreaterThan(0);
  });
});
