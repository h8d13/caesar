import { ServerEvents } from '@caesar/shared';
import { eventRoute, t, userEventRoute } from '@server/utils/trpc';
import { addRoleRoute } from './add-role';
import { addStatusImageRoute } from './add-status-image';
import { banRoute } from './ban';
import { changeAvatarRoute } from './change-avatar';
import { changeBannerRoute } from './change-banner';
import { deleteSelfRoute } from './delete-self';
import { deleteUserRoute } from './delete-user';
import { getInviteTreeRoute } from './get-invite-tree';
import { getMySessionsRoute } from './get-my-sessions';
import { getMyVotesTodayRoute } from './get-my-votes-today';
import { getStatusImagesRoute } from './get-status-images';
import { getUserInfoRoute } from './get-user-info';
import { getUsersRoute } from './get-users';
import { kickRoute } from './kick';
import { meRoute } from './me';
import { removeRoleRoute } from './remove-role';
import { removeStatusImageRoute } from './remove-status-image';
import { renameIdentityRoute } from './rename-identity';
import { resetPasswordRoute } from './reset-password';
import { setAllowMultipleSessionsRoute } from './set-allow-multiple-sessions';
import { setAppearOfflineRoute } from './set-appear-offline';
import { setSendDmReadReceiptsRoute } from './set-send-dm-read-receipts';
import { signOutOtherSessionsRoute } from './sign-out-other-sessions';
import { unbanRoute } from './unban';
import { updatePasswordRoute } from './update-password';
import { updateUserRoute } from './update-user';
import { voteSocialCreditRoute } from './vote-social-credit';

export const usersRouter = t.router({
  changeAvatar: changeAvatarRoute,
  changeBanner: changeBannerRoute,
  addStatusImage: addStatusImageRoute,
  removeStatusImage: removeStatusImageRoute,
  getStatusImages: getStatusImagesRoute,
  addRole: addRoleRoute,
  removeRole: removeRoleRoute,
  update: updateUserRoute,
  renameIdentity: renameIdentityRoute,
  setAppearOffline: setAppearOfflineRoute,
  setAllowMultipleSessions: setAllowMultipleSessionsRoute,
  setSendDmReadReceipts: setSendDmReadReceiptsRoute,
  signOutOtherSessions: signOutOtherSessionsRoute,
  updatePassword: updatePasswordRoute,
  resetPassword: resetPasswordRoute,
  getInfo: getUserInfoRoute,
  getInviteTree: getInviteTreeRoute,
  getAll: getUsersRoute,
  me: meRoute,
  kick: kickRoute,
  ban: banRoute,
  unban: unbanRoute,
  delete: deleteUserRoute,
  deleteSelf: deleteSelfRoute,
  voteSocialCredit: voteSocialCreditRoute,
  getMyVotesToday: getMyVotesTodayRoute,
  getMySessions: getMySessionsRoute,
  onJoin: eventRoute(ServerEvents.USER_JOIN),
  onLeave: eventRoute(ServerEvents.USER_LEAVE),
  onUpdate: eventRoute(ServerEvents.USER_UPDATE),
  onCreate: eventRoute(ServerEvents.USER_CREATE),
  onDelete: eventRoute(ServerEvents.USER_DELETE),
  onMyLogin: userEventRoute(ServerEvents.USER_LOGIN_RECORDED)
});
