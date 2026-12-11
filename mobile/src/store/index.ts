import { configureStore, createSlice, type PayloadAction } from '@reduxjs/toolkit';
import { useDispatch, useSelector, type TypedUseSelectorHook } from 'react-redux';

import { coachReducer } from './coachSlice';

export type PendingVideo = {
  uri: string;
  name: string;
  mimeType: string;
  source: 'camera';
};

type MediaDraftState = {
  pendingVideo: PendingVideo | null;
};

const initialState: MediaDraftState = {
  pendingVideo: null,
};

const mediaDraftSlice = createSlice({
  name: 'mediaDraft',
  initialState,
  reducers: {
    setPendingVideo: (state, action: PayloadAction<PendingVideo>) => {
      state.pendingVideo = action.payload;
    },
    clearPendingVideo: (state) => {
      state.pendingVideo = null;
    },
  },
});

export const { setPendingVideo, clearPendingVideo } = mediaDraftSlice.actions;

export const store = configureStore({
  reducer: {
    mediaDraft: mediaDraftSlice.reducer,
    coach: coachReducer,
  },
});

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;

export const useAppDispatch = useDispatch.withTypes<AppDispatch>();
export const useAppSelector: TypedUseSelectorHook<RootState> = useSelector;
