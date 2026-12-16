import { describe, expect, it, jest } from '@jest/globals';
import { checkJobWithRetry } from '../job-polling';
import { ApiError } from '../http';

const noWait = async () => {};

describe('checkJobWithRetry', () => {
  it('keeps asking through a short connection drop', async () => {
    const check = jest.fn<() => Promise<unknown>>()
      .mockRejectedValueOnce(new Error('Sunucuya ulaşılamadı.'))
      .mockRejectedValueOnce(new ApiError('Sunucu şu anda yanıt veremiyor.', 502))
      .mockResolvedValueOnce({ status: 'completed' });
    await expect(checkJobWithRetry(check, noWait)).resolves.toEqual({ status: 'completed' });
    expect(check).toHaveBeenCalledTimes(3);
  });

  it('stops at once when the server says the job is unknown', async () => {
    const check = jest.fn<() => Promise<unknown>>().mockRejectedValue(new ApiError('Bu dublaj işi bulunamadı.', 404));
    await expect(checkJobWithRetry(check, noWait)).rejects.toThrow('bulunamadı');
    expect(check).toHaveBeenCalledTimes(1);
  });

  it('gives up after the retries', async () => {
    const check = jest.fn<() => Promise<unknown>>().mockRejectedValue(new Error('Sunucuya ulaşılamadı.'));
    await expect(checkJobWithRetry(check, noWait, 2)).rejects.toThrow('ulaşılamadı');
    expect(check).toHaveBeenCalledTimes(3);
  });
});
