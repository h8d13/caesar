import { socialCreditLedger } from '@caesar/shared/db/schema';
import { tdb } from '@server/__tests__/setup';

// Nobody has social credit in the seed: gives a user some to bet with.
const fund = (userId: number, amount: number) =>
  tdb.insert(socialCreditLedger).values({
    targetId: userId,
    voterId: null,
    ledgerableType: 'test',
    ledgerableId: null,
    amount,
    createdAt: Date.now()
  });

export { fund };
