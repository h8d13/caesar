import { createGameLedgerBindings } from '../shared-bindings';
import { setRuntime } from './router';
import { CrashRuntime } from './runtime';

const initCrash = () => {
  const runtime = new CrashRuntime(createGameLedgerBindings('crash'));

  setRuntime(runtime);
  runtime.start();
};

export { initCrash };
