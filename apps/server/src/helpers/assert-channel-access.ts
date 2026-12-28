import {
  ChannelType,
  ChannelPermission,
  type TChannelAccess
} from '@caesar/shared';
import { getChannelAccessRow } from '@server/db/queries/channels';
import { assertDmChannel } from '@server/db/queries/dms';
import { invariant } from '@server/utils/invariant';
import type { Context } from '@server/utils/trpc';

// Reads the channel row once and hands it to both checks, then returns it so
// callers (which need fileAccessToken) do not select it again.
//
// The DM check runs first because on a DM it establishes participation, which
// is what the permission check would otherwise re-query. Non-DM channels
// short-circuit without a query.
//
// Missing channel returns undefined rather than throwing: the permission
// check already rejects it as FORBIDDEN, and NOT_FOUND here would change the
// error every caller surfaces.
const assertChannelAccess = async (
  ctx: Context,
  channelId: number,
  permission = ChannelPermission.VIEW_CHANNEL
): Promise<TChannelAccess | undefined> => {
  const channel = await getChannelAccessRow(channelId);

  const isDmParticipant = await assertDmChannel(
    channelId,
    ctx.userId,
    channel?.type === ChannelType.DM
  );

  await ctx.needsChannelPermission(channelId, permission, {
    channel,
    isDmParticipant
  });

  return channel;
};

// For the MANAGE_CHANNELS routes: the server permission alone must not reach
// a private channel (or a DM) the actor cannot see. Unlike the check above, a
// missing channel is NOT_FOUND here, which is what those routes report.
const assertCanManageChannel = async (ctx: Context, channelId: number) => {
  const channel = await getChannelAccessRow(channelId);

  invariant(channel, {
    code: 'NOT_FOUND',
    message: 'Channel not found'
  });

  const isDmParticipant = await assertDmChannel(
    channelId,
    ctx.userId,
    channel.type === ChannelType.DM
  );

  await ctx.needsChannelPermission(channelId, ChannelPermission.VIEW_CHANNEL, {
    channel,
    isDmParticipant
  });
};

export { assertCanManageChannel, assertChannelAccess };
