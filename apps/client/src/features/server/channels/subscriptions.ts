import { store } from '@/features/store';
import { getTRPCClient } from '@/lib/trpc';
import { onEvent, unsubscribeAll } from '../on-event';
import { leaveVoice } from '../voice/actions';
import {
    addChannel,
    addChannelUnreadMention,
    removeChannel,
    setChannelPermissions,
    setChannelReadState,
    updateChannel,
    watchPageVisibilityForReadState
} from './actions';
import { currentVoiceChannelIdSelector } from './selectors';

const subscribeToChannels = () => {
    const { channels } = getTRPCClient();

    return unsubscribeAll(
        onEvent('channels.onCreate', channels.onCreate, addChannel),
        onEvent('channels.onDelete', channels.onDelete, (channelId) => {
            if (currentVoiceChannelIdSelector(store.getState()) === channelId) {
                void leaveVoice({ reason: 'channel_deleted' });
            }

            removeChannel(channelId);
        }),
        onEvent('channels.onUpdate', channels.onUpdate, (channel) =>
            updateChannel(channel.id, channel)
        ),
        onEvent(
            'channels.onPermissionsUpdate',
            channels.onPermissionsUpdate,
            setChannelPermissions
        ),
        onEvent(
            'channels.onReadStateUpdate',
            channels.onReadStateUpdate,
            (data) => setChannelReadState(data.channelId, data)
        ),
        onEvent(
            'channels.onReadStateDelta',
            channels.onReadStateDelta,
            (data) => setChannelReadState(data.channelId, data)
        ),
        onEvent('channels.onMention', channels.onMention, (data) =>
            addChannelUnreadMention(data.channelId)
        ),
        watchPageVisibilityForReadState()
    );
};

export { subscribeToChannels };
