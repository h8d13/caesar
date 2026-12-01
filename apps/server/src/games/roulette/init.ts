import { createGameLedgerBindings } from '../shared-bindings';
import { setRuntime } from './router';
import { RouletteRuntime } from './runtime';

const initRoulette = () => {
  const runtime = new RouletteRuntime(createGameLedgerBindings('roulette'));

  setRuntime(runtime);
  runtime.start();
};

export { initRoulette };
