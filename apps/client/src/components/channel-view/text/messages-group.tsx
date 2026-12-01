import { UserAvatar } from '@/components/user-avatar';
import { useUserNameColor } from '@/features/server/hooks';
import { useIsOwnUser, useUserName } from '@/features/server/users/hooks';
import { getRenderedUsername } from '@/helpers/get-rendered-username';
import { cn } from '@/lib/utils';
import {
    DELETED_USER_IDENTITY_AND_NAME,
    type TJoinedMessage
} from '@caesar/shared';
import { format } from 'date-fns';
import { memo } from 'react';
import { shallowEqual } from 'react-redux';
import { Message } from './message';

type TMessagesGroupProps = {
    group: TJoinedMessage[];
    disableActions?: boolean;
    disableFiles?: boolean;
    disableReactions?: boolean;
    onReply?: (message: TJoinedMessage) => void;
    onScrollToMessage?: (messageId: number) => void;
};

// The list regroups on every change, so `group` is a new array each time:
// compared by the messages it holds, a new message only re-renders the
// group it lands in.
const isSameGroup = (
    { group: prevGroup, ...prev }: TMessagesGroupProps,
    { group: nextGroup, ...next }: TMessagesGroupProps
) => shallowEqual(prevGroup, nextGroup) && shallowEqual(prev, next);

const MessagesGroup = memo(
    ({
        group,
        disableActions,
        disableFiles,
        disableReactions,
        onReply,
        onScrollToMessage
    }: TMessagesGroupProps) => {
        const firstMessage = group[0];
        const userName = useUserName(firstMessage.userId);
        const nameColor = useUserNameColor(firstMessage.userId);
        const date = new Date(firstMessage.createdAt);
        const isOwnUser = useIsOwnUser(firstMessage.userId);
        const isDeletedUser = userName === DELETED_USER_IDENTITY_AND_NAME;

        if (userName === undefined) return null;

        return (
            <div className="flex min-w-0 max-w-dvw gap-1 pl-2 pt-2 pr-2">
                <UserAvatar
                    userId={firstMessage.userId}
                    className="h-10 w-10"
                    showUserPopover
                />
                <div className="flex min-w-0 flex-col w-full">
                    <div className="flex gap-2 items-baseline pl-1 select-none">
                        <span
                            className={cn(
                                isOwnUser && 'font-bold',
                                isDeletedUser &&
                                    'line-through text-muted-foreground'
                            )}
                            style={
                                isDeletedUser ? undefined : { color: nameColor }
                            }
                        >
                            {getRenderedUsername(
                                { name: userName },
                                firstMessage.userId
                            )}
                        </span>
                        <span
                            className="text-primary/60 text-xs"
                            title={format(date, 'PPpp')}
                        >
                            {format(date, 'PPp')}
                        </span>
                    </div>
                    <div className="flex min-w-0 flex-col">
                        {group.map((message, index) => (
                            <div
                                key={message.id}
                                id={`message-${message.id}`}
                                className="rounded-md transition-colors duration-1000"
                            >
                                <Message
                                    key={message.id}
                                    message={message}
                                    disableActions={disableActions}
                                    disableFiles={disableFiles}
                                    disableReactions={disableReactions}
                                    disableVotes={index !== group.length - 1}
                                    hideExpiresBadge={
                                        index !== group.length - 1
                                    }
                                    onReply={onReply}
                                    onScrollToMessage={onScrollToMessage}
                                />
                            </div>
                        ))}
                    </div>
                </div>
            </div>
        );
    },
    isSameGroup
);

export { MessagesGroup };
