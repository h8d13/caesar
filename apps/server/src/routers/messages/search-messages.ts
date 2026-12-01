import { channelHoldsMessages, ChannelType } from '@caesar/shared';
import { messages } from '@caesar/shared/db/schema';
import { config } from '@server/config';
import { db } from '@server/db';
import { prepared } from '@server/db/prepared';
import { getChannelAccess } from '@server/db/queries/channels';
import { protectedProcedure, rateLimitedProcedure } from '@server/utils/trpc';
import { and, desc, gte, inArray, isNull, type SQL, sql } from 'drizzle-orm';
import { z } from 'zod';

const GLOB_SPECIAL_CHARS = new Set(['*', '?', '[']);

// a GLOB character class matches exactly one code point
const isSingleCodePoint = (value: string) => {
  const codePoint = value.codePointAt(0);

  return codePoint !== undefined && String.fromCodePoint(codePoint) === value;
};

// SQLite LIKE only folds ASCII case, so build a GLOB with a [xX] class per
// cased char instead (é matches É). Bracketing the glob specials keeps the
// query literal.
const buildCaseInsensitiveGlob = (value: string) => {
  let pattern = '';

  for (const char of value) {
    const lower = char.toLowerCase();
    const upper = char.toUpperCase();
    // skip folds that change length (ß -> SS): a class matches one char
    const isCased =
      lower !== upper && isSingleCodePoint(lower) && isSingleCodePoint(upper);

    if (isCased) {
      pattern += `[${lower}${upper}]`;
    } else if (GLOB_SPECIAL_CHARS.has(char)) {
      pattern += `[${char}]`;
    } else {
      pattern += char;
    }
  }

  return `*${pattern}*`;
};

// How many of the newest messages (of the whole server) a search across
// channels tries before searching in full.
const RECENT_MESSAGES = 10_000;

// where that window starts; nothing when the server holds fewer messages
const oldestRecentMessageQuery = prepared(() =>
  db
    .select({ createdAt: messages.createdAt })
    .from(messages)
    .orderBy(desc(messages.createdAt))
    .limit(1)
    .offset(RECENT_MESSAGES)
);

const searchMessagesRoute = rateLimitedProcedure(protectedProcedure, {
  maxRequests: config.rateLimiters.searchMessages.maxRequests,
  windowMs: config.rateLimiters.searchMessages.windowMs,
  logLabel: 'searchMessages'
})
  .input(
    z.object({
      query: z.string().min(1).max(200),
      limit: z.number().int().min(1).max(50).default(25),
      // when set, restricts the search to a single channel (DM or text).
      // still limited to the channels the user can view.
      channelId: z.number().optional()
    })
  )
  .query(async ({ ctx, input }) => {
    const { query, limit, channelId } = input;

    // getChannelAccess applies
    // VIEW_CHANNEL (DM participation included) in one batch instead of a
    // permission check per channel on the server.
    const searchable = (await getChannelAccess(ctx.userId)).channels.filter(
      (c) =>
        channelHoldsMessages(c.type) &&
        (channelId === undefined || c.id === channelId)
    );

    if (searchable.length === 0) {
      return [];
    }

    const accessibleIds = searchable.map((c) => c.id);
    const dmChannelIds = new Set(
      searchable.filter((c) => c.type === ChannelType.DM).map((c) => c.id)
    );
    const withIsDm = <T extends { channelId: number }>(rows: T[]) =>
      rows.map((row) => ({ ...row, isDm: dmChannelIds.has(row.channelId) }));

    const matching = (inChannels: SQL | undefined) =>
      db
        .select({
          id: messages.id,
          content: messages.content,
          channelId: messages.channelId,
          userId: messages.userId,
          createdAt: messages.createdAt
        })
        .from(messages)
        .where(
          and(
            inChannels,
            // ephemeral DM messages (expiresAt set) hold base64 ciphertext:
            // the server can't search them, and GLOB would match random
            // base64
            isNull(messages.expiresAt),
            sql`${messages.content} GLOB ${buildCaseInsensitiveGlob(query)}`
          )
        )
        .orderBy(desc(messages.createdAt))
        .limit(limit);

    // Newest matches first, up to the limit. One channel is read newest
    // first off its (channel_id, created_at) index and stops at the limit.
    // Across several, SQLite reads each channel's rows and sorts every
    // match to find the newest: a search globs and sorts everything the
    // user can read, whatever the term.
    //
    // So the newest messages are tried first, in the order asked for: a
    // term in common use fills the page from them and the search is over.
    // Otherwise it is run in full as before, the probe having cost a
    // bounded walk and not, as an unbounded one would, a pass over every
    // message the user cannot read.
    if (accessibleIds.length > 1) {
      const oldestRecent = await oldestRecentMessageQuery().get();

      if (oldestRecent) {
        const recent = await matching(
          and(
            gte(messages.createdAt, oldestRecent.createdAt),
            // the unary + keeps channel_id out of the index choice: the
            // range is walked on created_at, the channel checked per row
            inArray(sql`+${messages.channelId}`, accessibleIds)
          )
        );

        if (recent.length === limit) return withIsDm(recent);
      }
    }

    return withIsDm(await matching(inArray(messages.channelId, accessibleIds)));
  });

export { searchMessagesRoute };
