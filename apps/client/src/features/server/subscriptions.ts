import { getTRPCClient } from '@/lib/trpc';
import { setPublicServerSettings } from './actions';
import { subscribeToCategories } from './categories/subscriptions';
import { subscribeToChannels } from './channels/subscriptions';
import { subscribeToDms } from './dms/subscriptions';
import { subscribeToEmojis } from './emojis/subscriptions';
import { subscribeToMessages } from './messages/subscriptions';
import { onEvent, unsubscribeAll } from './on-event';
import { subscribeToRoles } from './roles/subscriptions';
import { subscribeToSounds } from './sounds/subscriptions';
import { subscribeToTempRooms } from './temp-rooms/subscriptions';
import { subscribeToUsers } from './users/subscriptions';
import { subscribeToVoice } from './voice/subscriptions';

const subscribeToServer = () =>
    onEvent(
        'others.onServerSettingsUpdate',
        getTRPCClient().others.onServerSettingsUpdate,
        setPublicServerSettings
    );

const initSubscriptions = () =>
    unsubscribeAll(
        subscribeToChannels(),
        subscribeToServer(),
        subscribeToEmojis(),
        subscribeToSounds(),
        subscribeToRoles(),
        subscribeToUsers(),
        subscribeToMessages(),
        subscribeToVoice(),
        subscribeToTempRooms(),
        subscribeToCategories(),
        subscribeToDms()
    );

export { initSubscriptions };
