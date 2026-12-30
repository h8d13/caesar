import {
    useChannelById,
    useDmReadByPeer
} from '@/features/server/channels/hooks';
import { useCan, useIsOwnUserOwner } from '@/features/server/hooks';
import { useIsLatestOwnMessage } from '@/features/server/messages/hooks';
import {
    useIsOwnUser,
    useOwnUserId,
    useUserHasRole,
    useUserName
} from '@/features/server/users/hooks';
import { E2EE_LOCKED_MESSAGE, hasPriv } from '@/lib/e2ee';
import { useDecryptedMessage } from '@/lib/use-decrypted-message';
import { cn } from '@/lib/utils';
import {
    ChannelType,
    hasMention,
    OWNER_ROLE_ID,
    Permission,
    type TJoinedMessage
} from '@caesar/shared';
import { format } from 'date-fns';
import { Check, CornerUpRight } from 'lucide-react';
import { memo, useCallback, useMemo, useState } from 'react';
import { ExpiresBadge } from './expires-badge';
import { MessageActions } from './message-actions';
import { MessageEditInline } from './message-edit-inline';
import { MessageRenderer } from './renderer';

type TMessageProps = {
    message: TJoinedMessage;
    disableActions?: boolean;
    disableFiles?: boolean;
    disableReactions?: boolean;
    disableVotes?: boolean;
    // Hide the ephemeral "24h" countdown bubble. Group view sets this on
    // every message except the last so the TTL only shows once per group.
    hideExpiresBadge?: boolean;
    onReply?: (message: TJoinedMessage) => void;
    onScrollToMessage?: (messageId: number) => void;
};

const Message = memo(
    ({
        message,
        disableActions,
        disableFiles,
        disableReactions,
        disableVotes,
        hideExpiresBadge,
        onReply,
        onScrollToMessage
    }: TMessageProps) => {
        const [isEditing, setIsEditing] = useState(false);
        // The action bar is only ever visible under the pointer (CSS
        // group-hover), or on touch for the tapped message, which takes
        // focus through its tabIndex (group-focus-within): its buttons,
        // tooltips and emoji picker mount when the pointer first reaches
        // the message, not with every message of a channel. It then stays
        // mounted, open popovers included.
        const [actionsMounted, setActionsMounted] = useState(false);
        const mountActions = useCallback(() => setActionsMounted(true), []);
        const mountActionsOnPointer =
            disableActions || actionsMounted ? undefined : mountActions;
        const isFromOwnUser = useIsOwnUser(message.userId);
        const ownUserId = useOwnUserId();
        const can = useCan();
        const isOwner = useIsOwnUserOwner();
        const isAuthorOwner = useUserHasRole(message.userId, OWNER_ROLE_ID);
        const channel = useChannelById(message.channelId);
        const dmReadByPeer = useDmReadByPeer(message.channelId);
        const isLatestOwn = useIsLatestOwnMessage(
            message.channelId,
            message.id
        );
        // pinned to the latest own message in the channel, and only
        // when the peer has read at least up to it. sliding forward as
        // new own messages are sent avoids stranding the mark mid-group.
        const showDmReadIndicator =
            channel?.type === ChannelType.DM &&
            isFromOwnUser &&
            !!dmReadByPeer &&
            isLatestOwn &&
            dmReadByPeer.lastReadMessageId >= message.id;
        const decrypted = useDecryptedMessage(
            message,
            channel?.type === ChannelType.DM
        );

        const displayMessage = useMemo<TJoinedMessage>(() => {
            if (decrypted.status === 'decrypted') {
                return { ...message, content: decrypted.content };
            }
            return message;
        }, [message, decrypted]);

        // edit stays with the author; moderators can delete, but not the
        // owner's messages unless they are the owner (both server-enforced)
        const canDelete = useMemo(
            () =>
                isFromOwnUser ||
                (can(Permission.MANAGE_MESSAGES) &&
                    (isOwner || !isAuthorOwner)),
            [can, isFromOwnUser, isOwner, isAuthorOwner]
        );

        // highlight bar when @mentioned. checks decrypted content if E2EE.
        const isMentioned = useMemo(
            () => hasMention(displayMessage.content, ownUserId),
            [displayMessage.content, ownUserId]
        );

        const replyToUserName = useUserName(message.replyTo?.userId ?? -1);

        // stable: MessageActions is memo
        const handleEdit = useCallback(() => setIsEditing(true), []);

        const handleReply = useCallback(() => {
            onReply?.(message);
        }, [onReply, message]);

        const replyToId = message.replyTo?.id;
        const handleReplyPreviewClick = useCallback(() => {
            if (replyToId && onScrollToMessage) {
                onScrollToMessage(replyToId);
            }
        }, [replyToId, onScrollToMessage]);

        return (
            <div
                className={cn(
                    'min-w-0 flex-1 ml-1 relative hover:bg-secondary/50 rounded-md px-1 py-0.5 group outline-none',
                    isMentioned && 'border-l-2 border-primary bg-primary/5'
                )}
                data-message-id={message.id}
                tabIndex={disableActions ? undefined : -1}
                // move as well as enter: a message that renders under a
                // resting pointer gets no enter event in every browser
                onPointerEnter={mountActionsOnPointer}
                onPointerMove={mountActionsOnPointer}
            >
                {!isEditing ? (
                    <>
                        {message.replyTo && (
                            <button
                                type="button"
                                onClick={handleReplyPreviewClick}
                                className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground mb-0.5 max-w-full truncate transition-colors"
                            >
                                <CornerUpRight className="h-3 w-3 shrink-0" />
                                <span className="font-medium shrink-0">
                                    {replyToUserName ?? 'Unknown'}
                                </span>
                                <span className="truncate opacity-70">
                                    {decrypted.replyContent
                                        ? decrypted.replyContent
                                              .replace(/<[^>]*>/g, '')
                                              .slice(0, 100)
                                        : 'Click to see message'}
                                </span>
                            </button>
                        )}
                        {decrypted.status === 'expired' ? (
                            <span className="italic text-muted-foreground">
                                {hasPriv() ? 'expired' : E2EE_LOCKED_MESSAGE}
                            </span>
                        ) : (
                            <MessageRenderer
                                message={displayMessage}
                                disableFiles={disableFiles}
                                disableReactions={disableReactions}
                                disableVotes={
                                    disableVotes ||
                                    channel?.type === ChannelType.DM
                                }
                            />
                        )}
                        {message.expiresAt != null && !hideExpiresBadge && (
                            <ExpiresBadge expiresAt={message.expiresAt} />
                        )}
                        {showDmReadIndicator && (
                            <span className="inline-flex items-center gap-0.5 text-xs text-muted-foreground/80 whitespace-nowrap">
                                <Check className="h-3 w-3" />
                                Read {format(dmReadByPeer.readAt, 'HH:mm')}
                            </span>
                        )}
                        {!disableActions && actionsMounted && (
                            <MessageActions
                                onEdit={handleEdit}
                                onReply={onReply ? handleReply : undefined}
                                canEdit={isFromOwnUser}
                                canDelete={canDelete}
                                messageId={message.id}
                                channelId={message.channelId}
                                editable={message.editable ?? false}
                                isPinned={message.pinned ?? false}
                                disablePin={channel?.type === ChannelType.DM}
                            />
                        )}
                    </>
                ) : (
                    <MessageEditInline
                        message={message}
                        initialContent={
                            decrypted.status === 'decrypted'
                                ? decrypted.content
                                : (message.content ?? '')
                        }
                        e2ee={message.expiresAt != null ? decrypted.e2ee : null}
                        onBlur={() => setIsEditing(false)}
                    />
                )}
            </div>
        );
    }
);

export { Message };
