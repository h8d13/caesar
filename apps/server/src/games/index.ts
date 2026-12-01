import { initCoinflip } from './coinflip/init';
import { initCrash } from './crash/init';
import { initRoulette } from './roulette/init';

// Single boot entry point for the game runtimes, same shape as crons/ and
// runtimes/. Adding a game touches this file plus routers/index.ts, not the
// server bootstrap. Crash and roulette start idle and write nothing until
// someone bets.
const initGames = async () => {
  initCrash();
  initRoulette();
  await initCoinflip();
};

export { initGames };
