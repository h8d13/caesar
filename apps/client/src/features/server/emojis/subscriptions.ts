import { getTRPCClient } from '@/lib/trpc';
import { onEvent, unsubscribeAll } from '../on-event';
import { addEmoji, removeEmoji, updateEmoji } from './actions';

const subscribeToEmojis = () => {
    const { emojis } = getTRPCClient();

    return unsubscribeAll(
        onEvent('emojis.onCreate', emojis.onCreate, addEmoji),
        onEvent('emojis.onDelete', emojis.onDelete, removeEmoji),
        onEvent('emojis.onUpdate', emojis.onUpdate, (emoji) =>
            updateEmoji(emoji.id, emoji)
        )
    );
};

export { subscribeToEmojis };
