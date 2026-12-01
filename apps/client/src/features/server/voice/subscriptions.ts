import { store } from '@/features/store';
import { getFileUrl } from '@/helpers/get-file-url';
import { getTRPCClient } from '@/lib/trpc';
import { currentVoiceChannelIdSelector } from '../channels/selectors';
import { onEvent, unsubscribeAll } from '../on-event';
import { soundsSelector } from '../sounds/selectors';
import {
    addUserToVoiceChannel,
    removeUserFromVoiceChannel,
    updateVoiceChannelState,
    updateVoiceUserState
} from './actions';
import { emitSoundboardPlay } from './soundboard-audio';

const playSoundboardSound = ({
    channelId,
    soundId
}: {
    channelId: number;
    soundId: number;
}) => {
    const state = store.getState();

    if (currentVoiceChannelIdSelector(state) !== channelId) return;

    const sound = soundsSelector(state).find((s) => s.id === soundId);
    const url = sound && getFileUrl(sound.file);

    if (url) emitSoundboardPlay(url);
};

// soundboard: false on the guest socket, whose router has no such event
// (a guest has no access to the server's sounds)
const subscribeToVoice = ({ soundboard = true } = {}) => {
    const { voice } = getTRPCClient();

    return unsubscribeAll(
        onEvent('voice.onJoin', voice.onJoin, ({ channelId, userId, state }) =>
            addUserToVoiceChannel(userId, channelId, state)
        ),
        onEvent('voice.onLeave', voice.onLeave, ({ channelId, userId }) =>
            removeUserFromVoiceChannel(userId, channelId)
        ),
        onEvent(
            'voice.onUpdateState',
            voice.onUpdateState,
            ({ channelId, userId, state }) =>
                updateVoiceUserState(userId, channelId, state)
        ),
        onEvent(
            'voice.onChannelState',
            voice.onChannelState,
            ({ channelId, activeSince }) =>
                updateVoiceChannelState(channelId, activeSince)
        ),
        soundboard
            ? onEvent(
                  'voice.onSoundboardPlay',
                  voice.onSoundboardPlay,
                  playSoundboardSound
              )
            : undefined
    );
};

export { subscribeToVoice };
