import type { IRootState } from '@/features/store';
import { getRenderedUsername } from '@/helpers/get-rendered-username';
import {
    type TJoinedPublicUser,
    type TTempRoomParticipant,
    UserStatus
} from '@caesar/shared';
import { createSelector, weakMapMemoize } from '@reduxjs/toolkit';

const STATUS_ORDER: Record<string, number> = {
    online: 0,
    idle: 1,
    offline: 2
};

// one collator for the whole sort: localeCompare with options builds a
// new one on every call
const nameCollator = new Intl.Collator(undefined, { sensitivity: 'base' });

export const ownUserIdSelector = (state: IRootState) => state.server.ownUserId;

const unsortedUsersSelector = (state: IRootState) => state.server.users;

// id -> user. Everything that reads one user (each avatar, message author
// and mention on screen) looks it up here: rebuilt once per change of the
// list, where a scan per reader was O(readers * users).
export const usersByIdSelector = createSelector(
    unsortedUsersSelector,
    (users) => {
        const usersById = new Map<number, TJoinedPublicUser>();

        for (const user of users) usersById.set(user.id, user);

        return usersById;
    }
);

// The member list order, re-sorted on every change to any user, a presence
// change included. Per-user readers do not go through it (usersByIdSelector).
export const usersSelector = createSelector(unsortedUsersSelector, (users) =>
    [...users].sort((a, b) => {
        const aBanned = a.banned;
        const bBanned = b.banned;

        if (aBanned !== bBanned) {
            return aBanned ? 1 : -1;
        }

        const aStatus = STATUS_ORDER[a.status ?? UserStatus.OFFLINE] ?? 3;
        const bStatus = STATUS_ORDER[b.status ?? UserStatus.OFFLINE] ?? 3;

        if (aStatus !== bStatus) {
            return aStatus - bStatus;
        }

        // sort by the same string the UI shows: a locally-set nickname
        // takes precedence over user.name.
        return nameCollator.compare(
            getRenderedUsername(a, a.id),
            getRenderedUsername(b, b.id)
        );
    })
);

export const ownUserSelector = (state: IRootState) => {
    const ownUserId = ownUserIdSelector(state);

    return ownUserId === undefined
        ? undefined
        : usersByIdSelector(state).get(ownUserId);
};

// One user object per participant, held as long as the participant is: the
// list below is rebuilt on every change to any user, and a guest must not
// come out of it as a new object each time (see toVoiceUser).
const toGuestUser = weakMapMemoize(
    ({ id, name }: TTempRoomParticipant): TJoinedPublicUser => ({
        id,
        name,
        bannerColor: null,
        bio: null,
        birthday: null,
        avatar: null,
        avatarId: null,
        banner: null,
        bannerId: null,
        banned: false,
        socialCredit: 0,
        activeStatusCount: 0,
        createdAt: 0,
        roleIds: [],
        status: UserStatus.ONLINE
    })
);

// Temp room participants the store has no user for, as users: every guest
// on a member's client, everyone on a guest's (which has no users at all).
// Only what a voice card shows is real (id, name). They never join
// `users`, so no member list picks them up.
export const tempRoomUsersSelector = createSelector(
    [
        (state: IRootState) => state.server.tempRoomParticipants,
        usersByIdSelector
    ],
    (participants, usersById): TJoinedPublicUser[] =>
        participants
            .filter(({ id }) => !usersById.has(id))
            .map((participant) => toGuestUser(participant))
);

export const userByIdSelector = (state: IRootState, userId: number) =>
    usersByIdSelector(state).get(userId) ??
    tempRoomUsersSelector(state).find((user) => user.id === userId);

export const isOwnUserSelector = (state: IRootState, userId: number) =>
    ownUserIdSelector(state) === userId;

export const userStatusSelector = (state: IRootState, userId: number) =>
    userByIdSelector(state, userId)?.status ?? UserStatus.OFFLINE;

export const usernamesSelector = createSelector(
    [unsortedUsersSelector],
    (users) => {
        const map: Record<number, string> = {};

        users.forEach((user) => {
            map[user.id] = user.name;
        });

        return map;
    }
);
