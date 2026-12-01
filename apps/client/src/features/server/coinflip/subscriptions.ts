import { store } from '@/features/store';
import { getTRPCClient } from '@/lib/trpc';
import type { TCoinflipStateUpdate } from '@caesar/shared/games/coinflip';
import { coinflipSliceActions } from './slice';

const subscribeToCoinflip = () => {
    const trpc = getTRPCClient();

    const stateSub = trpc.coinflip.onStateUpdate.subscribe(undefined, {
        onData: (state: TCoinflipStateUpdate) => {
            store.dispatch(coinflipSliceActions.setStateUpdate(state));
        },
        onError: (err) => console.error('coinflip.onStateUpdate error:', err)
    });

    return () => {
        stateSub.unsubscribe();
    };
};

export { subscribeToCoinflip };
