import { logger } from '../logger';
import { cleanupFiles } from './cleanup-files';
import { pruneE2eeSessionKeys } from './prune-e2ee-session-keys';
import { pruneExpiredMessages } from './prune-expired';
import { pruneExpiredStatuses } from './prune-expired-statuses';

const EVERY_15_MINUTES = 15 * 60 * 1000;

const JOBS = [
  cleanupFiles,
  pruneExpiredMessages,
  pruneExpiredStatuses,
  pruneE2eeSessionKeys
];

// each job runs once at boot, then on its interval
const schedule = (job: () => Promise<void>, intervalMs: number) => {
  const run = () =>
    job().catch((error) =>
      logger.error(`[Crons] ${job.name} failed:`, error)
    );

  void run();
  setInterval(run, intervalMs).unref();
};

const loadCrons = () => {
  logger.debug('Loading crons...');

  for (const job of JOBS) schedule(job, EVERY_15_MINUTES);
};

export { loadCrons };
