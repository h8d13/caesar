import {
  ActivityLogType,
  OWNER_ROLE_ID,
  Permission,
  STORAGE_MAX_QUOTA_PER_USER,
  STORAGE_MIN_QUOTA_PER_USER
} from '@caesar/shared';
import { roles } from '@caesar/shared/db/schema';
import { db } from '@server/db';
import { syncRolePermissions } from '@server/db/mutations/roles';
import { publishRole } from '@server/db/publishers';
import { getRole } from '@server/db/queries/roles';
import { enqueueActivityLog } from '@server/queues/activity-log';
import {
  assertCanGrantPermissions,
  canGrantPermissions
} from '@server/routers/users/assert-can-assign-role';
import { assertCanModifyOwnerRole } from '@server/routers/users/assert-can-modify-owner-role';
import { sweepVoiceAccess } from '@server/runtimes/voice-access';
import { invariant } from '@server/utils/invariant';
import { protectedProcedure } from '@server/utils/trpc';
import { eq } from 'drizzle-orm';
import { z } from 'zod';

const updateRoleRoute = protectedProcedure
  .input(
    z.object({
      roleId: z.number().min(1),
      name: z.string().min(1).max(26),
      color: z
        .string()
        .regex(/^#([A-Fa-f0-9]{6}|[A-Fa-f0-9]{3})$/, 'Invalid hex color'),
      permissions: z.enum(Permission).array(),
      storageQuotaOverrideEnabled: z.boolean(),
      storageSpaceQuota: z
        .number()
        .min(STORAGE_MIN_QUOTA_PER_USER)
        .max(STORAGE_MAX_QUOTA_PER_USER)
    })
  )
  .mutation(async ({ ctx, input }) => {
    await ctx.needsPermission(Permission.MANAGE_ROLES);
    await assertCanModifyOwnerRole(ctx.userId, input.roleId, 'edit');

    const currentRole = await getRole(input.roleId);

    invariant(currentRole, { code: 'NOT_FOUND', message: 'Role not found' });

    // An actor may only change permissions it holds itself, in either
    // direction: adding one is a grant, and removing one would let a role
    // manager demote roles above its own.
    const addedPermissions = input.permissions.filter(
      (permission) => !currentRole.permissions.includes(permission)
    );
    const removedPermissions = currentRole.permissions.filter(
      (permission) => !input.permissions.includes(permission)
    );

    await assertCanGrantPermissions(ctx.userId, addedPermissions);

    invariant(await canGrantPermissions(ctx.userId, removedPermissions), {
      code: 'FORBIDDEN',
      message: 'You cannot remove permissions you do not have.'
    });

    const updatedRole = await db.transaction(async (tx) => {
      const role = await tx
        .update(roles)
        .set({
          name: input.name,
          color: input.color,
          storageQuotaOverrideEnabled: input.storageQuotaOverrideEnabled,
          storageSpaceQuota: input.storageSpaceQuota
        })
        .where(eq(roles.id, input.roleId))
        .returning()
        .get();

      if (role.id !== OWNER_ROLE_ID) {
        await syncRolePermissions(tx, role.id, input.permissions);
      }

      return role;
    });

    void publishRole(updatedRole.id, 'update');
    await sweepVoiceAccess();

    enqueueActivityLog({
      type: ActivityLogType.UPDATED_ROLE,
      userId: ctx.user.id,
      details: {
        roleId: updatedRole.id,
        permissions: input.permissions,
        values: input
      }
    });
  });

export { updateRoleRoute };
