import { ServerEvents } from '@caesar/shared';
import { eventRoute, t } from '@server/utils/trpc';
import { addRoleRoute } from './add-role';
import { deleteRoleRoute } from './delete-role';
import { duplicateRoleRoute } from './duplicate-role';
import { getRolesRouter } from './get-roles';
import { setDefaultRoleRoute } from './set-default-role';
import { updateRoleRoute } from './update-role';

export const rolesRouter = t.router({
  add: addRoleRoute,
  update: updateRoleRoute,
  duplicate: duplicateRoleRoute,
  delete: deleteRoleRoute,
  setDefault: setDefaultRoleRoute,
  getAll: getRolesRouter,
  onCreate: eventRoute(ServerEvents.ROLE_CREATE),
  onDelete: eventRoute(ServerEvents.ROLE_DELETE),
  onUpdate: eventRoute(ServerEvents.ROLE_UPDATE)
});
