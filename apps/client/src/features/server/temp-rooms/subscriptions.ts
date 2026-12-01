import { store } from '@/features/store';
import { queryClient } from '@/lib/query-client';
import { getTRPCClient } from '@/lib/trpc';
import { onEvent, unsubscribeAll } from '../on-event';
import { serverSliceActions } from '../slice';

export const TEMP_ROOMS_QUERY_KEY = ['temp-rooms'];

// on both sockets: who is in the room we are in, by name
const subscribeToTempRoomParticipants = () =>
    onEvent(
        'tempRooms.onParticipants',
        getTRPCClient().tempRooms.onParticipants,
        (data) =>
            store.dispatch(serverSliceActions.setTempRoomParticipants(data))
    );

// members only: a room we may list (ours, or any with MANAGE_TEMP_ROOMS)
// opened, closed or changed occupants. The event carries nothing to show:
// the list is refetched, and the server filters it again.
const subscribeToTempRooms = () =>
    unsubscribeAll(
        subscribeToTempRoomParticipants(),
        onEvent(
            'tempRooms.onChanged',
            getTRPCClient().tempRooms.onChanged,
            () =>
                void queryClient.invalidateQueries({
                    queryKey: TEMP_ROOMS_QUERY_KEY
                })
        )
    );

export { subscribeToTempRoomParticipants, subscribeToTempRooms };
