import { ApiError } from './http';

/** Checks of the same job that may fail in a row (about a minute with the waits). */
export const JOB_CHECK_RETRIES = 8;

/**
 * Asks for a job's state again after a failed check. A phone moving from Wi-Fi to
 * mobile data loses a check or two while the dub keeps rendering on the server, so
 * only a real answer (job unknown, not allowed) ends the wait.
 */
export async function checkJobWithRetry<T>(
  check: () => Promise<T>,
  wait: (milliseconds: number) => Promise<void>,
  retries = JOB_CHECK_RETRIES,
  shouldStop: () => boolean = () => false,
): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await check();
    } catch (reason) {
      // "Too many requests" and timeouts from a proxy are worth another try too.
      const final = reason instanceof ApiError && reason.status < 500 && reason.status !== 408 && reason.status !== 429;
      if (final || attempt >= retries || shouldStop()) throw reason;
      await wait(Math.min(1000 * 2 ** (attempt + 1), 8000));
      if (shouldStop()) throw reason;
    }
  }
}
