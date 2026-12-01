import { VoiceUserContextMenu } from '@/components/context-menus/voice-user';
import { UserAvatar } from '@/components/user-avatar';
import { useCan, useUserNameColor } from '@/features/server/hooks';
import type { TVoiceUser } from '@/features/server/types';
import { useSpeakingIntensity } from '@/features/server/voice/hooks';
import { getRenderedUsername } from '@/helpers/get-rendered-username';
import { cn } from '@/lib/utils';
import { Permission, StreamKind } from '@caesar/shared';
import { TooltipRoot, TooltipTrigger } from '@caesar/ui';
import { useDraggable } from '@dnd-kit/react';
import {
    HeadphoneOff,
    Headphones,
    Mic,
    MicOff,
    Monitor,
    Video
} from 'lucide-react';
import { memo } from 'react';
import { UserPopover } from '../user-popover';
import { StreamPreview } from './stream-preview';

type TVoiceUserProps = {
    userId: number;
    user: TVoiceUser;
    channelId: number;
};

type TSpeakingAvatarProps = {
    userId: number;
    micMuted: boolean;
};

// The speaking level changes several times a second while someone talks.
// It is read here, in a leaf: a change re-renders this avatar, not the row
// and the context menu, tooltip and popover wrapped around it.
const SpeakingAvatar = memo(({ userId, micMuted }: TSpeakingAvatarProps) => {
    const speakingIntensity = useSpeakingIntensity(userId);
    const speakingClass =
        !micMuted && speakingIntensity > 0
            ? speakingIntensity === 1
                ? 'speaking-effect-low'
                : speakingIntensity === 2
                  ? 'speaking-effect-medium'
                  : 'speaking-effect-high'
            : '';

    return (
        <UserAvatar
            userId={userId}
            className={cn('h-5 w-5 rounded-full', speakingClass)}
            showUserPopover={false}
            showStatusBadge={false}
        />
    );
});

const VoiceUser = memo(({ user, channelId }: TVoiceUserProps) => {
    const nameColor = useUserNameColor(user.id);
    const can = useCan();
    const canMove = can(Permission.MOVE_MEMBERS);

    // Drag a member onto another voice channel to move them (server-enforced
    // via MOVE_MEMBERS; disabled entirely when the viewer lacks the perm).
    const { ref, isDragging } = useDraggable({
        id: `vu-${user.id}`,
        type: 'voice-user',
        data: { userId: user.id, channelId },
        disabled: !canMove
    });

    // a screen share wins over the camera, as in the call view
    const previewKind = user.state.sharingScreen
        ? StreamKind.SCREEN
        : user.state.webcamEnabled
          ? StreamKind.VIDEO
          : undefined;

    return (
        <VoiceUserContextMenu user={user}>
            {/* Root above the popover so one row is both triggers: the
                tooltip shows on hover, a click closes it and opens the
                profile */}
            <TooltipRoot delayDuration={300}>
                <UserPopover userId={user.id}>
                    <TooltipTrigger asChild>
                        <div
                            ref={ref}
                            className={cn(
                                'flex items-center gap-2 px-2 py-1 rounded hover:bg-accent/30 text-sm',
                                canMove && 'cursor-grab',
                                isDragging && 'opacity-50'
                            )}
                        >
                            <SpeakingAvatar
                                userId={user.id}
                                micMuted={user.state.micMuted}
                            />

                            <span
                                className="flex-1 truncate text-xs"
                                style={{ color: nameColor }}
                            >
                                {getRenderedUsername(user, user.id)}
                            </span>

                            <div className="flex items-center gap-1 opacity-60">
                                <div>
                                    {user.state.micMuted ? (
                                        <MicOff className="h-3 w-3 text-red-500" />
                                    ) : (
                                        <Mic className="h-3 w-3 text-green-500" />
                                    )}
                                </div>

                                <div>
                                    {user.state.soundMuted ? (
                                        <HeadphoneOff className="h-3 w-3 text-red-500" />
                                    ) : (
                                        <Headphones className="h-3 w-3 text-green-500" />
                                    )}
                                </div>

                                {user.state.webcamEnabled && (
                                    <Video className="h-3 w-3 text-blue-500" />
                                )}

                                {user.state.sharingScreen && (
                                    <Monitor className="h-3 w-3 text-purple-500" />
                                )}
                            </div>
                        </div>
                    </TooltipTrigger>
                </UserPopover>
                {previewKind !== undefined && (
                    <StreamPreview
                        channelId={channelId}
                        userId={user.id}
                        kind={previewKind}
                    />
                )}
            </TooltipRoot>
        </VoiceUserContextMenu>
    );
});

export { VoiceUser };
