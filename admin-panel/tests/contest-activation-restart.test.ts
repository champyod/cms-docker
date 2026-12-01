import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Activating a contest is a database write followed by a restart of the contest stack:
 * contests.is_active is the single source of truth, the contest services read it once at startup,
 * and nothing about the active contest rides on config.toml any more.
 *
 * Why child_process is mocked: the restart is a real `docker restart`, and what has to be asserted
 * is the command the panel issues and the order it issues it in — not a daemon's answer.
 */
const mocks = vi.hoisted(() => ({
  executeRaw: vi.fn(),
  recordAudit: vi.fn(),
  execFile: vi.fn(),
  order: [] as string[],
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    $executeRaw: mocks.executeRaw,
  },
}));

vi.mock('@/lib/permissions', () => ({
  ensurePermission: vi.fn(async () => {}),
  requirePermission: vi.fn(async () => {}),
}));

vi.mock('@/lib/server/authorization', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/server/authorization')>();
  return { ...actual, requirePermission: vi.fn(async () => {}) };
});

vi.mock('@/lib/audit', () => ({ recordAudit: mocks.recordAudit }));

vi.mock('child_process', () => ({ exec: vi.fn(), execFile: mocks.execFile }));

import { restartContestStack } from '@/lib/deploy-config';
import { activateContest } from '@/lib/services/contests';

/** The containers the restart covers, in the order the panel restarts them: nginx last. */
const RESTART_ARGV = [
  'restart',
  'cms-contest-web-server',
  'cms-evaluation-service',
  'cms-proxy-service',
  'cms-nginx-contest',
];

const DOCKER_OK = (_file: string, _args: string[], callback: (error: Error | null, result: { stdout: string; stderr: string }) => void): void => {
  callback(null, { stdout: '', stderr: '' });
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.order.length = 0;
  mocks.recordAudit.mockResolvedValue(undefined);
  mocks.executeRaw.mockImplementation(async () => {
    mocks.order.push('write');
    return 1;
  });
  mocks.execFile.mockImplementation((file: string, args: string[], callback: Parameters<typeof DOCKER_OK>[2]) => {
    mocks.order.push('restart');
    DOCKER_OK(file, args, callback);
  });
});

describe('restarting the contest stack', () => {
  it('restarts every contest container through the docker socket, nginx last', async () => {
    await restartContestStack();
    // The third argument is promisify's callback: the panel issues one `docker restart` for all four.
    expect(mocks.execFile).toHaveBeenCalledExactlyOnceWith('docker', RESTART_ARGV, expect.any(Function));
  });

  it('reports a restart the daemon refused', async () => {
    mocks.execFile.mockImplementation((_file: string, _args: string[], callback: (error: Error | null) => void) => {
      callback(new Error('docker restart failed'));
    });
    await expect(restartContestStack()).rejects.toThrow(/docker restart failed/);
  });
});

describe('activating a contest', () => {
  it('flags the row active and only then restarts the stack', async () => {
    await expect(activateContest(12)).resolves.toEqual({ success: true });
    expect(mocks.executeRaw.mock.calls[0][1]).toBe(12);
    // The order is the property: a restart before the row is written would bring the stack back on
    // the previous contest.
    expect(mocks.order).toEqual(['write', 'restart']);
  });

  it('reports a failed restart without recording the switch as a success', async () => {
    mocks.execFile.mockImplementation((_file: string, _args: string[], callback: (error: Error | null) => void) => {
      callback(new Error('Cannot connect to the Docker daemon'));
    });
    await expect(activateContest(12)).resolves.toEqual({ success: false, error: 'Cannot connect to the Docker daemon' });
    expect(mocks.recordAudit).not.toHaveBeenCalled();
  });
});
