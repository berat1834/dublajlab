import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import * as Location from 'expo-location';

import { getDatabase } from '@/lib/database';

import { approximateCoordinate, captureAttemptLocation, findCurrentPosition, isValidCoordinate, setAttemptLocationEnabled } from '../attempt-location';

jest.mock('expo-location', () => ({
  Accuracy: { Balanced: 3, High: 4 },
  requestForegroundPermissionsAsync: jest.fn(),
  getForegroundPermissionsAsync: jest.fn(),
  getLastKnownPositionAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn(),
}));
jest.mock('@/lib/database', () => ({ getDatabase: jest.fn() }));

const location = jest.mocked(Location);
const db = {
  getFirstAsync: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
  runAsync: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
};
const position = (latitude: number, longitude: number) => ({ coords: { latitude, longitude } }) as Location.LocationObject;
const granted = { granted: true } as Location.LocationPermissionResponse;
const denied = { granted: false } as Location.LocationPermissionResponse;

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(getDatabase).mockResolvedValue(db as never);
  db.getFirstAsync.mockResolvedValue({ value: '1' });
});

describe('coordinate helpers', () => {
  it('rounds to about 100 metres', () => {
    expect(approximateCoordinate({ latitude: 41.0151234, longitude: 28.9794567 })).toEqual({ latitude: 41.015, longitude: 28.979 });
  });

  it('rejects missing or out-of-range values', () => {
    expect(isValidCoordinate({ latitude: 41, longitude: 29 })).toBe(true);
    expect(isValidCoordinate({ latitude: 91, longitude: 29 })).toBe(false);
    expect(isValidCoordinate({ latitude: Number.NaN, longitude: 29 })).toBe(false);
    expect(isValidCoordinate(null)).toBe(false);
  });
});

describe('captureAttemptLocation', () => {
  it('returns nothing when the user has not enabled the map', async () => {
    db.getFirstAsync.mockResolvedValue({ value: '0' });
    await expect(captureAttemptLocation()).resolves.toBeNull();
    expect(location.getForegroundPermissionsAsync).not.toHaveBeenCalled();
  });

  it('never prompts for permission while saving an attempt', async () => {
    location.getForegroundPermissionsAsync.mockResolvedValue(denied);
    await expect(captureAttemptLocation()).resolves.toBeNull();
    expect(location.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
  });

  it('uses the last known position, rounded', async () => {
    location.getForegroundPermissionsAsync.mockResolvedValue(granted);
    location.getLastKnownPositionAsync.mockResolvedValue(position(41.0151234, 28.9794567));
    await expect(captureAttemptLocation()).resolves.toEqual({ latitude: 41.015, longitude: 28.979 });
    expect(location.getCurrentPositionAsync).not.toHaveBeenCalled();
  });

  it('gives up quietly when the device cannot provide a position', async () => {
    location.getForegroundPermissionsAsync.mockResolvedValue(granted);
    location.getLastKnownPositionAsync.mockResolvedValue(null);
    location.getCurrentPositionAsync.mockRejectedValue(new Error('GPS kapalı'));
    await expect(captureAttemptLocation()).resolves.toBeNull();
  });
});

describe('setAttemptLocationEnabled', () => {
  it('keeps the setting off when permission is refused', async () => {
    location.requestForegroundPermissionsAsync.mockResolvedValue(denied);
    await expect(setAttemptLocationEnabled(true)).resolves.toBe(false);
    expect(db.runAsync).not.toHaveBeenCalled();
  });

  it('stores the setting when permission is granted', async () => {
    location.requestForegroundPermissionsAsync.mockResolvedValue(granted);
    await expect(setAttemptLocationEnabled(true)).resolves.toBe(true);
    expect(db.runAsync).toHaveBeenCalledWith(expect.stringContaining('app_settings'), 'record_attempt_location', '1');
  });
});

describe('findCurrentPosition', () => {
  it('falls back to GPS accuracy when the balanced request fails', async () => {
    location.getCurrentPositionAsync
      .mockRejectedValueOnce(new Error('Current location is unavailable.'))
      .mockResolvedValueOnce(position(41.0082, 28.9784));
    await expect(findCurrentPosition(1000)).resolves.toEqual(position(41.0082, 28.9784));
    expect(location.getCurrentPositionAsync.mock.calls).toEqual([[{ accuracy: 3 }], [{ accuracy: 4 }]]);
  });

  it('returns null when neither accuracy gives a position', async () => {
    location.getCurrentPositionAsync.mockRejectedValue(new Error('GPS kapalı'));
    await expect(findCurrentPosition(1000)).resolves.toBeNull();
  });
});
