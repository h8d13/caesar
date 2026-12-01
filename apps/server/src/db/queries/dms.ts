import { ChannelType } from '@caesar/shared';
import type { TDirectMessageConversation } from '@caesar/shared';
import { directMessages, messages } from '@caesar/shared/db/schema';
import { TRPCError } from '@trpc/server';
import { and, eq, inArray, max, or, sql } from 'drizzle-orm';
import { db } from '..';
import { prepared } from '../prepared';
import { getChannelAccessRow, getUnreadCounts } from './channels';
import { getSettings } from './server';

const normalizePair = (a: number, b: number): [number, number] =>
  a < b ? [a, b] : [b, a];

// returns the DM channel between the two users
const getDirectMessageChannel = async (
  userOneId: number,
  userTwoId: number
) => {
  const [a, b] = normalizePair(userOneId, userTwoId);

  return await db
    .select()
    .from(directMessages)
    .where(
      and(eq(directMessages.userOneId, a), eq(directMessages.userTwoId, b))
    )
    .limit(1)
    .get();
};

// also a subquery (getChannelAccess): the one spelling of "the DMs a user
// is in"
const dmChannelIdsSelect = () =>
  db
    .select({
      channelId: directMessages.channelId
    })
    .from(directMessages)
    .where(
      or(
        eq(directMessages.userOneId, sql.placeholder('userId')),
        eq(directMessages.userTwoId, sql.placeholder('userId'))
      )
    );

const dmChannelIdsQuery = prepared(dmChannelIdsSelect);

const getDirectMessageChannelIdsForUser = async (
  userId: number
): Promise<number[]> => {
  const rows = await dmChannelIdsQuery().all({ userId });

  return rows.map((row) => row.channelId);
};

// returns all DM channels the user is a participant in along with metadata
const getDirectMessageConversations = async (
  userId: number
): Promise<TDirectMessageConversation[]> => {
  const rows = await db
    .select()
    .from(directMessages)
    .where(
      or(
        eq(directMessages.userOneId, userId),
        eq(directMessages.userTwoId, userId)
      )
    );

  if (rows.length === 0) {
    return [];
  }

  const channelIds = rows.map((row) => row.channelId);

  const [lastMessageRows, unreadMapRaw] = await Promise.all([
    db
      .select({
        channelId: messages.channelId,
        lastMessageAt: max(messages.createdAt)
      })
      .from(messages)
      .where(inArray(messages.channelId, channelIds))
      .groupBy(messages.channelId),
    // rows are this user's own conversations, already cleared
    getUnreadCounts(userId, channelIds)
  ]);

  const lastMessageMap = new Map<number, number>();

  for (const row of lastMessageRows) {
    lastMessageMap.set(row.channelId, row.lastMessageAt ?? 0);
  }

  const conversations = rows.map((row) => {
    const otherUserId =
      row.userOneId === userId ? row.userTwoId : row.userOneId;
    const lastMessageAt = lastMessageMap.get(row.channelId) ?? row.createdAt;

    return {
      channelId: row.channelId,
      userId: otherUserId,
      unreadCount: unreadMapRaw[row.channelId] ?? 0,
      lastMessageAt,
      ephemeralMs: row.ephemeralMs ?? null
    };
  });

  conversations.sort((a, b) => b.lastMessageAt - a.lastMessageAt);

  return conversations;
};

const isDirectMessageChannel = async (channelId: number): Promise<boolean> =>
  (await getChannelAccessRow(channelId))?.type === ChannelType.DM;

// checks if the user is a participant in the DM channel by looking for a matching row in the directMessages table
const isUserDmParticipant = async (
  channelId: number,
  userId: number
): Promise<boolean> => {
  const dm = await db
    .select({ channelId: directMessages.channelId })
    .from(directMessages)
    .where(
      and(
        eq(directMessages.channelId, channelId),
        or(
          eq(directMessages.userOneId, userId),
          eq(directMessages.userTwoId, userId)
        )
      )
    )
    .limit(1)
    .get();

  return !!dm;
};

// Throws unless the channel is a DM and the user one of its two
// participants. A non-DM channel is refused, not waved through: callers
// use this as their only gate on a client-supplied channel id, and a
// silent pass let dms.hangupCall tear down server voice channels. Callers
// that already know the channel is a DM skip the lookup by passing isDm.
const assertDmParticipant = async (
  channelId: number,
  userId: number,
  isDm?: boolean
): Promise<void> => {
  const isDmChannel = isDm ?? (await isDirectMessageChannel(channelId));

  if (!isDmChannel) {
    throw new TRPCError({
      code: 'NOT_FOUND',
      message: 'DM channel not found'
    });
  }

  const isParticipant = await isUserDmParticipant(channelId, userId);

  if (!isParticipant) {
    throw new TRPCError({
      code: 'FORBIDDEN',
      message: 'You are not a participant in this DM channel'
    });
  }
};

// Non-DM: undefined. DM: requires DMs enabled and participation (throws
// otherwise), resolves true so callers can pass it on as isDmParticipant
// instead of looking the row up again.
const assertDmChannel = async (
  channelId: number,
  userId: number,
  isDm?: boolean
): Promise<boolean | undefined> => {
  const isDmChannel = isDm ?? (await isDirectMessageChannel(channelId));

  if (!isDmChannel) return undefined;

  const settings = await getSettings();

  if (!settings.directMessagesEnabled) {
    throw new TRPCError({
      code: 'FORBIDDEN',
      message: 'Direct messages are disabled on this server'
    });
  }

  // isDm is already established, so this must not re-read the channel row.
  await assertDmParticipant(channelId, userId, true);

  return true;
};

const getDmEphemeralMs = async (channelId: number): Promise<number | null> => {
  const row = await db
    .select({ ephemeralMs: directMessages.ephemeralMs })
    .from(directMessages)
    .where(eq(directMessages.channelId, channelId))
    .limit(1)
    .get();

  return row?.ephemeralMs ?? null;
};

const getDirectMessageChannelParticipantIds = async (
  channelId: number
): Promise<number[]> => {
  const dm = await db
    .select({
      userOneId: directMessages.userOneId,
      userTwoId: directMessages.userTwoId
    })
    .from(directMessages)
    .where(eq(directMessages.channelId, channelId))
    .limit(1)
    .get();

  if (!dm) return [];

  return [dm.userOneId, dm.userTwoId];
};

export {
  assertDmChannel,
  assertDmParticipant,
  dmChannelIdsSelect,
  getDirectMessageChannel,
  getDirectMessageChannelIdsForUser,
  getDirectMessageChannelParticipantIds,
  getDirectMessageConversations,
  getDmEphemeralMs,
  isDirectMessageChannel,
  isUserDmParticipant,
  normalizePair
};
