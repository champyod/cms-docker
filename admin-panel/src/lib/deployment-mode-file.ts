import { readConfigValue } from '@/lib/config-store';
import { parseDeploymentModeValue, type DeploymentModeSetting } from '@/lib/deployment-mode';

/**
 * The mode the deployment runs in, read from the runtime configuration store.
 *
 * WHY not process.env: that carries only the value a previous `./cms config sync` copied into .env,
 * so it lags an edit by a deploy. WHY not config.toml any more: the file is the seed and the store is
 * what the runtime reads, so a screen answering from the file would keep showing the value the
 * operator typed before a panel write replaced it.
 *
 * WHY the unused `root` parameter stays: every restart, deploy and rebuild path already passes it,
 * and the store is process-wide, so the value no longer depends on which checkout asked.
 */
export async function readDeploymentModeSetting(_root?: string): Promise<DeploymentModeSetting> {
  return parseDeploymentModeValue(await readConfigValue('admin', 'DEPLOYMENT_TYPE'));
}
