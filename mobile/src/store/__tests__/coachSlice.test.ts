import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { configureStore } from '@reduxjs/toolkit';

import { analyzeTake } from '@/lib/coach/analysis';
import * as attemptLocation from '@/lib/coach/attempt-location';
import * as history from '@/lib/coach/history';
import type { CoachAttempt } from '@/lib/coach/history';

import {
  clearCoachLocations,
  coachLineKey,
  coachReducer,
  countdownStarted,
  countdownTicked,
  COUNTDOWN_FROM,
  loadCoachHistory,
  recordCoachAttempt,
  recordingStarted,
  removeCoachAttempt,
  selectCoachMapPins,
  selectCoachSummary,
  sessionReset,
  takeAnalyzed,
} from '../coachSlice';

// SQLite ve dosya sistemi native modüldür; slice testleri yalnızca Redux mantığını doğrular.
jest.mock('@/lib/coach/history', () => ({
  listCoachAttempts: jest.fn(),
  saveCoachAttempt: jest.fn(),
  deleteCoachAttempt: jest.fn(),
  clearCoachAttempts: jest.fn(),
}));
const mockHistory = jest.mocked(history);
// expo-location native modüldür; konum yakalama burada taklit edilir.
jest.mock('@/lib/coach/attempt-location', () => ({
  captureAttemptLocation: jest.fn(),
  clearAttemptLocations: jest.fn(),
}));
const mockLocation = jest.mocked(attemptLocation);

const result = analyzeTake({ samples: [], recordingSeconds: 2, slotSeconds: 2, text: 'Merhaba dünya' });

function attempt(id: number, total: number, lineId = 'l1'): CoachAttempt {
  return { id, templateId: 't1', templateTitle: 'Sahne', lineId, lineText: 'Merhaba', slotSeconds: 2, total, result: { ...result, total }, audioUri: null, createdAt: new Date(2026, 11, id).toISOString(), location: null };
}

const makeStore = () => configureStore({ reducer: { coach: coachReducer } });

describe('coach session', () => {
  it('moves through countdown → recording → analyzed', () => {
    const store = makeStore();
    const key = coachLineKey('t1', 'l1');
    store.dispatch(countdownStarted(key));
    expect(store.getState().coach.session).toEqual({ phase: 'countdown', lineKey: key, countdown: COUNTDOWN_FROM });
    store.dispatch(countdownTicked());
    expect(store.getState().coach.session.countdown).toBe(COUNTDOWN_FROM - 1);
    store.dispatch(recordingStarted());
    expect(store.getState().coach.session.phase).toBe('recording');
    store.dispatch(takeAnalyzed({ lineKey: key, result }));
    expect(store.getState().coach.session.phase).toBe('idle');
    expect(store.getState().coach.results[key]).toEqual(result);
  });

  it('ignores a recording start without an active line and resets on cancel', () => {
    const store = makeStore();
    store.dispatch(recordingStarted());
    expect(store.getState().coach.session.phase).toBe('idle');
    store.dispatch(countdownStarted('t1:l1'));
    store.dispatch(sessionReset());
    expect(store.getState().coach.session).toEqual({ phase: 'idle', lineKey: null, countdown: 0 });
  });
});

describe('coach history thunks', () => {
  beforeEach(() => { jest.clearAllMocks(); });

  it('loads history from the local database', async () => {
    mockHistory.listCoachAttempts.mockResolvedValue([attempt(2, 80), attempt(1, 60)]);
    const store = makeStore();
    await store.dispatch(loadCoachHistory());
    expect(store.getState().coach.history.status).toBe('ready');
    expect(store.getState().coach.history.items.map((item) => item.id)).toEqual([2, 1]);
  });

  it('surfaces a readable error when the database fails', async () => {
    mockHistory.listCoachAttempts.mockRejectedValue(new Error('disk dolu'));
    const store = makeStore();
    await store.dispatch(loadCoachHistory());
    expect(store.getState().coach.history).toMatchObject({ status: 'error', error: 'disk dolu' });
  });

  it('prepends saved attempts and removes deleted ones', async () => {
    mockHistory.saveCoachAttempt.mockResolvedValue(attempt(3, 90));
    mockHistory.deleteCoachAttempt.mockResolvedValue();
    const store = makeStore();
    await store.dispatch(recordCoachAttempt({ templateId: 't1', templateTitle: 'Sahne', lineId: 'l1', lineText: 'Merhaba', result, sourceUri: 'file:///cache/a.m4a' }));
    expect(store.getState().coach.history.items[0].id).toBe(3);
    await store.dispatch(removeCoachAttempt(3));
    expect(store.getState().coach.history.items).toHaveLength(0);
    expect(mockHistory.deleteCoachAttempt).toHaveBeenCalledWith(3);
  });
});

describe('selectCoachSummary', () => {
  it('summarizes attempts and measures improvement between first and last five', async () => {
    // En yeniden en eskiye: son 5 deneme 90, ilk 5 deneme 50.
    const items = [...[10, 9, 8, 7, 6].map((id) => attempt(id, 90)), ...[5, 4, 3, 2, 1].map((id) => attempt(id, 50, 'l2'))];
    mockHistory.listCoachAttempts.mockResolvedValue(items);
    const store = makeStore();
    await store.dispatch(loadCoachHistory());
    const summary = selectCoachSummary(store.getState());
    expect(summary).toMatchObject({ attempts: 10, average: 70, best: 90, improvement: 40 });
    expect(summary.trend[0].id).toBe(1);
    expect(summary.bestByLine).toEqual({ 't1:l1': 90, 't1:l2': 50 });
    // Memoize: aynı state için aynı nesne döner.
    expect(selectCoachSummary(store.getState())).toBe(summary);
  });

  it('does not report improvement with too few attempts', () => {
    expect(selectCoachSummary(makeStore().getState()).improvement).toBeNull();
  });
});

describe('recording map', () => {
  beforeEach(() => { jest.clearAllMocks(); });

  it('attaches the captured location when saving an attempt', async () => {
    const coordinate = { latitude: 41.015, longitude: 28.979 };
    mockLocation.captureAttemptLocation.mockResolvedValue(coordinate);
    mockHistory.saveCoachAttempt.mockResolvedValue({ ...attempt(4, 88), location: coordinate });
    const store = makeStore();
    await store.dispatch(recordCoachAttempt({ templateId: 't1', templateTitle: 'Sahne', lineId: 'l1', lineText: 'Merhaba', result, sourceUri: null }));
    expect(mockHistory.saveCoachAttempt).toHaveBeenCalledWith(expect.objectContaining({ location: coordinate }));
  });

  it('still saves the attempt when no location is available', async () => {
    mockLocation.captureAttemptLocation.mockResolvedValue(null);
    mockHistory.saveCoachAttempt.mockResolvedValue(attempt(5, 70));
    const store = makeStore();
    await store.dispatch(recordCoachAttempt({ templateId: 't1', templateTitle: 'Sahne', lineId: 'l1', lineText: 'Merhaba', result, sourceUri: null }));
    expect(store.getState().coach.history.items[0].id).toBe(5);
    expect(mockHistory.saveCoachAttempt).toHaveBeenCalledWith(expect.objectContaining({ location: null }));
  });

  it('turns located attempts into map pins and clears them on request', async () => {
    mockHistory.listCoachAttempts.mockResolvedValue([
      { ...attempt(2, 90), location: { latitude: 41, longitude: 29 } },
      attempt(1, 40),
    ]);
    mockLocation.clearAttemptLocations.mockResolvedValue();
    const store = makeStore();
    await store.dispatch(loadCoachHistory());
    expect(selectCoachMapPins(store.getState())).toEqual([
      expect.objectContaining({ id: 2, latitude: 41, longitude: 29, total: 90, title: 'Sahne' }),
    ]);
    await store.dispatch(clearCoachLocations());
    expect(selectCoachMapPins(store.getState())).toEqual([]);
    expect(store.getState().coach.history.items).toHaveLength(2);
  });
});
