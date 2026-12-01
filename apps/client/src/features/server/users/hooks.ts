import type { IRootState } from '@/features/store';
import { getFileUrl } from '@/helpers/get-file-url';
import type { TJoinedPublicUser } from '@caesar/shared';
import { shallowEqual, useSelector } from 'react-redux';
import {
    isOwnUserSelector,
    ownPublicUserSelector,
    ownUserIdSelector,
    ownUserSelector,
    userByIdSelector,
    usernamesSelector,
    usersSelector,
    userStatusSelector
} from './selectors';

export const useUsers = () => useSelector(usersSelector);

export const useOwnUser = () => useSelector(ownUserSelector);

export const useOwnUserId = () => useSelector(ownUserIdSelector);

export const useIsOwnUser = (userId: number) =>
    useSelector((state: IRootState) => isOwnUserSelector(state, userId));

export const useUserById = (userId: number) =>
    useSelector((state: IRootState) => userByIdSelector(state, userId));

// The hooks below read single fields. The user object is replaced on any
// change to it, a presence change included: a reader of useUserById
// re-renders on every one, which adds up where a user shows many times
// (each message, mention and avatar in a channel).

export const useUserName = (userId: number) =>
    useSelector((state: IRootState) => userByIdSelector(state, userId)?.name);

export const useUserHasRole = (userId: number, roleId: number) =>
    useSelector(
        (state: IRootState) =>
            !!userByIdSelector(state, userId)?.roleIds.includes(roleId)
    );

// What an avatar draws. Built once per user object and kept with it, so
// the selector hands back the same reference until the user changes; the
// field by field comparison then only runs for a user that was replaced,
// and keeps the avatar from re-rendering when what it draws is the same
// (a presence change).
const toAvatarInfo = (user: TJoinedPublicUser) => ({
    name: user.name,
    avatarId: user.avatarId,
    avatarUrl: getFileUrl(user.avatar),
    hasStatus: (user.activeStatusCount ?? 0) > 0
});

const avatarInfoByUser = new WeakMap<
    TJoinedPublicUser,
    ReturnType<typeof toAvatarInfo>
>();

export const useUserAvatarInfo = (userId: number) =>
    useSelector((state: IRootState) => {
        const user = userByIdSelector(state, userId);

        if (!user) return;

        let info = avatarInfoByUser.get(user);

        if (!info) avatarInfoByUser.set(user, (info = toAvatarInfo(user)));

        return info;
    }, shallowEqual);

// boolean result: re-renders only when the user appears or goes, not on
// every field change of the user object
export const useUserExists = (userId: number) =>
    useSelector((state: IRootState) => !!userByIdSelector(state, userId));

export const useOwnPublicUser = () =>
    useSelector((state: IRootState) => ownPublicUserSelector(state));

export const useUserStatus = (userId: number) =>
    useSelector((state: IRootState) => userStatusSelector(state, userId));

export const useUsernames = () => useSelector(usernamesSelector);
