import { getTRPCClient } from '@/lib/trpc';
import { onEvent, unsubscribeAll } from '../on-event';
import {
    addMessages,
    addTypingUser,
    clearChannelMessages,
    deleteMessage,
    updateMessage
} from './actions';

const subscribeToMessages = () => {
    const { messages, dms } = getTRPCClient();

    return unsubscribeAll(
        onEvent('messages.onNew', messages.onNew, (message) =>
            addMessages(message.channelId, [message], true)
        ),
        onEvent('messages.onUpdate', messages.onUpdate, (message) =>
            updateMessage(message.channelId, message)
        ),
        onEvent(
            'messages.onDelete',
            messages.onDelete,
            ({ messageId, channelId }) => deleteMessage(channelId, messageId)
        ),
        onEvent('dms.onWiped', dms.onWiped, ({ channelId }) =>
            clearChannelMessages(channelId)
        ),
        onEvent(
            'messages.onTyping',
            messages.onTyping,
            ({ userId, channelId }) => addTypingUser(channelId, userId)
        )
    );
};

export { subscribeToMessages };
