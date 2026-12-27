// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MotionGlobalConfig } from 'motion/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DictionaryProvider } from '@/components/providers/DictionaryProvider';
import { LanesBoard } from '@/components/evaluation/lanes-board/LanesBoard';
import type { LanesBoardData, ServiceRecord } from '@/lib/api/contracts';
import { PrincipalProvider } from '@/lib/auth/principalContext';
import { authCoordinator } from '@/lib/auth/authCoordinator';
import en from '@/dictionaries/en.json';

MotionGlobalConfig.skipAnimations = true;

const mocks = vi.hoisted(() => ({
  assignLaneWorker: vi.fn(),
  assignSubmissionToLane: vi.fn(),
  createLaneRule: vi.fn(),
  deleteLaneRule: vi.fn(),
  updateLane: vi.fn(),
  getLanesBoard: vi.fn(),
}));

vi.mock('@/lib/api/lanes', () => ({ ...mocks }));
vi.mock('@/lib/live/use-live-cursor', () => ({ useLiveCursor: () => 'live' }));
vi.mock('@/components/infrastructure/wiring-studio/useWorkerLive', () => ({ useWorkerLive: () => [] }));

function worker(id: number, name: string): ServiceRecord {
  return {
    id,
    name,
    role: 'Worker',
    shard: 0,
    host: `cms-${name}`,
    http_port: 26000 + id,
    rpc_port: null,
    db_profile: 'default',
    contest_id: null,
    enabled: true,
    image: 'cms/worker',
    pull_policy: 'missing',
  };
}

function boardFixture(): LanesBoardData {
  return {
    lanes: [
      { id: 1, name: 'contest-3 default', default_for_contest_id: 3, spillover_lane_id: null, max_concurrency: 2, enabled: true },
      { id: 2, name: 'overflow', default_for_contest_id: null, spillover_lane_id: 1, max_concurrency: null, enabled: true },
    ],
    laneWorkers: [{ lane_id: 1, worker_service_id: 10 }],
    laneRules: [
      { id: 1, lane_id: 1, scope: 'default', submission_id: null, user_id: null, team_id: null, task_id: null, contest_id: null, priority: 1, enabled: true },
      { id: 2, lane_id: 1, scope: 'user_contest', submission_id: null, user_id: 5, team_id: null, task_id: null, contest_id: 3, priority: 1, enabled: true },
      { id: 3, lane_id: 1, scope: 'submission', submission_id: 7, user_id: null, team_id: null, task_id: null, contest_id: null, priority: 1, enabled: true },
    ],
    workerServices: [worker(10, 'worker-0'), worker(11, 'worker-1')],
    queue: [
      { submissionId: 101, username: 'ada', taskName: 'sum', contestId: 3, submittedAt: '2026-09-01T10:00:00.000Z', laneId: null },
      { submissionId: 102, username: 'bob', taskName: 'sum', contestId: 3, submittedAt: '2026-09-01T10:01:00.000Z', laneId: 1 },
    ],
  };
}

function renderBoard(board: LanesBoardData = boardFixture()): void {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <DictionaryProvider dict={en}>
        <LanesBoard initialBoard={board} permissionKeys={['container:control']} />
      </DictionaryProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  Object.values(mocks).forEach((mock) => mock.mockReset());
});

afterEach(() => {
  cleanup();
  authCoordinator.setPrincipal(null);
  window.sessionStorage.clear();
});

describe('the Lanes Board Layout A', () => {
  it('renders the source dock, lane columns, routing precedence and sorted rules', () => {
    renderBoard();
    expect(screen.getByText('Source dock')).toBeTruthy();
    expect(screen.getByText(/Precedence: submission > user@contest > team@contest > task > contest > default/)).toBeTruthy();
    const lane = screen.getByRole('region', { name: 'contest-3 default' });
    expect(within(lane).getByText('worker-0')).toBeTruthy();
    expect(within(lane).getByText('1/2')).toBeTruthy();
    expect(within(lane).getByText(/Spillover to overflow|No spillover/)).toBeTruthy();
    const scopes = [...lane.querySelectorAll('.lanes-rule .lanes-rule-scope')].map((node) => node.textContent);
    expect(scopes).toEqual(['submission', 'user@contest', 'default']);
    expect(screen.getByRole('button', { name: 'Drag worker worker-1' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Drag submission 101' })).toBeTruthy();
  });

  it('adds a draggable rule chip from the dock', () => {
    renderBoard();
    fireEvent.click(screen.getByRole('button', { name: '+ task' }));
    expect(document.querySelectorAll('.lanes-chip')).toHaveLength(1);
    expect(screen.getByLabelText('Task')).toBeTruthy();
  });

  it('shows the same board in the synced table view', () => {
    renderBoard();
    fireEvent.click(screen.getByRole('button', { name: 'Table' }));
    expect(screen.getByRole('button', { name: 'Lanes' })).toBeTruthy();
    expect(screen.getByText('worker-0')).toBeTruthy();
    expect(screen.queryByText('Incoming')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Rules' }));
    expect(screen.getByText('submission')).toBeTruthy();
    expect(screen.getByText('user@contest')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Queue' }));
    expect(screen.getByText('#101')).toBeTruthy();
    expect(screen.getByText('Incoming')).toBeTruthy();
  });

  it('removes a worker optimistically and restores it through the undo snackbar', async () => {
    mocks.assignLaneWorker.mockResolvedValue(undefined);
    renderBoard();
    const lane = screen.getByRole('region', { name: 'contest-3 default' });
    fireEvent.click(within(lane).getByRole('button', { name: 'Remove worker-0' }));
    await waitFor(() =>
      expect(mocks.assignLaneWorker).toHaveBeenCalledWith(1, 10, false),
    );
    await waitFor(() => expect(document.querySelector('.lanes-undo')).not.toBeNull());
    expect(screen.getByText('Worker worker-0 removed from contest-3 default.')).toBeTruthy();
    expect(screen.getAllByText('worker-0')).toHaveLength(1);

    const undoBar = document.querySelector('.lanes-undo') as HTMLElement;
    fireEvent.click(within(undoBar).getByRole('button', { name: 'Undo' }));
    await waitFor(() =>
      expect(mocks.assignLaneWorker).toHaveBeenCalledWith(1, 10, true),
    );
    await waitFor(() => expect(document.querySelector('.lanes-undo')).toBeNull());
    const restoredLane = screen.getByRole('region', { name: 'contest-3 default' });
    expect(within(restoredLane).getByText('worker-0')).toBeTruthy();
  });

  it('rolls back the optimistic worker removal when the API refuses', async () => {
    mocks.assignLaneWorker.mockRejectedValue(new Error('Forbidden'));
    renderBoard();
    const lane = screen.getByRole('region', { name: 'contest-3 default' });
    fireEvent.click(within(lane).getByRole('button', { name: 'Remove worker-0' }));
    await waitFor(() => expect(screen.getByText('Forbidden')).toBeTruthy());
    expect(document.querySelector('.lanes-undo')).toBeNull();
    const rolledBack = screen.getByRole('region', { name: 'contest-3 default' });
    expect(within(rolledBack).getByText('worker-0')).toBeTruthy();
  });

  it('unassigns a submission to the incoming queue and undoes it', async () => {
    mocks.assignSubmissionToLane.mockResolvedValue(undefined);
    renderBoard();
    const lane = screen.getByRole('region', { name: 'contest-3 default' });
    fireEvent.click(within(lane).getByRole('button', { name: 'Unassign 102' }));
    await waitFor(() =>
      expect(mocks.assignSubmissionToLane).toHaveBeenCalledWith(102, null),
    );
    await waitFor(() =>
      expect(screen.getByText('Submission 102 returned to the incoming queue.')).toBeTruthy(),
    );
    const undoBar = document.querySelector('.lanes-undo') as HTMLElement;
    fireEvent.click(within(undoBar).getByRole('button', { name: 'Undo' }));
    await waitFor(() =>
      expect(mocks.assignSubmissionToLane).toHaveBeenCalledWith(102, 1),
    );
  });

  it('keeps an interrupted move behind the resume bar and applies it only after confirm', async () => {
    authCoordinator.setPrincipal('admin-1');
    window.sessionStorage.clear();
    mocks.assignSubmissionToLane.mockRejectedValue(new Error('session expired'));
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const tree = (
      <QueryClientProvider client={client}>
        <PrincipalProvider value="admin-1">
          <DictionaryProvider dict={en}>
            <LanesBoard initialBoard={boardFixture()} permissionKeys={['container:control']} />
          </DictionaryProvider>
        </PrincipalProvider>
      </QueryClientProvider>
    );
    const first = render(tree);
    const lane = screen.getByRole('region', { name: 'contest-3 default' });
    fireEvent.click(within(lane).getByRole('button', { name: 'Unassign 102' }));
    await waitFor(() => expect(mocks.assignSubmissionToLane).toHaveBeenCalledWith(102, null));
    await waitFor(() =>
      expect(authCoordinator.readPendingAction('lanes-board-move', 'admin-1')).not.toBeNull(),
    );
    first.unmount();

    mocks.assignSubmissionToLane.mockClear();
    mocks.assignSubmissionToLane.mockResolvedValue(undefined);
    render(tree);
    expect(screen.getByRole('button', { name: 'Resume and confirm' })).toBeTruthy();
    expect(mocks.assignSubmissionToLane).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Resume and confirm' }));
    await waitFor(() => expect(mocks.assignSubmissionToLane).toHaveBeenCalledWith(102, null));
    await waitFor(() =>
      expect(authCoordinator.readPendingAction('lanes-board-move', 'admin-1')).toBeNull(),
    );
  });

  it('removes a rule from the table view and undoes it by recreating the rule', async () => {
    mocks.deleteLaneRule.mockResolvedValue(undefined);
    mocks.createLaneRule.mockResolvedValue({
      id: 99,
      lane_id: 1,
      scope: 'default',
      submission_id: null,
      user_id: null,
      team_id: null,
      task_id: null,
      contest_id: null,
      priority: 1,
      enabled: true,
    });
    renderBoard();
    fireEvent.click(screen.getByRole('button', { name: 'Table' }));
    fireEvent.click(screen.getByRole('button', { name: 'Rules' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove' })[0]);
    await waitFor(() => expect(mocks.deleteLaneRule).toHaveBeenCalledWith(1));
    await waitFor(() =>
      expect(screen.getByText('Rule removed from contest-3 default.')).toBeTruthy(),
    );
    const undoBar = document.querySelector('.lanes-undo') as HTMLElement;
    fireEvent.click(within(undoBar).getByRole('button', { name: 'Undo' }));
    await waitFor(() =>
      expect(mocks.createLaneRule).toHaveBeenCalledWith(
        1,
        expect.objectContaining({ scope: 'default' }),
      ),
    );
  });

  it('rejects a spillover change that would create a cycle', () => {
    renderBoard();
    fireEvent.click(screen.getByRole('button', { name: 'Table' }));
    const select = screen.getByLabelText('Spillover contest-3 default');
    fireEvent.change(select, { target: { value: '2' } });
    expect(screen.getByRole('alert').textContent).toBe('Action failed');
    expect(mocks.updateLane).not.toHaveBeenCalled();
  });

  it('configures pointer and keyboard sensors on the drag-and-drop provider', () => {
    const source = readFileSync(
      join(__dirname, '..', 'src/components/evaluation/lanes-board/LanesBoard.tsx'),
      'utf8',
    );
    expect(source).toContain('sensors={[PointerSensor, KeyboardSensor]}');
    expect(source).toContain("from '@dnd-kit/react'");
  });
});
