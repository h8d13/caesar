import { ActivityLogType, Permission } from '@caesar/shared';
import { channels } from '@caesar/shared/db/schema';
import { db } from '@server/db';
import { publishChannel } from '@server/db/publishers';
import { isDirectMessageChannel } from '@server/db/queries/dms';
import { assertCanManageChannel } from '@server/helpers/assert-channel-access';
import { enqueueActivityLog } from '@server/queues/activity-log';
import { sweepVoiceAccess } from '@server/runtimes/voice-access';
import { invariant } from '@server/utils/invariant';
import { protectedProcedure } from '@server/utils/trpc';
import { eq } from 'drizzle-orm';
import { z } from 'zod';

const updateChannelRoute = protectedProcedure
  .input(
    z.object({
      channelId: z.number().min(1),
      name: z.string().min(2).max(27).optional(),
      topic: z.string().max(128).nullable().optional(),
      private: z.boolean().optional()
    })
  )
  .mutation(async ({ ctx, input }) => {
    await ctx.needsPermission(Permission.MANAGE_CHANNELS);

    const isDmChannel = await isDirectMessageChannel(input.channelId);

    invariant(!isDmChannel, {
      code: 'FORBIDDEN',
      message: 'Cannot update DM channels'
    });

    await assertCanManageChannel(ctx, input.channelId);

    const oldChannel = await db
      .select({ private: channels.private })
      .from(channels)
      .where(eq(channels.id, input.channelId))
      .get();

    const updatedChannel = await db
      .update(channels)
      .set({
        name: input.name,
        topic: input.topic,
        private: input.private
      })
      .where(eq(channels.id, input.channelId))
      .returning()
      .get();

    // privacy setting changed
    const ensureUserAccess = updatedChannel.private !== oldChannel?.private;

    void publishChannel(updatedChannel.id, 'update', ensureUserAccess);
    await sweepVoiceAccess();

    enqueueActivityLog({
      type: ActivityLogType.UPDATED_CHANNEL,
      userId: ctx.user.id,
      details: {
        channelId: updatedChannel.id,
        values: input
      }
    });
  });

export { updateChannelRoute };
