import { UserPopover } from '@/components/user-popover';
import { useUserName } from '@/features/server/users/hooks';
import { getRenderedUsername } from '@/helpers/get-rendered-username';
import { memo } from 'react';

type TMentionChipProps = {
    userId: number;
    label?: string;
};

const MentionChip = memo(({ userId, label: labelProp }: TMentionChipProps) => {
    const userName = useUserName(userId);
    const label =
        labelProp ??
        (userName !== undefined
            ? getRenderedUsername({ name: userName }, userId)
            : 'Deleted User');

    return (
        <UserPopover userId={userId}>
            <span className="mention text-primary bg-primary/10 rounded px-0.5 cursor-pointer hover:bg-primary/20">
                @{label}
            </span>
        </UserPopover>
    );
});

MentionChip.displayName = 'MentionChip';

export { MentionChip };
