import { describe, expect, it } from '@jest/globals';

import { CAMERA_VIDEO_BITRATE, formatClock, recordingLimits } from '../recording-limits';

const MB = 1024 * 1024;

describe('recordingLimits', () => {
  it('girişli kullanıcıda 60 sn / 50 MB sınırının altında durur', () => {
    expect(recordingLimits(true)).toEqual({ maxDuration: 59, maxFileSize: 48 * MB });
  });

  it('misafir sınırları girişli kullanıcıyı etkilemez', () => {
    expect(recordingLimits(true, { enabled: true, max_video_duration_seconds: 30, max_file_size_mb: 20 }).maxDuration).toBe(59);
  });

  it('misafirde sunucunun bildirdiği sınırı kullanır', () => {
    expect(recordingLimits(false, { enabled: true, max_video_duration_seconds: 20, max_file_size_mb: 10 }))
      .toEqual({ maxDuration: 19, maxFileSize: 8 * MB });
  });

  it('sunucu yanıtı yoksa misafir için 30 sn / 20 MB varsayar', () => {
    expect(recordingLimits(false, null)).toEqual({ maxDuration: 29, maxFileSize: 18 * MB });
  });

  it.each([true, false])('tam süreli çekim boyut sınırına takılmaz (girişli: %s)', (signedIn) => {
    const { maxDuration, maxFileSize } = recordingLimits(signedIn);
    const audioBitrate = 200_000;
    expect((CAMERA_VIDEO_BITRATE + audioBitrate) * maxDuration / 8).toBeLessThan(maxFileSize);
  });
});

it('süreyi dakika:saniye yazar', () => {
  expect([0, 9.9, 59, 65].map(formatClock)).toEqual(['0:00', '0:09', '0:59', '1:05']);
});
