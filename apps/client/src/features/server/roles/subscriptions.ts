import { getTRPCClient } from '@/lib/trpc';
import { onEvent, unsubscribeAll } from '../on-event';
import { addRole, removeRole, updateRole } from './actions';

const subscribeToRoles = () => {
    const { roles } = getTRPCClient();

    return unsubscribeAll(
        onEvent('roles.onCreate', roles.onCreate, addRole),
        onEvent('roles.onDelete', roles.onDelete, removeRole),
        onEvent('roles.onUpdate', roles.onUpdate, (role) =>
            updateRole(role.id, role)
        )
    );
};

export { subscribeToRoles };
