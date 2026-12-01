import {
    ChannelType,
    ChannelPermission,
    type Permission
} from '@caesar/shared';
import { useCallback, useMemo } from 'react';
import { shallowEqual, useSelector } from 'react-redux';
import type { IRootState } from '../store';
import { useChannelById, useChannelPermissionsById } from './channels/hooks';
import {
    channelPermissionsSelector,
    channelReadStateByIdSelector,
    channelsSelector,
    hasUnreadMentionSelector
} from './channels/selectors';
import {
    connectedSelector,
    disconnectInfoSelector,
    hasUnreadMentionsSelector,
    hasVisibleChannelsInCategorySelector,
    infoSelector,
    isOwnUserOwnerSelector,
    ownUserRolesSelector,
    ownVoiceUserSelector,
    publicServerSettingsSelector,
    serverNameSelector,
    typingUsersByChannelIdSelector,
    userNameColorSelector,
    userRolesSelector,
    versionSelector,
    voiceUsersByChannelIdSelector
} from './selectors';
import { hasSharingScreenUsersSelector } from './voice/selectors';

export const useIsConnected = () => useSelector(connectedSelector);

export const useDisconnectInfo = () => useSelector(disconnectInfoSelector);

export const useServerName = () => useSelector(serverNameSelector);

export const usePublicServerSettings = () =>
    useSelector(publicServerSettingsSelector);

export const useOwnUserRoles = () => useSelector(ownUserRolesSelector);

export const useInfo = () => useSelector(infoSelector);

export const useVersion = () => useSelector(versionSelector);

export const useIsOwnUserOwner = () => useSelector(isOwnUserOwnerSelector);

export const useCan = () => {
    const ownUserRoles = useOwnUserRoles();
    const isOwner = useIsOwnUserOwner();

    // TODO: maybe this can can recieve both Permission and ChannelPermission?
    const can = useCallback(
        (permission: Permission | Permission[]) => {
            if (isOwner) return true;

            const permissionsToCheck = Array.isArray(permission)
                ? permission
                : [permission];

            for (const role of ownUserRoles) {
                for (const perm of role.permissions) {
                    if (permissionsToCheck.includes(perm)) {
                        return true;
                    }
                }
            }

            return false;
        },
        [ownUserRoles, isOwner]
    );

    return can;
};

export const useChannelCan = (channelId: number | undefined) => {
    const ownUserRoles = useChannelPermissionsById(channelId || -1);
    const isOwner = useIsOwnUserOwner();
    const channel = useChannelById(channelId || -1);

    const can = useCallback(
        (permission: ChannelPermission) => {
            if (isOwner || !channel || !channel?.private) return true;

            // if VIEW is false, no other permission matters
            if (!ownUserRoles.permissions[ChannelPermission.VIEW_CHANNEL])
                return false;

            return ownUserRoles.permissions[permission];
        },
        [ownUserRoles, isOwner, channel]
    );

    return can;
};

// Channels the user is allowed to VIEW. Mirrors useChannelCan's VIEW_CHANNEL
// logic across the whole list. Used to scope channel-link autocomplete so a
// user can never reference (or be suggested) a channel they can't access.
export const useAccessibleChannels = () => {
    const channels = useSelector(channelsSelector);
    const channelPermissions = useSelector(channelPermissionsSelector);
    const isOwner = useIsOwnUserOwner();

    return useMemo(
        () =>
            channels.filter((channel) => {
                // DMs aren't server channels and shouldn't be linkable.
                if (channel.type === ChannelType.DM) return false;

                if (isOwner || !channel.private) return true;

                return channelPermissions[channel.id]?.permissions[
                    ChannelPermission.VIEW_CHANNEL
                ];
            }),
        [channels, channelPermissions, isOwner]
    );
};

export const useHasVisibleChannelsInCategory = (categoryId: number) =>
    useSelector((state: IRootState) =>
        hasVisibleChannelsInCategorySelector(state, categoryId)
    );

export const useUserRoles = (userId: number) =>
    useSelector((state: IRootState) => userRolesSelector(state, userId));

export const useUserNameColor = (userId: number) =>
    useSelector((state: IRootState) => userNameColorSelector(state, userId));

// the selector rebuilds its array on any typingMap/users change, a fresh
// [] included: compare entries so idle channels don't re-render
export const useTypingUsersByChannelId = (channelId: number) =>
    useSelector(
        (state: IRootState) => typingUsersByChannelIdSelector(state, channelId),
        shallowEqual
    );

// the selector rebuilds its array on any user change: compare entries
// (stable objects, see toVoiceUser) so only a change to someone in the
// channel re-renders
export const useVoiceUsersByChannelId = (channelId: number) =>
    useSelector(
        (state: IRootState) => voiceUsersByChannelIdSelector(state, channelId),
        shallowEqual
    );

export const useOwnVoiceUser = () => useSelector(ownVoiceUserSelector);

export const useUnreadMessagesCount = (channelId: number) =>
    useSelector((state: IRootState) =>
        channelReadStateByIdSelector(state, channelId)
    );

export const useHasUnreadMention = (channelId: number) =>
    useSelector((state: IRootState) =>
        hasUnreadMentionSelector(state, channelId)
    );

export const useHasSharingScreenUsers = (channelId: number) =>
    useSelector((state: IRootState) =>
        hasSharingScreenUsersSelector(state, channelId)
    );

export const useHasUnreadMentions = (channelId: number) =>
    useSelector((state: IRootState) =>
        hasUnreadMentionsSelector(state, channelId)
    );
