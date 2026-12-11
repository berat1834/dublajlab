import { createAsyncThunk, createSelector, createSlice, type PayloadAction } from '@reduxjs/toolkit';

import type { CoachResult } from '@/lib/coach/analysis';
import { captureAttemptLocation, clearAttemptLocations } from '@/lib/coach/attempt-location';
import { clearCoachAttempts, deleteCoachAttempt, listCoachAttempts, saveCoachAttempt, type CoachAttempt, type NewCoachAttempt } from '@/lib/coach/history';

export type CoachPhase = 'idle' | 'countdown' | 'recording';
type LoadStatus = 'idle' | 'loading' | 'ready' | 'error';

export type CoachState = {
  /** Aynı anda yalnızca bir replik kaydedilebilir; oturum bu repliği izler. */
  session: { phase: CoachPhase; lineKey: string | null; countdown: number };
  /** Bu oturumda her repliğin son analizi; anahtar `sahneId:replikId`. */
  results: Record<string, CoachResult>;
  history: { items: CoachAttempt[]; status: LoadStatus; error: string | null };
};

export const COUNTDOWN_FROM = 3;

export const coachLineKey = (templateId: string, lineId: string) => `${templateId}:${lineId}`;

const initialState: CoachState = {
  session: { phase: 'idle', lineKey: null, countdown: 0 },
  results: {},
  history: { items: [], status: 'idle', error: null },
};

const errorMessage = (reason: { message?: string }) => reason.message || 'Koç geçmişi okunamadı.';

export const loadCoachHistory = createAsyncThunk('coach/loadHistory', () => listCoachAttempts());
export const recordCoachAttempt = createAsyncThunk('coach/recordAttempt', async (attempt: NewCoachAttempt) => (
  // Konum yalnızca kullanıcı kayıt haritasını açtıysa eklenir; alınamazsa deneme yine kaydedilir.
  saveCoachAttempt({ ...attempt, location: await captureAttemptLocation() })
));
export const removeCoachAttempt = createAsyncThunk('coach/removeAttempt', async (id: number) => { await deleteCoachAttempt(id); return id; });
export const clearCoachHistory = createAsyncThunk('coach/clearHistory', () => clearCoachAttempts());
export const clearCoachLocations = createAsyncThunk('coach/clearLocations', () => clearAttemptLocations());

const coachSlice = createSlice({
  name: 'coach',
  initialState,
  reducers: {
    countdownStarted: (state, action: PayloadAction<string>) => {
      state.session = { phase: 'countdown', lineKey: action.payload, countdown: COUNTDOWN_FROM };
    },
    countdownTicked: (state) => {
      if (state.session.phase === 'countdown') state.session.countdown = Math.max(0, state.session.countdown - 1);
    },
    recordingStarted: (state) => {
      if (state.session.lineKey) state.session = { ...state.session, phase: 'recording', countdown: 0 };
    },
    takeAnalyzed: (state, action: PayloadAction<{ lineKey: string; result: CoachResult }>) => {
      state.results[action.payload.lineKey] = action.payload.result;
      state.session = initialState.session;
    },
    /** Kayıt iptal edildiğinde ya da ekrandan çıkıldığında. */
    sessionReset: (state) => {
      state.session = initialState.session;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(loadCoachHistory.pending, (state) => {
        state.history.status = 'loading';
        state.history.error = null;
      })
      .addCase(loadCoachHistory.fulfilled, (state, action) => {
        state.history = { items: action.payload, status: 'ready', error: null };
      })
      .addCase(loadCoachHistory.rejected, (state, action) => {
        state.history.status = 'error';
        state.history.error = errorMessage(action.error);
      })
      .addCase(recordCoachAttempt.fulfilled, (state, action) => {
        state.history.items = [action.payload, ...state.history.items.filter((item) => item.id !== action.payload.id)];
      })
      .addCase(removeCoachAttempt.fulfilled, (state, action) => {
        state.history.items = state.history.items.filter((item) => item.id !== action.payload);
      })
      .addCase(clearCoachHistory.fulfilled, (state) => {
        state.history.items = [];
      })
      .addCase(clearCoachLocations.fulfilled, (state) => {
        state.history.items.forEach((item) => { item.location = null; });
      });
  },
});

export const { countdownStarted, countdownTicked, recordingStarted, takeAnalyzed, sessionReset } = coachSlice.actions;
export const coachReducer = coachSlice.reducer;

type WithCoach = { coach: CoachState };

export const selectCoachSession = (state: WithCoach) => state.coach.session;
export const selectCoachResults = (state: WithCoach) => state.coach.results;
export const selectCoachHistory = (state: WithCoach) => state.coach.history;

export type MapPin = {
  id: number;
  latitude: number;
  longitude: number;
  total: number;
  title: string;
  lineText: string;
  createdAt: string;
};

/** Kayıt haritasının iğneleri: yalnızca konumu olan denemeler, en yeniden eskiye. */
export const selectCoachMapPins = createSelector([(state: WithCoach) => state.coach.history.items], (items): MapPin[] => (
  items.flatMap((item) => item.location ? [{
    id: item.id,
    latitude: item.location.latitude,
    longitude: item.location.longitude,
    total: item.total,
    title: item.templateTitle,
    lineText: item.lineText,
    createdAt: item.createdAt,
  }] : [])
));

export type CoachSummary = {
  attempts: number;
  average: number;
  best: number;
  /** Son 5 denemenin ortalaması ile ilk 5 denemenin ortalaması arasındaki fark. */
  improvement: number | null;
  /** Grafik için en eski → en yeni sıralı son 12 skor. */
  trend: { id: number; total: number }[];
  bestByLine: Record<string, number>;
};

/** Memoize edilir: geçmiş değişmedikçe yeniden hesaplanmaz ve aynı nesneyi döndürür. */
export const selectCoachSummary = createSelector([(state: WithCoach) => state.coach.history.items], (items): CoachSummary => {
  const bestByLine: Record<string, number> = {};
  for (const item of items) {
    const key = coachLineKey(item.templateId, item.lineId);
    bestByLine[key] = Math.max(bestByLine[key] ?? 0, item.total);
  }
  if (!items.length) return { attempts: 0, average: 0, best: 0, improvement: null, trend: [], bestByLine };
  const totals = items.map((item) => item.total);
  const mean = (values: number[]) => Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
  // Liste en yeniden en eskiye sıralıdır.
  const improvement = items.length >= 6 ? mean(totals.slice(0, 5)) - mean(totals.slice(-5)) : null;
  return {
    attempts: items.length,
    average: mean(totals),
    best: Math.max(...totals),
    improvement,
    trend: items.slice(0, 12).reverse().map((item) => ({ id: item.id, total: item.total })),
    bestByLine,
  };
});
