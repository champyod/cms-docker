import { exec, execFile } from 'child_process';
import util from 'util';

import { readActiveContestId, writeActiveContestId } from '@/lib/active-contest';
import { getRepoRoot } from '@/lib/repo-root';
import type { DeployMeta } from '@/lib/deploy-operation-store';

const execPromise = util.promisify(exec);
const execFilePromise = util.promisify(execFile);

const CONFIG_SYNC_COMMAND = 'bash scripts/__config_sync.sh';

export async function runConfigSync(): Promise<void> {
  await execPromise(CONFIG_SYNC_COMMAND, { cwd: getRepoRoot() });
}

/**
 * The containers that hold the active contest: the three contest services resolve it once at
 * startup (see src/scripts/cmsContestWebServer), and the nginx front caches their address. nginx
 * last, so it resolves the address the web server came back on.
 */
const CONTEST_STACK_CONTAINERS = [
  'cms-contest-web-server',
  'cms-evaluation-service',
  'cms-proxy-service',
  'cms-nginx-contest',
] as const;

/**
 * Restarts the contest stack so it serves the contest the database now flags active.
 *
 * Why a restart and not a config sync: contests.is_active is the single source of truth, nothing
 * derives the active contest into config.toml any more, and a restart is what makes the running
 * services read the row again. Why docker rather than compose: the panel already holds the socket,
 * so it can name the containers without resolving the project's files, mode or host location.
 */
export async function restartContestStack(): Promise<void> {
  await execFilePromise('docker', ['restart', ...CONTEST_STACK_CONTAINERS]);
}

/** Puts the active row back to `previous`; a no-op when the operation replaced nothing. */
export async function revertActiveContest(previous: number | undefined): Promise<void> {
  if (previous === undefined) return;
  try {
    await writeActiveContestId(previous);
  } catch {
    // Best-effort: the caller is already reporting a failure, and a settle with a previous
    // id still recorded retries the revert. Throwing here would replace that error.
  }
}

/**
 * Reverts the active contest for a deploy that will not complete, in the database.
 *
 * Why the database: contests.is_active is the single source of truth, so the revert is a row write
 * and the restart below is what makes the stack follow it. Why the ownership check: the revert is
 * only correct while this operation is the last writer of is_active, so a row already on another
 * contest belongs to a newer deploy and is left alone. A read that fails is reported, not guessed.
 */
export async function rollbackContestId(meta: DeployMeta): Promise<string | null> {
  if (meta.previousContestId === undefined) return null;
  try {
    const current = await readActiveContestId();
    if (current !== meta.contestId) return null;
    await writeActiveContestId(meta.previousContestId);
    await restartContestStack();
    return null;
  } catch (error) {
    return `Rollback to contest #${meta.previousContestId} failed: ${(error as Error).message}`;
  }
}
