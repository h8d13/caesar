import { store } from '@/features/store';
import { getTRPCClient } from '@/lib/trpc';
import { onEvent } from '../on-event';
import { serverSliceActions } from '../slice';

const subscribeToDms = () =>
    onEvent('dms.onRead', getTRPCClient().dms.onRead, (data) =>
        store.dispatch(serverSliceActions.setDmReadByPeer(data))
    );

export { subscribeToDms };
