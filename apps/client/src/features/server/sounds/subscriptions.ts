import { getTRPCClient } from '@/lib/trpc';
import { onEvent, unsubscribeAll } from '../on-event';
import { addSound, removeSound, updateSound } from './soundboard-actions';

const subscribeToSounds = () => {
    const { sounds } = getTRPCClient();

    return unsubscribeAll(
        onEvent('sounds.onCreate', sounds.onCreate, addSound),
        onEvent('sounds.onDelete', sounds.onDelete, removeSound),
        onEvent('sounds.onUpdate', sounds.onUpdate, (sound) =>
            updateSound(sound.id, sound)
        )
    );
};

export { subscribeToSounds };
