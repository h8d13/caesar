import { ChannelType, ServerEvents } from '@caesar/shared';
import { users } from '@caesar/shared/db/schema';
import { config } from '@server/config';
import { db } from '@server/db';
import { markChannelRead } from '@server/db/mutations/channels';
import { getDirectMessageChannelParticipantIds } from '@server/db/queries/dms';
import { getNewestMessageId } from '@server/db/queries/messages';
import { assertChannelAccess } from '@server/helpers/assert-channel-access';
import { protectedProcedure, rateLimitedProcedure } from '@server/utils/trpc';
import { eq } from 'drizzle-orm';
import { z } from 'zod';

// Every client viewing a channel calls this for each message that arrives
// in it, so it is kept to three statements outside DMs: the access check,
// the newest message id and the upsert.
const markAsReadRoute = rateLimitedProcedure(protectedProcedure, {
  maxRequests: config.rateLimiters.markAsRead.maxRequests,
  windowMs: config.rateLimiters.markAsRead.windowMs,
  logLabel: 'markAsRead'
})
  .input(
    z.object({
      channelId: z.number()
    })
  )
  .mutation(async ({ ctx, input }) => {
    const { channelId } = input;
    const channel = await assertChannelAccess(ctx, channelId);
    const newestId = await getNewestMessageId(channelId);

    if (!newestId) {
      return;
    }

    const readAt = await markChannelRead(ctx.userId, channelId, newestId);

    // read receipts only exist in DMs
    if (channel?.type !== ChannelType.DM) return;

    // DM read receipts: opt-in. when on, push a DM_READ event to the
    // other participant so their UI can mark sent messages as read.
    // suppressed while appearOffline is on: presence is masked to peers,
    // so leaking read activity would defeat the offline mask. flags are
    // re-read from the DB here because ctx.user is snapshotted at WS
    // handshake and stays stale if the user toggles either preference
    // mid-session.
    const flags = await db
      .select({
        sendDmReadReceipts: users.sendDmReadReceipts,
        appearOffline: users.appearOffline
      })
      .from(users)
      .where(eq(users.id, ctx.userId))
      .get();

    if (!flags?.sendDmReadReceipts || flags.appearOffline) return;

    const participants = await getDirectMessageChannelParticipantIds(channelId);
    const others = participants.filter((id) => id !== ctx.userId);

    if (others.length > 0) {
      ctx.pubsub.publishFor(others, ServerEvents.DM_READ, {
        channelId,
        readerId: ctx.userId,
        lastReadMessageId: newestId,
        readAt
      });
    }
  });

export { markAsReadRoute };
