'use server';

import fs from 'fs/promises';

import { ensurePermission } from '@/lib/permissions';
import { recordAudit } from '@/lib/audit';
import {
  extractWorkerBlock,
  findCmsConfigPath,
  parseWorkerBlock,
  readConfiguredWorkers,
  WORKER_HOST_PATTERN,
} from '@/lib/worker-endpoints';

type WorkerEntry = { host: string; port: number };

export async function getWorkers(): Promise<WorkerEntry[]> {
  await ensurePermission('settings:read');
  await ensurePermission('settings:list');

  try {
    const workers = await readConfiguredWorkers();
    // Why count and not the endpoints: these are the deployment's internal hosts and ports, and
    // an audit table is the wrong place to keep them. The row answers who asked and how much
    // the request revealed, which is what a later disclosure has to be weighed against.
    await recordAudit({
      verb: 'worker_config:view',
      entity: 'worker_config',
      afterValues: { count: workers.length },
      result: 'success',
    });
    return workers.map(({ host, port }) => ({ host, port }));
  } catch (error) {
    console.error('Failed to parse workers from cms.toml', error);
    await recordAudit({
      verb: 'worker_config:view',
      entity: 'worker_config',
      afterValues: { error: error instanceof Error ? error.name : 'UnknownError' },
      result: 'failure',
    });
    return [];
  }
}

function findInvalidWorkerEntries(workers: WorkerEntry[]): string[] {
  const invalidEntries: string[] = [];

  for (const worker of workers) {
    const validHost = typeof worker.host === 'string' && WORKER_HOST_PATTERN.test(worker.host);
    const validPort = Number.isInteger(worker.port) && worker.port >= 1 && worker.port <= 65535;
    if (!validHost || !validPort) {
      invalidEntries.push(`${worker.host}:${worker.port}`);
    }
  }

  return invalidEntries;
}

function applyWorkerBlock(content: string, workers: WorkerEntry[]): string | null {
  if (!/Worker\s*=\s*\[[\s\S]*?\]/.test(content)) return null;

  const workerString = 'Worker = [\n' + workers.map(w => `    ["${w.host}", ${w.port}],`).join('\n') + '\n]';
  return content.replace(/Worker\s*=\s*\[[\s\S]*?\]/, workerString);
}

export async function updateWorkers(workers: { host: string; port: number }[]) {
  await ensurePermission('settings:update');

  const invalidEntries = findInvalidWorkerEntries(workers);
  if (invalidEntries.length > 0) {
    return { success: false, error: `Invalid hostnames or ports: ${invalidEntries.join(', ')}` };
  }

  const configPath = await findCmsConfigPath();
  if (!configPath) return { success: false, error: 'cms.toml not found' };

  try {
    const content = await fs.readFile(configPath, 'utf-8');

    const updated = applyWorkerBlock(content, workers);
    if (updated === null) {
      return { success: false, error: 'Worker configuration block not found in cms.toml' };
    }

    const previousBlock = extractWorkerBlock(content);
    const previousWorkers = previousBlock === null ? [] : parseWorkerBlock(previousBlock);
    await fs.writeFile(configPath, updated);
    await recordAudit({
      verb: 'settings:update',
      entity: 'worker_config',
      beforeValues: { workers: previousWorkers },
      afterValues: { workers },
      result: 'success',
    });
    return { success: true };
  } catch (error) {
    console.error('Failed to update workers', error);
    return { success: false, error: 'Failed to write cms.toml' };
  }
}
