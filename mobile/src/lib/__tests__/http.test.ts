import { afterEach, describe, expect, it } from '@jest/globals';
import { AxiosError, type AxiosAdapter, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';

import { ApiError, http, messageFromErrorBody, normalizeApiError, onUnauthorized, REQUEST_TIMEOUT_MS, request } from '../http';

function respond(config: InternalAxiosRequestConfig, status: number, data: unknown): AxiosResponse {
  return { config, status, statusText: String(status), headers: {}, data };
}

/** Gerçek ağa çıkmadan instance'ın interceptor zincirini çalıştırmak için sahte adapter. */
function useAdapter(handler: (config: InternalAxiosRequestConfig) => AxiosResponse | Promise<never>) {
  const seen: InternalAxiosRequestConfig[] = [];
  const adapter: AxiosAdapter = async (config) => {
    seen.push(config);
    const response = await handler(config);
    // axios'un varsayılan validateStatus davranışını taklit eder.
    if (response.status >= 400) throw new AxiosError('fail', AxiosError.ERR_BAD_RESPONSE, config, null, response);
    return response;
  };
  http.defaults.adapter = adapter;
  return seen;
}

describe('messageFromErrorBody', () => {
  it('prefers the backend detail message', () => {
    expect(messageFromErrorBody(429, { detail: 'Bugünlük export hakkınızı doldurdunuz.' })).toBe('Bugünlük export hakkınızı doldurdunuz.');
  });

  it('falls back to the first validation error', () => {
    expect(messageFromErrorBody(422, { errors: [{ message: 'E-posta geçersiz.' }] })).toBe('E-posta geçersiz.');
  });

  it('ignores non-string details such as FastAPI validation arrays', () => {
    expect(messageFromErrorBody(422, { detail: [{ loc: ['body'] }] })).toBe('İstek tamamlanamadı.');
  });

  it('uses a server message for 5xx responses without a body', () => {
    expect(messageFromErrorBody(502, '<html>Bad gateway</html>')).toBe('Sunucu şu anda yanıt veremiyor.');
  });
});

describe('normalizeApiError', () => {
  it('maps timeouts to a friendly message', () => {
    const error = normalizeApiError(new AxiosError('timeout', AxiosError.ECONNABORTED));
    expect(error).not.toBeInstanceOf(ApiError);
    expect(error.message).toMatch(/zaman aşımına/);
  });

  it('maps requests without a response to a connectivity message', () => {
    expect(normalizeApiError(new AxiosError('Network Error', AxiosError.ERR_NETWORK)).message).toMatch(/Sunucuya ulaşılamadı/);
  });

  it('keeps unrelated errors untouched', () => {
    const original = new Error('beklenmeyen');
    expect(normalizeApiError(original)).toBe(original);
  });
});

describe('request', () => {
  const originalAdapter = http.defaults.adapter;
  afterEach(() => { http.defaults.adapter = originalAdapter; });

  it('attaches the bearer token through the interceptor and sends JSON bodies', async () => {
    const seen = useAdapter((config) => respond(config, 200, { id: 'p1' }));
    await expect(request('/api/me/projects/p1', { method: 'PATCH', body: { title: 'Yeni' }, token: 'tkn' })).resolves.toEqual({ id: 'p1' });
    expect(seen[0].headers.get('Authorization')).toBe('Bearer tkn');
    expect(seen[0].method).toBe('patch');
    expect(JSON.parse(seen[0].data as string)).toEqual({ title: 'Yeni' });
  });

  it('does not send an Authorization header without a token', async () => {
    const seen = useAdapter((config) => respond(config, 200, []));
    await request('/api/templates');
    expect(seen[0].headers.get('Authorization')).toBeFalsy();
  });

  it('returns undefined for 204 responses', async () => {
    useAdapter((config) => respond(config, 204, ''));
    await expect(request('/api/me/projects/p1', { method: 'DELETE', token: 'tkn' })).resolves.toBeUndefined();
  });

  it('rejects with ApiError carrying status and backend detail', async () => {
    useAdapter((config) => respond(config, 401, { detail: 'Oturum süresi doldu.' }));
    const failure = request('/api/auth/me', { token: 'expired' });
    await expect(failure).rejects.toBeInstanceOf(ApiError);
    await expect(failure).rejects.toMatchObject({ status: 401, message: 'Oturum süresi doldu.' });
  });

  it('uses the general time limit unless a long job asks for more, and passes the cancel signal', async () => {
    const seen = useAdapter((config) => respond(config, 200, {}));
    const controller = new AbortController();
    await request('/api/templates');
    await request('/api/video/auto-timeline', { method: 'POST', timeoutMs: 90_000, signal: controller.signal });
    expect(seen[0].timeout).toBe(REQUEST_TIMEOUT_MS);
    expect(seen[1].timeout).toBe(90_000);
    expect(seen[1].signal).toBe(controller.signal);
  });
});

describe('onUnauthorized', () => {
  it('reports only a refused session, with its token', async () => {
    const refused: string[] = [];
    const stop = onUnauthorized((token) => refused.push(token));
    useAdapter((config) => respond(config, config.url === '/limit' ? 429 : 401, {}));
    await expect(request('/x', { token: 'T1' })).rejects.toBeInstanceOf(ApiError);
    await expect(request('/x')).rejects.toBeInstanceOf(ApiError);
    await expect(request('/limit', { token: 'T1' })).rejects.toBeInstanceOf(ApiError);
    stop();
    await expect(request('/x', { token: 'T1' })).rejects.toBeInstanceOf(ApiError);
    expect(refused).toEqual(['T1']);
  });
});
