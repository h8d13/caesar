import { getReadableRoleColor } from '@/helpers/get-readable-role-color';
import {
    ChannelPermission,
    OWNER_ROLE_ID,
    UserStatus,
    hasMention,
    type TJoinedPublicUser,
    type TVoiceUserState
} from '@caesar/shared';
import { createSelector, weakMapMemoize } from '@reduxjs/toolkit';
import { createCachedSelector } from 're-reselect';
import { shallowEqual } from 'react-redux';
import type { IRootState } from '../store';
import {
    channelByIdSelector,
    channelPermissionsSelector,
    channelReadStateByIdSelector,
    channelsByCategoryIdSelector,
    currentVoiceChannelIdSelector
} from './channels/selectors';
import {
    messagesByChannelIdSelector,
    typingMapSelector
} from './messages/selectors';
import { rolesSelector } from './roles/selectors';
import type { TVoiceUser } from './types';
import {
    ownUserIdSelector,
    ownUserSelector,
    tempRoomUsersSelector,
    userByIdSelector,
    usersByIdSelector
} from './users/selectors';
import { voiceChannelStateSelector } from './voice/selectors';

export const connectedSelector = (state: IRootState) => state.server.connected;

export const disconnectInfoSelector = (state: IRootState) =>
    state.server.disconnectInfo;

export const serverNameSelector = (state: IRootState) =>
    state.server.publicSettings?.name;

export const publicServerSettingsSelector = (state: IRootState) =>
    state.server.publicSettings;

export const infoSelector = (state: IRootState) => state.server.info;

export const versionSelector = (state: IRootState) => state.server.version;

// Recomputed whenever the own user object changes (a vote on one of their
// messages, a bet, a status image) and nearly always to the same roles:
// handing back the previous array keeps useCan's callback, and with it
// every message, channel row and permission gate, from re-rendering.
export const ownUserRolesSelector = createSelector(
    [ownUserSelector, rolesSelector],
    (ownUser, roles) => {
        if (!ownUser?.roleIds) return [];
        return roles.filter((role) => ownUser.roleIds.includes(role.id));
    },
    { memoizeOptions: { resultEqualityCheck: shallowEqual } }
);

export const isOwnUserOwnerSelector = createSelector(
    [ownUserRolesSelector],
    (ownUserRoles) => ownUserRoles.some((role) => role.id === OWNER_ROLE_ID)
);

export const hasVisibleChannelsInCategorySelector = createCachedSelector(
    [
        (state: IRootState, categoryId: number) =>
            channelsByCategoryIdSelector(state, categoryId),
        channelPermissionsSelector,
        isOwnUserOwnerSelector
    ],
    (channelsInCategory, channelPermissions, isOwner) => {
        if (isOwner) return true;
        if (channelsInCategory.length === 0) return false;

        for (const channel of channelsInCategory) {
            if (!channel.private) return true;
            const permissions =
                channelPermissions[channel.id]?.permissions ??
                ({} as Record<string, boolean>);
            if (permissions[ChannelPermission.VIEW_CHANNEL]) return true;
        }
        return false;
    }
)((_, categoryId: number) => categoryId);

export const userRolesSelector = createSelector(
    [rolesSelector, userByIdSelector],
    (roles, user) => {
        if (!user?.roleIds) return [];
        return roles.filter((role) => user.roleIds.includes(role.id));
    }
);

// name colour comes from the user's first non-default role (roles have no
// explicit ordering, so list order decides), falling back to the default
// role's colour; undefined = theme text colour
export const userNameColorSelector = createCachedSelector(
    [rolesSelector, userByIdSelector],
    (roles, user) => {
        if (!user?.roleIds?.length) return;
        const userRoles = roles.filter((r) => user.roleIds.includes(r.id));
        const role = userRoles.find((r) => !r.isDefault) ?? userRoles[0];
        return role ? getReadableRoleColor(role.color) : undefined;
    }
)((_, userId: number) => userId);

export const typingUsersByChannelIdSelector = createCachedSelector(
    [
        typingMapSelector,
        (_: IRootState, channelId: number) => channelId,
        ownUserIdSelector,
        usersByIdSelector
    ],
    (typingMap, channelId, ownUserId, usersById) => {
        const userIds = typingMap[channelId] || [];

        return userIds
            .filter((id) => id !== ownUserId)
            .map((id) => usersById.get(id))
            .filter((u) => !!u)
            .filter((u) => u.status !== UserStatus.OFFLINE);
    }
)((_, channelId: number) => channelId);

// One voice user object per (user, voice state) pair, held as long as
// both are. The list below is rebuilt on every change to any user: made of
// the same objects, it then compares equal entry by entry
// (useVoiceUsersByChannelId) and the rows of everyone else in the channel
// keep their props.
const toVoiceUser = weakMapMemoize(
    (user: TJoinedPublicUser, state: TVoiceUserState): TVoiceUser => ({
        ...user,
        state
    })
);

export const voiceUsersByChannelIdSelector = createSelector(
    [usersByIdSelector, voiceChannelStateSelector, tempRoomUsersSelector],
    (usersById, voiceState, roomUsers) => {
        const voiceUsers: TVoiceUser[] = [];

        if (!voiceState) return voiceUsers;

        Object.entries(voiceState.users).forEach(([userIdStr, state]) => {
            const userId = Number(userIdStr);
            const user =
                usersById.get(userId) ?? roomUsers.find((u) => u.id === userId);

            if (user) voiceUsers.push(toVoiceUser(user, state));
        });

        return voiceUsers;
    }
);

export const ownVoiceUserSelector = createSelector(
    [
        ownUserIdSelector,
        (state: IRootState) => {
            const channelId = currentVoiceChannelIdSelector(state);

            if (channelId === undefined) return;

            return voiceUsersByChannelIdSelector(state, channelId);
        }
    ],
    (ownUserId, voiceUsers) =>
        voiceUsers?.find((voiceUser) => voiceUser.id === ownUserId)
);

// this approach has some limitations but it should work for most cases
export const hasUnreadMentionsSelector = createCachedSelector(
    [
        channelReadStateByIdSelector,
        channelByIdSelector,
        messagesByChannelIdSelector,
        ownUserIdSelector
    ],
    (readState, channel, messages, ownUserId) => {
        // nothing unread: slice(-0) would be the whole list
        if (!channel || !messages || readState <= 0) return false;

        const unreadMessages = messages.slice(-readState);

        return unreadMessages.some((message) => {
            if (!message.content) return false;

            const isUserMentioned = hasMention(message.content, ownUserId);

            return isUserMentioned;
        });
    }
)((_, channelId: number) => channelId);
