import {
    useUserAvatarInfo,
    useUserStatus
} from '@/features/server/users/hooks';
import { getInitialsFromName } from '@/helpers/get-initials-from-name';
import { getRenderedUsername } from '@/helpers/get-rendered-username';
import { cn } from '@/lib/utils';
import { Avatar, AvatarFallback, AvatarImage } from '@caesar/ui';
import { memo, type MouseEvent } from 'react';
import { UserPopover } from '../user-popover';
import { UserStatusBadge } from '../user-status';
import { AddStatusButton } from './add-status-button';

type TUserAvatarProps = {
    userId: number;
    className?: string;
    showUserPopover?: boolean;
    showStatusBadge?: boolean;
    // renders the "+" add-status affordance. Only meaningful on the own
    // avatar; callers gate this themselves.
    showAddStatus?: boolean;
    onClick?: (e: MouseEvent) => void;
};

// Subscribes on its own: a presence change re-renders the dot, not the
// avatar and the popover trigger wrapped around it.
const UserAvatarStatus = memo(({ userId }: { userId: number }) => {
    const status = useUserStatus(userId);

    return (
        <UserStatusBadge
            status={status}
            className="absolute bottom-0 right-0"
        />
    );
});

const UserAvatar = memo(
    ({
        userId,
        className,
        showUserPopover = false,
        showStatusBadge = true,
        showAddStatus = false,
        onClick
    }: TUserAvatarProps) => {
        const user = useUserAvatarInfo(userId);

        if (!user) return null;

        const { hasStatus } = user;

        const content = (
            <div className="relative size-fit" onClick={onClick}>
                <Avatar
                    className={cn(
                        'size-8 bg-muted',
                        hasStatus &&
                            'ring-2 ring-green-500 ring-offset-2 ring-offset-card',
                        className
                    )}
                >
                    <AvatarImage src={user.avatarUrl} key={user.avatarId} />
                    <AvatarFallback className="bg-muted text-xs">
                        {getInitialsFromName(getRenderedUsername(user, userId))}
                    </AvatarFallback>
                </Avatar>
                {showStatusBadge && <UserAvatarStatus userId={userId} />}
                {showAddStatus && <AddStatusButton />}
            </div>
        );

        if (!showUserPopover) return content;

        return <UserPopover userId={userId}>{content}</UserPopover>;
    }
);

export { UserAvatar };
