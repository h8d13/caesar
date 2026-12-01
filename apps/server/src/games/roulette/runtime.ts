import { rouletteBets, rouletteRounds } from '@caesar/shared/db/schema';
import {
  isBetWinner,
  LIGHTNING_MULTIPLIERS,
  PAYOUT_MAP,
  type RouletteBetType,
  RoulettePhase,
  type TLightningNumber,
  type TRouletteActiveBet,
  type TRouletteRoundHistory,
  type TRouletteRoundResult,
  type TRouletteStateUpdate
} from '@caesar/shared/games/roulette';
import { db } from '@server/db';
import { createHash, randomInt } from 'crypto';
import { desc, eq, isNotNull } from 'drizzle-orm';
import {
  NO_ROUND,
  runDetached,
  singleFlight,
  withBalanceLock
} from '../shared-bindings';
import {
  BETTING_PHASE_DURATION_MS,
  MAX_BET,
  MAX_BETS_PER_USER,
  MIN_BET,
  RESULT_PHASE_DURATION_MS,
  SPINNING_PHASE_DURATION_MS
} from './constants';
import type { TRouletteLedgerCallbacks } from './types';

type ActiveBetInternal = {
  betId: number;
  userId: number;
  userName: string;
  betType: RouletteBetType;
  betValue: number | null;
  amount: number;
  ledgerEntryId: number;
  profit: number | null;
};

class RouletteRuntime {
  private callbacks: TRouletteLedgerCallbacks;
  private phase: RoulettePhase = RoulettePhase.BETTING;
  private roundId = NO_ROUND;
  private winningNumber = 0;
  private phaseStartedAt = 0;
  private activeBets: ActiveBetInternal[] = [];
  private lightningNumbers: TLightningNumber[] = [];

  private stateSubscribers: Set<(state: TRouletteStateUpdate) => void> =
    new Set();
  private resultSubscribers: Set<(result: TRouletteRoundResult) => void> =
    new Set();

  constructor(callbacks: TRouletteLedgerCallbacks) {
    this.callbacks = callbacks;
  }

  start() {
    this.awaitFirstBet();
  }

  subscribeToState(cb: (state: TRouletteStateUpdate) => void): () => void {
    this.stateSubscribers.add(cb);
    return () => {
      this.stateSubscribers.delete(cb);
    };
  }

  subscribeToResult(cb: (result: TRouletteRoundResult) => void): () => void {
    this.resultSubscribers.add(cb);
    return () => {
      this.resultSubscribers.delete(cb);
    };
  }

  getState(): TRouletteStateUpdate {
    return {
      phase: this.phase,
      roundId: this.roundId,
      phaseStartedAt: this.phaseStartedAt,
      phaseDuration: this.getPhaseDuration(),
      winningNumber:
        this.phase === RoulettePhase.BETTING ? null : this.winningNumber,
      bets: this.getPublicBets(),
      lightningNumbers:
        this.phase === RoulettePhase.BETTING ? [] : this.lightningNumbers
    };
  }

  async getHistory(limit = 20): Promise<TRouletteRoundHistory[]> {
    const rows = await db
      .select({
        id: rouletteRounds.id,
        winningNumber: rouletteRounds.winningNumber,
        lightningNumbers: rouletteRounds.lightningNumbers,
        createdAt: rouletteRounds.startedAt
      })
      .from(rouletteRounds)
      .where(isNotNull(rouletteRounds.endedAt))
      .orderBy(desc(rouletteRounds.id))
      .limit(limit)
      .all();

    return rows.map((row) => ({
      id: row.id,
      winningNumber: row.winningNumber,
      createdAt: row.createdAt,
      lightningNumbers: JSON.parse(row.lightningNumbers) as TLightningNumber[]
    }));
  }

  async placeBet(
    userId: number,
    userName: string,
    betType: RouletteBetType,
    betValue: number | null,
    amount: number
  ): Promise<void> {
    // Locked: the per-round bet cap only holds once the bet is pushed.
    return withBalanceLock(userId, async () => {
      if (this.phase !== RoulettePhase.BETTING) {
        throw new Error('Bets can only be placed during the betting phase');
      }

      if (amount < MIN_BET || amount > MAX_BET) {
        throw new Error(`Bet must be between ${MIN_BET} and ${MAX_BET}`);
      }

      const userBetCount = this.activeBets.filter(
        (b) => b.userId === userId
      ).length;
      if (userBetCount >= MAX_BETS_PER_USER) {
        throw new Error(`Maximum ${MAX_BETS_PER_USER} bets per round`);
      }

      const balance = await this.callbacks.getBalance(userId);
      if (balance < amount) {
        throw new Error('Insufficient balance');
      }

      if (this.roundId === NO_ROUND) await this.openRound();

      const ledgerEntryId = await this.callbacks.createLedgerEntry(
        userId,
        -amount,
        this.roundId
      );

      const bet = await db
        .insert(rouletteBets)
        .values({
          roundId: this.roundId,
          userId,
          betType,
          betValue,
          amount,
          ledgerEntryId,
          createdAt: Date.now()
        })
        .returning({ id: rouletteBets.id })
        .get();

      this.activeBets.push({
        betId: bet.id,
        userId,
        userName,
        betType,
        betValue,
        amount,
        ledgerEntryId,
        profit: null
      });

      this.notifyStateSubscribers();
      await this.callbacks.onUserBalanceChanged(userId);
    });
  }

  async removeBet(userId: number, betId: number): Promise<void> {
    if (this.phase !== RoulettePhase.BETTING) {
      throw new Error('Bets can only be removed during the betting phase');
    }

    const betIndex = this.activeBets.findIndex(
      (b) => b.betId === betId && b.userId === userId
    );
    if (betIndex === -1) {
      throw new Error('Bet not found');
    }

    const bet = this.activeBets[betIndex];
    if (!bet) {
      throw new Error('Bet not found');
    }

    // Refund by setting ledger entry to 0
    await this.callbacks.updateLedgerEntry(bet.ledgerEntryId, 0);

    await db.delete(rouletteBets).where(eq(rouletteBets.id, bet.betId)).run();

    // not betIndex: a concurrent removal during the awaits above shifts the
    // array, and the stale index would drop another player's bet
    const currentIndex = this.activeBets.indexOf(bet);

    if (currentIndex !== -1) this.activeBets.splice(currentIndex, 1);

    this.notifyStateSubscribers();
    await this.callbacks.onUserBalanceChanged(userId);
  }

  // --- Private methods ---

  // Betting is open, on no round yet (NO_ROUND).
  private awaitFirstBet() {
    this.phase = RoulettePhase.BETTING;
    this.activeBets = [];
    this.roundId = NO_ROUND;
    this.phaseStartedAt = Date.now();

    this.notifyStateSubscribers();
  }

  // The first bet opens the round: its outcome is drawn and stored before
  // that bet, or any other, is taken, and the countdown the rest of the
  // table can still bet in starts now. Bets arriving together share the
  // one round.
  private openRound = singleFlight(() => this.insertRound());

  private async insertRound() {
    const winningNumber = this.generateWinningNumber();
    const lightningNumbers = this.generateLightningNumbers();
    const startedAt = Date.now();

    const round = await db
      .insert(rouletteRounds)
      .values({
        winningNumber,
        lightningNumbers: JSON.stringify(lightningNumbers),
        hash: this.hashWinningNumber(winningNumber),
        startedAt
      })
      .returning({ id: rouletteRounds.id })
      .get();

    this.winningNumber = winningNumber;
    this.lightningNumbers = lightningNumbers;
    this.roundId = round.id;
    this.phaseStartedAt = startedAt;

    this.notifyStateSubscribers();

    setTimeout(() => {
      this.startSpinningPhase();
    }, BETTING_PHASE_DURATION_MS);
  }

  private startSpinningPhase() {
    this.phase = RoulettePhase.SPINNING;
    this.phaseStartedAt = Date.now();

    this.notifyStateSubscribers();

    setTimeout(() => {
      runDetached('roulette result phase', this.startResultPhase());
    }, SPINNING_PHASE_DURATION_MS);
  }

  private async startResultPhase() {
    this.phase = RoulettePhase.RESULT;
    this.phaseStartedAt = Date.now();

    // Resolve all bets
    for (const bet of this.activeBets) {
      try {
        const won = isBetWinner(bet.betType, bet.betValue, this.winningNumber);
        if (won) {
          // Check if this is a STRAIGHT bet on a lightning number
          const lightning = this.lightningNumbers.find(
            (ln) => ln.number === bet.betValue
          );
          const payoutMultiplier =
            bet.betType === 'straight' && lightning
              ? lightning.multiplier
              : PAYOUT_MAP[bet.betType];
          const profit = bet.amount * payoutMultiplier;
          bet.profit = profit;
          await this.callbacks.updateLedgerEntry(bet.ledgerEntryId, profit);
        } else {
          bet.profit = -bet.amount;
        }

        await db
          .update(rouletteBets)
          .set({ profit: bet.profit })
          .where(eq(rouletteBets.id, bet.betId))
          .run();
      } catch (e) {
        console.error(`Failed to resolve roulette bet ${bet.betId}:`, e);
      }
    }

    await db
      .update(rouletteRounds)
      .set({ endedAt: Date.now() })
      .where(eq(rouletteRounds.id, this.roundId))
      .run();

    const result: TRouletteRoundResult = {
      roundId: this.roundId,
      winningNumber: this.winningNumber,
      bets: this.getPublicBets(),
      lightningNumbers: this.lightningNumbers
    };

    // Notify balance changes for all users who had bets
    const userIds = new Set(this.activeBets.map((b) => b.userId));
    for (const userId of userIds) {
      await this.callbacks.onUserBalanceChanged(userId);
    }

    this.notifyStateSubscribers();
    this.notifyResultSubscribers(result);

    setTimeout(() => {
      this.awaitFirstBet();
    }, RESULT_PHASE_DURATION_MS);
  }

  private generateLightningNumbers(): TLightningNumber[] {
    // 0-2 lightning numbers (mean ~1/round). The multipliers (mean ~212x) are
    // large, so at higher frequencies a straight bet's EV turns player-positive
    // and the bank bleeds; capping the count near 1 keeps a ~2.9% house edge
    // alongside the 30:1 standard straight payout.
    const count = randomInt(3); // 0-2 lightning numbers
    const available = Array.from({ length: 37 }, (_, i) => i); // 0-36
    const selected: TLightningNumber[] = [];

    for (let i = 0; i < count; i++) {
      const idx = randomInt(available.length);
      const num = available.splice(idx, 1)[0]!;
      const multiplier =
        LIGHTNING_MULTIPLIERS[randomInt(LIGHTNING_MULTIPLIERS.length)]!;
      selected.push({ number: num, multiplier });
    }

    return selected;
  }

  private generateWinningNumber(): number {
    return randomInt(37); // 0-36
  }

  private hashWinningNumber(number: number): string {
    return createHash('sha256')
      .update(String(number) + '-' + Date.now())
      .digest('hex');
  }

  private getPublicBets(): TRouletteActiveBet[] {
    return this.activeBets.map((b) => ({
      betId: b.betId,
      userId: b.userId,
      userName: b.userName,
      betType: b.betType,
      betValue: b.betValue,
      amount: b.amount,
      profit: b.profit
    }));
  }

  private getPhaseDuration(): number | null {
    // no countdown before the first bet
    if (this.phase === RoulettePhase.BETTING) {
      return this.roundId === NO_ROUND ? null : BETTING_PHASE_DURATION_MS;
    }

    if (this.phase === RoulettePhase.SPINNING)
      return SPINNING_PHASE_DURATION_MS;
    return RESULT_PHASE_DURATION_MS;
  }

  private notifyStateSubscribers() {
    const state = this.getState();
    for (const cb of this.stateSubscribers) {
      cb(state);
    }
  }

  private notifyResultSubscribers(result: TRouletteRoundResult) {
    for (const cb of this.resultSubscribers) {
      cb(result);
    }
  }
}

export { RouletteRuntime };
