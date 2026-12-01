import { channelReadStates } from '@caesar/shared/db/schema';
import { db } from '..';

// Moves a user's read pointer in a channel to a message, returning when.
const markChannelRead = async (
  userId: number,
  channelId: number,
  lastReadMessageId: number
): Promise<number> => {
  const lastReadAt = Date.now();

  await db
    .insert(channelReadStates)
    .values({ channelId, userId, lastReadMessageId, lastReadAt })
    .onConflictDoUpdate({
      target: [channelReadStates.channelId, channelReadStates.userId],
      set: { lastReadMessageId, lastReadAt }
    });

  return lastReadAt;
};

export { markChannelRead };
