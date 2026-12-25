import { AxiosError, create, isAxiosError, type Method } from 'axios';

export const API_BASE_URL = (process.env.EXPO_PUBLIC_API_BASE_URL || 'https://api.dublajlab.com.tr').replace(/\/$/, '');
export const REQUEST_TIMEOUT_MS = 20_000;

const TIMEOUT_MESSAGE = 'İstek zaman aşımına uğradı. İnternet bağlantını kontrol edip tekrar dene.';
const NETWORK_MESSAGE = 'Sunucuya ulaşılamadı. İnternet bağlantını kontrol edip tekrar dene.';

declare module 'axios' {
  interface AxiosRequestConfig {
    /** Oturum token'ı; interceptor bunu Authorization başlığına çevirir. */
    authToken?: string | null;
  }
}

export class ApiError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
    this.name = 'ApiError';
  }
}

// The server's text for fields without an own message; it does not say which field.
const GENERIC_FIELD_MESSAGE = 'Bu alan geçersiz veya eksik.';

type ApiErrorBody = { detail?: unknown; errors?: { message?: string }[] };

/** Backend'in `detail` ya da doğrulama `errors` alanından kullanıcıya gösterilecek mesajı seçer. */
export function messageFromErrorBody(status: number, body: unknown): string {
  const fallback = status >= 500 ? 'Sunucu şu anda yanıt veremiyor.' : 'İstek tamamlanamadı.';
  if (!body || typeof body !== 'object') return fallback;
  const { detail, errors } = body as ApiErrorBody;
  // A form error names the field problem; the general 422 detail does not.
  const fieldMessage = errors?.[0]?.message;
  if (status === 422 && fieldMessage && fieldMessage !== GENERIC_FIELD_MESSAGE) return fieldMessage;
  if (typeof detail === 'string' && detail.trim()) return detail;
  return errors?.[0]?.message || fallback;
}

/** Her hatayı ekranların tek tipte yakalayabileceği bir Error'a çevirir. */
export function normalizeApiError(reason: unknown): Error {
  if (reason instanceof ApiError) return reason;
  if (isAxiosError(reason)) {
    const error = reason as AxiosError;
    if (error.response) return new ApiError(messageFromErrorBody(error.response.status, error.response.data), error.response.status);
    if (error.code === AxiosError.ECONNABORTED || error.code === AxiosError.ETIMEDOUT) return new Error(TIMEOUT_MESSAGE);
    return new Error(NETWORK_MESSAGE);
  }
  return reason instanceof Error ? reason : new Error(String(reason));
}

export const http = create({
  baseURL: API_BASE_URL,
  timeout: REQUEST_TIMEOUT_MS,
  headers: { Accept: 'application/json' },
});

http.interceptors.request.use((config) => {
  if (config.authToken) config.headers.set('Authorization', `Bearer ${config.authToken}`);
  return config;
});

type UnauthorizedListener = (token: string) => void;
let unauthorizedListener: UnauthorizedListener | null = null;

/** Sunucu bir oturumu reddederse (ör. başka cihazdan "her yerden çık") haber verir. */
export function onUnauthorized(listener: UnauthorizedListener) {
  unauthorizedListener = listener;
  return () => { if (unauthorizedListener === listener) unauthorizedListener = null; };
}

http.interceptors.response.use(
  (response) => response,
  (reason: unknown) => {
    if (isAxiosError(reason) && reason.response?.status === 401 && reason.config?.authToken) {
      unauthorizedListener?.(reason.config.authToken);
    }
    return Promise.reject(normalizeApiError(reason));
  },
);

export type RequestOptions = {
  method?: Method;
  body?: unknown;
  token?: string | null;
  /** Uzun süren işler için varsayılan 20 saniyelik sınırın yerine geçer. */
  timeoutMs?: number;
  signal?: AbortSignal;
};

export async function request<T>(path: string, { method = 'GET', body, token, timeoutMs, signal }: RequestOptions = {}): Promise<T> {
  const response = await http.request<T>({ url: path, method, data: body, authToken: token, signal, ...(timeoutMs ? { timeout: timeoutMs } : {}) });
  // 204 yanıtlarında axios boş string döndürür; çağıranlar `undefined` bekler.
  return (response.status === 204 ? undefined : response.data) as T;
}
