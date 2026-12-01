import { socialCreditLedger, users } from '@caesar/shared/db/schema';
import { db } from '@server/db';
import { publishUser } from '@server/db/publishers';
import { getSettings } from '@server/db/queries/server';
import { logger } from '@server/logger';
import { invariant } from '@server/utils/invariant';
import { protectedProcedure, t } from '@server/utils/trpc';
import { eq } from 'drizzle-orm';

// Timer-driven game work runs detached (phase changes, ticks, expiry). An
// unhandled rejection exits Node, so failures are logged here. A failed
// phase change still stops that game's loop.
const runDetached = (label: string, work: Promise<unknown>) => {
  work.catch((error: unknown) => {
    logger.error(`[Games] ${label} failed:`, error);
  });
};

const assertActivitiesEnabled = async (): Promise<void> => {
  const settings = await getSettings();
  invariant(settings.activitiesEnabled, {
    code: 'FORBIDDEN',
    message: 'Activities are disabled on this server'
  });
};

// Activities-gated equivalent of protectedProcedure. Used by every game
// and watch-party router so flipping settings.activitiesEnabled off blocks
// every entry point (queries, mutations, subscriptions) in one swap.
// Standalone `assertActivitiesEnabled()` stays exported for non-game routes
// that touch game data (bank balance, game history).
const activitiesProcedure = protectedProcedure.use(
  t.middleware(async ({ next }) => {
    await assertActivitiesEnabled();
    return next();
  })
);

// Per-user serialization for check-then-debit paths. Reading the balance
// and inserting the debit are separate awaits, so parallel bets (same game
// or across games) could all pass the check and overdraw. One map shared by
// every game and the prediction pool closes that across all of them.
const balanceLocks = new Map<number, Promise<unknown>>();

const withBalanceLock = async <T>(
  userId: number,
  fn: () => Promise<T>
): Promise<T> => {
  const previous = balanceLocks.get(userId) ?? Promise.resolve();
  const current = previous.then(fn);
  // the chain must survive a rejected bet, or one error would wedge the user
  const tail = current.catch(() => {});

  balanceLocks.set(userId, tail);

  try {
    return await current;
  } finally {
    if (balanceLocks.get(userId) === tail) balanceLocks.delete(userId);
  }
};

// The same lock as a procedure middleware, for routes that are one
// check-then-insert from top to bottom (vote limits): two requests from one
// user run one after the other, so the second sees the first one's row.
const serialPerUser = t.middleware(({ ctx, next }) =>
  withBalanceLock(ctx.userId, () => next())
);

// The 4 social-credit-ledger touchpoints every game runtime needs:
// debit/credit a bet, amend it on a settle, broadcast the resulting
// balance, look up the current balance. Differs across games only in
// the ledgerableType tag (so we can attribute entries back to the game
// that created them); the rest is identical and lives here.
const createGameLedgerBindings = (ledgerableType: string) => ({
  createLedgerEntry: async (
    userId: number,
    amount: number,
    ledgerableId: number
  ) => {
    const entry = await db
      .insert(socialCreditLedger)
      .values({
        targetId: userId,
        ledgerableType,
        ledgerableId,
        amount,
        createdAt: Date.now()
      })
      .returning({ id: socialCreditLedger.id })
      .get();
    return entry.id;
  },
  updateLedgerEntry: async (entryId: number, newAmount: number) => {
    await db
      .update(socialCreditLedger)
      .set({ amount: newAmount })
      .where(eq(socialCreditLedger.id, entryId))
      .run();
  },
  onUserBalanceChanged: async (userId: number) => {
    await publishUser(userId, 'update');
  },
  getBalance: async (userId: number) => {
    const result = await db
      .select({ balance: users.socialCredit })
      .from(users)
      .where(eq(users.id, userId))
      .get();
    return result?.balance ?? 0;
  }
});

// Crash and roulette: a round exists from its first bet. Between rounds the
// table idles in the betting phase with no round behind it (this id):
// nothing is written and no timer runs until someone bets. Rounds used to
// follow one another whether or not anyone played, each an insert and an
// update in its rounds table: on a server with the games untouched, a row
// every ten seconds for crash and every 26 for roulette, for good.
const NO_ROUND = 0;

// Concurrent callers share one run: bets arriving together on an idle
// table open the one round.
const singleFlight = (run: () => Promise<void>) => {
  let pending: Promise<void> | null = null;

  return () =>
    (pending ??= run().finally(() => {
      pending = null;
    }));
};

export {
  assertActivitiesEnabled,
  createGameLedgerBindings,
  activitiesProcedure,
  NO_ROUND,
  runDetached,
  serialPerUser,
  singleFlight,
  withBalanceLock
};
