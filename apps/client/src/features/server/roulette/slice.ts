import { isSameRows } from '@/helpers/is-same-rows';
import {
    type RoulettePhase,
    type TLightningNumber,
    type TRouletteActiveBet,
    type TRouletteRoundHistory,
    type TRouletteStateUpdate
} from '@caesar/shared/games/roulette';
import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

export interface TRouletteState {
    phase: RoulettePhase | null;
    phaseStartedAt: number | null;
    phaseDuration: number | null;
    winningNumber: number | null;
    bets: TRouletteActiveBet[];
    lightningNumbers: TLightningNumber[];
    roundHistory: TRouletteRoundHistory[];
}

const initialState: TRouletteState = {
    phase: null,
    phaseStartedAt: null,
    phaseDuration: null,
    winningNumber: null,
    bets: [],
    lightningNumbers: [],
    roundHistory: []
};

export const rouletteSlice = createSlice({
    name: 'roulette',
    initialState,
    reducers: {
        setStateUpdate: (
            state,
            action: PayloadAction<TRouletteStateUpdate>
        ) => {
            state.phase = action.payload.phase;
            state.phaseStartedAt = action.payload.phaseStartedAt;
            state.phaseDuration = action.payload.phaseDuration;
            state.winningNumber = action.payload.winningNumber;
            if (!isSameRows(state.bets, action.payload.bets)) {
                state.bets = action.payload.bets;
            }
            if (
                !isSameRows(
                    state.lightningNumbers,
                    action.payload.lightningNumbers
                )
            ) {
                state.lightningNumbers = action.payload.lightningNumbers;
            }
        },
        setRoundHistory: (
            state,
            action: PayloadAction<TRouletteRoundHistory[]>
        ) => {
            state.roundHistory = action.payload;
        },
        addRoundToHistory: (
            state,
            action: PayloadAction<{
                winningNumber: number;
                roundId: number;
                lightningNumbers: TLightningNumber[];
            }>
        ) => {
            state.roundHistory.unshift({
                id: action.payload.roundId,
                winningNumber: action.payload.winningNumber,
                createdAt: Date.now(),
                lightningNumbers: action.payload.lightningNumbers
            });
            if (state.roundHistory.length > 50) {
                state.roundHistory.pop();
            }
        }
    }
});

const rouletteSliceActions = rouletteSlice.actions;
const rouletteSliceReducer = rouletteSlice.reducer;

export { rouletteSliceActions, rouletteSliceReducer };
