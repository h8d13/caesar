import { isSameRows } from '@/helpers/is-same-rows';
import {
    type CrashPhase,
    type TCrashActiveBet,
    type TCrashRoundHistory,
    type TCrashStateUpdate
} from '@caesar/shared/games/crash';
import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

export interface TCrashState {
    phase: CrashPhase | null;
    multiplier: number;
    phaseStartedAt: number | null;
    phaseDuration: number | null;
    bets: TCrashActiveBet[];
    roundHistory: TCrashRoundHistory[];
}

const initialState: TCrashState = {
    phase: null,
    multiplier: 1,
    phaseStartedAt: null,
    phaseDuration: null,
    bets: [],
    roundHistory: []
};

export const crashSlice = createSlice({
    name: 'crash',
    initialState,
    reducers: {
        setStateUpdate: (state, action: PayloadAction<TCrashStateUpdate>) => {
            state.phase = action.payload.phase;
            state.multiplier = action.payload.multiplier;
            state.phaseStartedAt = action.payload.phaseStartedAt;
            state.phaseDuration = action.payload.phaseDuration;
            if (!isSameRows(state.bets, action.payload.bets)) {
                state.bets = action.payload.bets;
            }
        },
        setRoundHistory: (
            state,
            action: PayloadAction<TCrashRoundHistory[]>
        ) => {
            state.roundHistory = action.payload;
        },
        addRoundToHistory: (
            state,
            action: PayloadAction<{ crashPoint: number; roundId: number }>
        ) => {
            state.roundHistory.unshift({
                id: action.payload.roundId,
                crashPoint: action.payload.crashPoint,
                createdAt: Date.now()
            });
            if (state.roundHistory.length > 50) {
                state.roundHistory.pop();
            }
        }
    }
});

const crashSliceActions = crashSlice.actions;
const crashSliceReducer = crashSlice.reducer;

export { crashSliceActions, crashSliceReducer };
