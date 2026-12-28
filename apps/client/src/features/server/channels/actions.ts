import {
    dmsOpenSelector,
    selectedDmChannelIdSelector
} from '@/features/app/selectors';
import { store } from '@/features/store';
import { getTRPCClient } from '@/lib/trpc';
import type { TChannel, TChannelUserPermissionsMap } from '@caesar/shared';
import { serverSliceActions } from '../slice';
import {
    channelByIdSelector,
    channelReadStateByIdSelector,
    selectedChannelIdSelector
} from './selectors';

// fire-and-forget receipt sync. covers the "open an already-populated
// channel" case that the per-message arrival path misses, so DM_READ
// fires even when the reader navigates back without new traffic.
const notifyServerRead = (channelId: number) => {
    getTRPCClient()
        .channels.markAsRead.mutate({ channelId })
        .catch((e) => console.error('markAsRead on select failed', e));
};

export const addChannelUnreadMention = (channelId: number) => {
    store.dispatch(serverSliceActions.addChannelUnreadMention(channelId));
};

export const setSelectedChannelId = (channelId: number | undefined) => {
    store.dispatch(serverSliceActions.setSelectedChannelId(channelId));

    if (channelId !== undefined) {
        notifyServerRead(channelId);
    }
};

export const setCurrentVoiceChannelId = (channelId: number | undefined) =>
    store.dispatch(serverSliceActions.setCurrentVoiceChannelId(channelId));

export const addChannel = (channel: TChannel) => {
    store.dispatch(serverSliceActions.addChannel(channel));
};

export const updateChannel = (
    channelId: number,
    channel: Partial<TChannel>
) => {
    store.dispatch(serverSliceActions.updateChannel({ channelId, channel }));
};

export const removeChannel = (channelId: number) => {
    store.dispatch(serverSliceActions.removeChannel({ channelId }));
};

export const setChannelPermissions = (
    permissions: TChannelUserPermissionsMap
) => {
    store.dispatch(serverSliceActions.setChannelPermissions(permissions));

    const state = store.getState();
    const selectedChannel = selectedChannelIdSelector(state);

    if (!selectedChannel) return;

    const channel = channelByIdSelector(state, selectedChannel || -1);

    if (!channel?.private) return;

    const canViewChannel =
        permissions[selectedChannel]?.permissions['VIEW_CHANNEL'];

    if (!canViewChannel) {
        setSelectedChannelId(undefined);
    }
};

export const setChannelReadState = (
    channelId: number,
    payload: {
        count?: number;
        delta?: number;
    }
) => {
    const state = store.getState();
    const selectedChannel = selectedChannelIdSelector(state);
    const selectedDmChannel = selectedDmChannelIdSelector(state);
    const dmsOpen = dmsOpenSelector(state);
    const currentCount = channelReadStateByIdSelector(state, channelId);

    let nextCount: number | undefined;

    if (typeof payload.count === 'number') {
        nextCount = payload.count;
    } else if (typeof payload.delta === 'number') {
        nextCount = Math.max(0, currentCount + payload.delta);
    }

    let actualCount = nextCount;

    // The DM channel only counts as "currently viewed" when the DM panel
    // is open. selectedDmChannelId persists across panel close so the user
    // returns to the same conversation, but it must not suppress unread
    // updates while the user is back in the regular channel view.
    // A hidden tab is not viewing anything: what arrives there stays unread
    // until markViewedChannelsAsRead runs on the way back.
    const isViewingChannel =
        !document.hidden &&
        (selectedChannel === channelId ||
            (dmsOpen && selectedDmChannel === channelId));

    if (isViewingChannel) {
        actualCount = 0;

        // markAsRead is sent by the select / arrival paths; sending it here
        // loops
    }

    store.dispatch(
        serverSliceActions.setChannelReadState({
            channelId,
            count: actualCount
        })
    );
};

// The tab is visible again: whatever piled up in the channels on screen
// while it was hidden has now been seen.
const markViewedChannelsAsRead = () => {
    if (document.hidden) return;

    const state = store.getState();
    const viewed = [
        selectedChannelIdSelector(state),
        dmsOpenSelector(state) ? selectedDmChannelIdSelector(state) : undefined
    ];

    for (const channelId of viewed) {
        if (channelId === undefined) continue;
        if (channelReadStateByIdSelector(state, channelId) === 0) continue;

        setChannelReadState(channelId, { count: 0 });
        notifyServerRead(channelId);
    }
};

export const watchPageVisibilityForReadState = () => {
    document.addEventListener('visibilitychange', markViewedChannelsAsRead);

    return () =>
        document.removeEventListener(
            'visibilitychange',
            markViewedChannelsAsRead
        );
};
