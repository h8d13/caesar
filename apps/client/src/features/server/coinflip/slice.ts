import { isSameRows } from '@/helpers/is-same-rows';
import {
    type TCoinflipChallenge,
    type TCoinflipStateUpdate
} from '@caesar/shared/games/coinflip';
import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

export interface TCoinflipState {
    challenges: TCoinflipChallenge[];
}

const initialState: TCoinflipState = {
    challenges: []
};

export const coinflipSlice = createSlice({
    name: 'coinflip',
    initialState,
    reducers: {
        setStateUpdate: (
            state,
            action: PayloadAction<TCoinflipStateUpdate>
        ) => {
            if (!isSameRows(state.challenges, action.payload.challenges)) {
                state.challenges = action.payload.challenges;
            }
        }
    }
});

const coinflipSliceActions = coinflipSlice.actions;
const coinflipSliceReducer = coinflipSlice.reducer;

export { coinflipSliceActions, coinflipSliceReducer };
