import { ServerEvents } from '@caesar/shared';
import { t, userEventRoute } from '@server/utils/trpc';
import { addChannelRoute } from './add-channel';
import { deleteChannelRoute } from './delete-channel';
import { deletePermissionsRoute } from './delete-permissions';
import { getChannelRoute } from './get-channel';
import { getChannelMembersRoute } from './get-channel-members';
import { getPermissionsRoute } from './get-permissions';
import { markAsReadRoute } from './mark-as-read';
import { reorderChannelsRoute } from './reorder-channels';
import { rotateFileAccessTokenRoute } from './rotate-file-access-token';
import { updateChannelRoute } from './update-channel';
import { updatePermissionsRoute } from './update-permission';

export const channelsRouter = t.router({
  add: addChannelRoute,
  update: updateChannelRoute,
  delete: deleteChannelRoute,
  get: getChannelRoute,
  getMembers: getChannelMembersRoute,
  updatePermissions: updatePermissionsRoute,
  getPermissions: getPermissionsRoute,
  deletePermissions: deletePermissionsRoute,
  reorder: reorderChannelsRoute,
  markAsRead: markAsReadRoute,
  rotateFileAccessToken: rotateFileAccessTokenRoute,
  onCreate: userEventRoute(ServerEvents.CHANNEL_CREATE),
  onDelete: userEventRoute(ServerEvents.CHANNEL_DELETE),
  onUpdate: userEventRoute(ServerEvents.CHANNEL_UPDATE),
  onPermissionsUpdate: userEventRoute(ServerEvents.CHANNEL_PERMISSIONS_UPDATE),
  onReadStateUpdate: userEventRoute(ServerEvents.CHANNEL_READ_STATES_UPDATE),
  onReadStateDelta: userEventRoute(ServerEvents.CHANNEL_READ_STATES_DELTA),
  onMention: userEventRoute(ServerEvents.CHANNEL_MENTION)
});
