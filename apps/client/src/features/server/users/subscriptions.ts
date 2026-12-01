import { store } from '@/features/store';
import { getTRPCClient } from '@/lib/trpc';
import { UserStatus } from '@caesar/shared';
import { onEvent, unsubscribeAll } from '../on-event';
import {
    addUser,
    handleUserJoin,
    reassignUser,
    updateUser,
    wipeUser
} from './actions';

const subscribeToUsers = () => {
    const { users } = getTRPCClient();

    // own-status broadcasts (join/leave) reflect a peer-facing view; the
    // user themselves should always see their real connection state, so
    // ignore presence events targeting the own user.
    const isOwnUser = (userId: number) =>
        store.getState().server.ownUserId === userId;

    return unsubscribeAll(
        onEvent('users.onJoin', users.onJoin, (user) => {
            if (isOwnUser(user.id)) return;
            handleUserJoin(user);
        }),
        onEvent('users.onCreate', users.onCreate, addUser),
        onEvent('users.onLeave', users.onLeave, (userId) => {
            if (isOwnUser(userId)) return;
            updateUser(userId, { status: UserStatus.OFFLINE });
        }),
        onEvent('users.onUpdate', users.onUpdate, (user) =>
            updateUser(user.id, user)
        ),
        onEvent(
            'users.onDelete',
            users.onDelete,
            ({ isWipe, userId, deletedUserId }) => {
                if (isWipe) {
                    wipeUser(userId);
                } else {
                    reassignUser(userId, deletedUserId);
                }
            }
        )
    );
};

export { subscribeToUsers };
