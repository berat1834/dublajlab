import { describe, expect, it } from '@jest/globals';

import { ApiError } from '../http';
import { parseUploadResult, uploadFraction, uploadProgressLabel } from '../upload-progress';

describe('uploadProgressLabel', () => {
  it('shows the sent percentage while bytes are in flight', () => {
    expect(uploadProgressLabel(0)).toBe('Video yükleniyor… %0');
    expect(uploadProgressLabel(0.456)).toBe('Video yükleniyor… %46');
  });

  it('switches to the server check once everything is sent', () => {
    expect(uploadProgressLabel(1)).toBe('Video kontrol ediliyor…');
  });
});

describe('uploadFraction', () => {
  it('caps at 1 and ignores an unknown total', () => {
    expect(uploadFraction(50, 200)).toBe(0.25);
    expect(uploadFraction(210, 200)).toBe(1);
    expect(uploadFraction(10, 0)).toBeNull();
    expect(uploadFraction(10, -1)).toBeNull();
  });
});

describe('parseUploadResult', () => {
  it('returns the parsed body for a 2xx status', () => {
    expect(parseUploadResult<{ video_id: string }>(201, '{"video_id":"abc"}')).toEqual({ video_id: 'abc' });
  });

  it('throws an ApiError with the backend detail', () => {
    const call = () => parseUploadResult(413, '{"detail":"Video süresi izin verilen sınırı aşıyor."}');
    expect(call).toThrow(ApiError);
    expect(call).toThrow('Video süresi izin verilen sınırı aşıyor.');
  });

  it('falls back to a status message for a non-JSON body', () => {
    expect(() => parseUploadResult(502, '<html>Bad gateway</html>')).toThrow('Sunucu şu anda yanıt veremiyor.');
  });
});
