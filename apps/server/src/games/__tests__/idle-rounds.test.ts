import { crashRounds, rouletteRounds } from '@caesar/shared/db/schema';
import { CrashPhase } from '@caesar/shared/games/crash';
import { RouletteBetType, RoulettePhase } from '@caesar/shared/games/roulette';
import { tdb } from '@server/__tests__/setup';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  test,
  vi
} from 'vite-plus/test';
import { BETTING_PHASE_DURATION_MS as CRASH_BETTING_MS } from '../crash/constants';
import { CrashRuntime } from '../crash/runtime';
import { BETTING_PHASE_DURATION_MS as ROULETTE_BETTING_MS } from '../roulette/constants';
import { RouletteRuntime } from '../roulette/runtime';
import { createGameLedgerBindings } from '../shared-bindings';
import { fund } from './fund';

// Phase changes are timers, their work is real database I/O: step the
// fake clock a quarter second at a time and give that I/O a real moment to
// settle in between, until the check holds.
const realSetTimeout = globalThis.setTimeout;
const settle = () => new Promise((resolve) => realSetTimeout(resolve, 2));

const until = async (check: () => void) => {
  for (let step = 0; step < 1_000; step++) {
    try {
      check();
      return;
    } catch {
      await vi.advanceTimersByTimeAsync(250);
      await settle();
    }
  }

  check();
};

// Fake timers throughout: a round a test leaves open would otherwise run
// its phases, and write to the shared test db, under the tests after it.
beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('crash: a round exists from its first bet', () => {
  test('an idle table writes no round and runs no timer', async () => {
    const runtime = new CrashRuntime(createGameLedgerBindings('crash'));

    runtime.start();

    expect(vi.getTimerCount()).toBe(0);
    expect(await tdb.select().from(crashRounds)).toHaveLength(0);
    expect(runtime.getState()).toMatchObject({
      phase: CrashPhase.BETTING,
      roundId: 0,
      phaseDuration: null,
      bets: []
    });
  });

  test('bets arriving together open one round and its countdown', async () => {
    const runtime = new CrashRuntime(createGameLedgerBindings('crash'));

    runtime.start();
    await fund(2, 100);
    await fund(3, 100);

    await Promise.all([
      runtime.placeBet(2, 'two', 10),
      runtime.placeBet(3, 'three', 10)
    ]);

    const rounds = await tdb.select().from(crashRounds);
    const state = runtime.getState();

    expect(rounds).toHaveLength(1);
    expect(state.roundId).toBe(rounds[0]!.id);
    expect(state.phaseDuration).toBe(CRASH_BETTING_MS);
    expect(state.bets.map((bet) => bet.userId).sort((a, b) => a - b)).toEqual([
      2, 3
    ]);
  });

  test('a bet that cannot be paid opens no round', async () => {
    const runtime = new CrashRuntime(createGameLedgerBindings('crash'));

    runtime.start();

    await expect(runtime.placeBet(2, 'two', 10)).rejects.toThrow(
      'Insufficient balance'
    );
    expect(await tdb.select().from(crashRounds)).toHaveLength(0);
    expect(runtime.getState().roundId).toBe(0);
  });

  test('after its round the table idles again', async () => {
    vi.spyOn(
      CrashRuntime.prototype as any,
      'generateCrashPoint'
    ).mockReturnValue(1.2);

    const runtime = new CrashRuntime(createGameLedgerBindings('crash'));
    const results: unknown[] = [];

    runtime.subscribeToResult((result) => results.push(result));
    runtime.start();
    await fund(2, 100);
    await runtime.placeBet(2, 'two', 10);

    const { roundId } = runtime.getState();

    await until(() => expect(runtime.getState().phase).toBe(CrashPhase.FLYING));
    await until(() => expect(results).toHaveLength(1));
    // back to betting, on no round, with nothing scheduled
    await until(() =>
      expect(runtime.getState()).toMatchObject({
        phase: CrashPhase.BETTING,
        roundId: 0,
        phaseDuration: null,
        bets: []
      })
    );
    expect(vi.getTimerCount()).toBe(0);

    const rounds = await tdb.select().from(crashRounds);

    expect(rounds).toHaveLength(1);
    expect(rounds[0]).toMatchObject({ id: roundId, crashPoint: 1.2 });
    expect(rounds[0]!.endedAt).not.toBeNull();

    // and the next bet opens the next round
    await runtime.placeBet(2, 'two', 10);
    expect(await tdb.select().from(crashRounds)).toHaveLength(2);
  });
});

describe('roulette: a round exists from its first bet', () => {
  test('an idle table writes no round and runs no timer', async () => {
    const runtime = new RouletteRuntime(createGameLedgerBindings('roulette'));

    runtime.start();

    expect(vi.getTimerCount()).toBe(0);
    expect(await tdb.select().from(rouletteRounds)).toHaveLength(0);
    expect(runtime.getState()).toMatchObject({
      phase: RoulettePhase.BETTING,
      roundId: 0,
      phaseDuration: null,
      winningNumber: null,
      bets: []
    });
  });

  test('bets arriving together open one round and its countdown', async () => {
    const runtime = new RouletteRuntime(createGameLedgerBindings('roulette'));

    runtime.start();
    await fund(2, 100);
    await fund(3, 100);

    await Promise.all([
      runtime.placeBet(2, 'two', RouletteBetType.RED, null, 10),
      runtime.placeBet(3, 'three', RouletteBetType.BLACK, null, 10)
    ]);

    const rounds = await tdb.select().from(rouletteRounds);
    const state = runtime.getState();

    expect(rounds).toHaveLength(1);
    expect(state.roundId).toBe(rounds[0]!.id);
    expect(state.phaseDuration).toBe(ROULETTE_BETTING_MS);
    expect(state.bets).toHaveLength(2);
  });

  test('after its round the table idles again', async () => {
    const runtime = new RouletteRuntime(createGameLedgerBindings('roulette'));
    const results: unknown[] = [];

    runtime.subscribeToResult((result) => results.push(result));
    runtime.start();
    await fund(2, 100);
    await runtime.placeBet(2, 'two', RouletteBetType.RED, null, 10);

    await until(() =>
      expect(runtime.getState().phase).toBe(RoulettePhase.SPINNING)
    );
    await until(() => expect(results).toHaveLength(1));
    await until(() =>
      expect(runtime.getState()).toMatchObject({
        phase: RoulettePhase.BETTING,
        roundId: 0,
        phaseDuration: null,
        bets: []
      })
    );
    expect(vi.getTimerCount()).toBe(0);

    const rounds = await tdb.select().from(rouletteRounds);

    expect(rounds).toHaveLength(1);
    expect(rounds[0]!.endedAt).not.toBeNull();
  });
});
