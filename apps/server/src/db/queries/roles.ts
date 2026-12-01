import {
  OWNER_ROLE_ID,
  type Permission,
  type TJoinedRole,
  type TRole
} from '@caesar/shared';
import { rolePermissions, roles, userRoles } from '@caesar/shared/db/schema';
import { and, eq, getTableColumns, inArray, ne, or, sql } from 'drizzle-orm';
import { db } from '..';
import { prepared } from '../prepared';
type TQueryResult = TRole & {
  permissions: string | null;
};

const roleSelectFields = {
  ...getTableColumns(roles),
  permissions: sql<string>`group_concat(${rolePermissions.permission}, ',')`.as(
    'permissions'
  )
};

const parseRole = (role: TQueryResult): TJoinedRole => ({
  ...role,
  permissions: role.permissions
    ? (role.permissions.split(',') as Permission[])
    : []
});

// The default role is handed to every signup and to every holder of a
// deleted role. Owner is never it: set-default-role refuses the request,
// and a row that predates or bypasses that guard is not returned here, so
// no consumer can hand Owner out by default.
const getDefaultRole = async (): Promise<TRole | undefined> =>
  await db
    .select()
    .from(roles)
    .where(and(eq(roles.isDefault, true), ne(roles.id, OWNER_ROLE_ID)))
    .get();

const getRole = async (roleId: number): Promise<TJoinedRole | undefined> => {
  const role = await db
    .select(roleSelectFields)
    .from(roles)
    .leftJoin(rolePermissions, sql`${roles.id} = ${rolePermissions.roleId}`)
    .where(sql`${roles.id} = ${roleId}`)
    .groupBy(roles.id)
    .limit(1)
    .get();

  if (!role) return undefined;

  return parseRole(role);
};

const rolesQuery = prepared(() =>
  db
    .select(roleSelectFields)
    .from(roles)
    .leftJoin(rolePermissions, sql`${roles.id} = ${rolePermissions.roleId}`)
    .groupBy(roles.id)
);

// also a subquery: keeps the role-permission queries a fixed shape
const userRoleIdsSelect = () =>
  db
    .select({ roleId: userRoles.roleId })
    .from(userRoles)
    .where(eq(userRoles.userId, sql.placeholder('userId')));

const userRoleIdsQuery = prepared(userRoleIdsSelect);

// Everyone ctx.hasPermission(permission) answers yes for: the members of a
// role that holds it, and owners, who hold every permission.
const userIdsWithPermissionQuery = prepared(() =>
  db
    .selectDistinct({ userId: userRoles.userId })
    .from(userRoles)
    .where(
      or(
        eq(userRoles.roleId, OWNER_ROLE_ID),
        inArray(
          userRoles.roleId,
          db
            .select({ roleId: rolePermissions.roleId })
            .from(rolePermissions)
            .where(
              eq(rolePermissions.permission, sql.placeholder('permission'))
            )
        )
      )
    )
);

const getUserIdsWithPermission = async (
  permission: Permission
): Promise<number[]> => {
  const rows = await userIdsWithPermissionQuery().all({ permission });

  return rows.map((row) => row.userId);
};

const getRoles = async (): Promise<TJoinedRole[]> => {
  const results = await rolesQuery().all();

  return results.map(parseRole);
};

// What a user may do server-wide: whether they hold the owner role, which
// grants everything whatever it stores, and the permissions of their roles
// together. A user with no role (a deleted one) holds none.
//
// Read on every ctx.hasPermission, so by nearly every request: only the two
// columns that decide it. The lookup this replaces returned the role's ten
// columns once per permission and had each caller derive the same two facts
// from them.
type TUserPermissions = { isOwner: boolean; permissions: Set<Permission> };

const userPermissionsQuery = prepared(() =>
  db
    .select({
      roleId: userRoles.roleId,
      permission: rolePermissions.permission
    })
    .from(userRoles)
    .leftJoin(rolePermissions, eq(userRoles.roleId, rolePermissions.roleId))
    .where(eq(userRoles.userId, sql.placeholder('userId')))
);

const getUserPermissions = async (
  userId: number
): Promise<TUserPermissions> => {
  const rows = await userPermissionsQuery().all({ userId });
  const permissions = new Set<Permission>();
  let isOwner = false;

  for (const row of rows) {
    if (row.roleId === OWNER_ROLE_ID) isOwner = true;
    if (row.permission) permissions.add(row.permission as Permission);
  }

  return { isOwner, permissions };
};

const getUserRoleIds = async (userId: number): Promise<number[]> => {
  const userRoleRecords = await userRoleIdsQuery().all({ userId });

  return userRoleRecords.map((ur) => ur.roleId);
};

// Bulk equivalent of getUserRoleIds for queries that need to attach
// roleIds to a list of users (or any join over user_roles). Returns a
// Record<userId, roleId[]>; missing userIds default to [] at the call
// site via `map[id] ?? []`.
const getAllUserRoleIdsMap = async (): Promise<Record<number, number[]>> => {
  const rolesByUser = await db
    .select({
      userId: userRoles.userId,
      roleId: userRoles.roleId
    })
    .from(userRoles)
    .all();

  return rolesByUser.reduce(
    (acc, { userId, roleId }) => {
      if (!acc[userId]) acc[userId] = [];
      acc[userId].push(roleId);
      return acc;
    },
    {} as Record<number, number[]>
  );
};

const getEffectiveStorageSpaceQuotaByUserId = async (
  userId: number,
  fallbackQuota: number
): Promise<number> => {
  const overrideRoles = await db
    .select({ storageSpaceQuota: roles.storageSpaceQuota })
    .from(userRoles)
    .innerJoin(roles, eq(userRoles.roleId, roles.id))
    .where(
      and(
        eq(userRoles.userId, userId),
        eq(roles.storageQuotaOverrideEnabled, true)
      )
    );

  if (overrideRoles.length === 0) {
    return fallbackQuota;
  }

  if (overrideRoles.some((role) => role.storageSpaceQuota === 0)) {
    return 0;
  }

  return Math.max(...overrideRoles.map((role) => role.storageSpaceQuota));
};

export {
  getAllUserRoleIdsMap,
  getDefaultRole,
  getEffectiveStorageSpaceQuotaByUserId,
  getRole,
  getRoles,
  getUserIdsWithPermission,
  getUserPermissions,
  getUserRoleIds,
  userRoleIdsSelect
};
