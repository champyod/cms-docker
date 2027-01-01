// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MotionGlobalConfig } from 'motion/react';

import en from '@/dictionaries/en.json';
import { DictionaryProvider } from '@/components/providers/DictionaryProvider';
import { PrincipalProvider } from '@/lib/auth/principalContext';
import { authCoordinator } from '@/lib/auth/authCoordinator';
import type { BackboneGraph, ServiceRecord } from '@/lib/api/contracts';
import { WiringStudio } from '@/components/infrastructure/wiring-studio/WiringStudio';

MotionGlobalConfig.skipAnimations = true;

function service(id: number, name: string, role: ServiceRecord['role'], overrides: Partial<ServiceRecord> = {}): ServiceRecord {
  return {
    id,
    name,
    role,
    shard: 0,
    host: `cms-${name}`,
    http_port: 25000 + id,
    rpc_port: null,
    db_profile: 'default',
    contest_id: null,
    enabled: true,
    image: 'cms/test',
    pull_policy: 'missing',
    ...overrides,
  };
}

const GRAPH: BackboneGraph = {
  services: [
    service(1, 'web-1', 'ContestWebServer'),
    service(2, 'worker-0', 'Worker', { http_port: 26000 }),
    service(3, 'proxy-1', 'ProxyService', { contest_id: 3 }),
  ],
  wirings: [{ id: 1, from_service_id: 1, to_service_id: 3, relation: 'relay', enabled: true }],
  exposures: [{ id: 1, service_id: 1, hostname: 'contest.example.com', path: '/', tls: true, tailnet: null }],
  lanes: [{ id: 1, name: 'contest-3 default', default_for_contest_id: 3, spillover_lane_id: null, max_concurrency: 2, enabled: true }],
  laneWorkers: [{ lane_id: 1, worker_service_id: 2 }],
  laneRules: [{ id: 1, lane_id: 1, scope: 'default', submission_id: null, user_id: null, team_id: null, task_id: null, contest_id: null, priority: 1, enabled: true }],
  positions: {},
};

const CONTESTS = [{ id: 3, name: 'Autumn Open' }];

const mocks = vi.hoisted(() => ({
  dryRun: vi.fn(),
  apply: vi.fn(),
  refresh: vi.fn(),
  save: vi.fn(),
  clear: vi.fn(),
  snapshot: null as null | { data: { baseFingerprint: string; draft: BackboneGraph } },
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: mocks.refresh, push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/en/infrastructure/services',
}));
vi.mock('@/lib/api/backbone', () => ({
  dryRunBackbone: mocks.dryRun,
  applyBackbone: mocks.apply,
}));
vi.mock('@/lib/auth/useDraftSnapshot', () => ({
  useDraftSnapshot: () => ({ draft: mocks.snapshot, save: mocks.save, clear: mocks.clear }),
}));
vi.mock('@/hooks/useLiveStream', () => ({
  useLiveStream: () => ({ status: 'live', readAt: null, refresh: vi.fn() }),
}));
vi.mock('@/lib/api/workers', () => ({
  getWorkersLiveStatus: async () => ({ forbidden: true, canManage: false, workers: [], error: null }),
}));
vi.mock('@/components/infrastructure/wiring-studio/WiringCanvas', () => ({
  WiringCanvas: ({
    graph,
    onSelectNode,
    onSelectEdge,
  }: {
    graph: BackboneGraph;
    onSelectNode: (id: string) => void;
    onSelectEdge: (id: string) => void;
  }) => (
    <div data-testid="canvas">
      {graph.services.map((row) => (
        <button
          key={row.id}
          onClick={() => onSelectNode(row.role === 'Worker' ? `worker:${row.id}` : `service:${row.id}`)}
        >
          {`node:${row.name}`}
        </button>
      ))}
      {graph.wirings.map((row) => (
        <button key={row.id} onClick={() => onSelectEdge(`wiring:${row.id}`)}>{`edge:${row.relation}`}</button>
      ))}
    </div>
  ),
}));

function renderStudio(): void {
  render(
    <DictionaryProvider dict={en}>
      <WiringStudio
        initialGraph={GRAPH}
        contests={CONTESTS}
        permissionKeys={['container:control']}
        route="/infrastructure/services"
      />
    </DictionaryProvider>,
  );
}

async function setInput(label: string, value: string): Promise<void> {
  const input = screen.getByLabelText(label);
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
}

beforeEach(() => {
  mocks.dryRun.mockReset();
  mocks.apply.mockReset();
  mocks.refresh.mockReset();
  mocks.save.mockReset();
  mocks.clear.mockReset();
  mocks.snapshot = null;
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: () => ({
      matches: false,
      media: '',
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  });
});

afterEach(() => {
  cleanup();
  authCoordinator.setPrincipal(null);
  window.sessionStorage.clear();
});

describe('the Wiring Studio shell', () => {
  it('renders the canvas view and switches to the synced table view', () => {
    renderStudio();
    expect(screen.getByTestId('canvas')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Table' }));
    expect(screen.queryByTestId('canvas')).toBeNull();
    expect(screen.getAllByText('web-1').length).toBeGreaterThan(0);
  });

  it('edits a node in the inspector, syncs the table view, and undoes and redoes the edit', async () => {
    renderStudio();
    fireEvent.click(screen.getByRole('button', { name: 'Table' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Inspector' })[0]);
    expect(screen.getByRole('complementary', { name: 'Inspector' })).toBeTruthy();
    await setInput('Name', 'web-renamed');
    expect(screen.getAllByText('web-renamed').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getAllByText('web-1').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Redo' }));
    expect(screen.getAllByText('web-renamed').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(screen.getAllByText('web-1').length).toBeGreaterThan(0);
    expect(mocks.clear).toHaveBeenCalled();
  });

  it('adds an entity from the toolbar and supports keyboard undo and redo', () => {
    renderStudio();
    expect(screen.queryByText('node:service-1')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Add service' }));
    expect(screen.getByText('node:service-1')).toBeTruthy();

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true }));
    });
    expect(screen.queryByText('node:service-1')).toBeNull();

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, shiftKey: true }));
    });
    expect(screen.getByText('node:service-1')).toBeTruthy();
  });

  it('enables apply only after a passing dry-run and refreshes on apply', async () => {
    mocks.dryRun.mockResolvedValue({
      success: true,
      result: {
        ok: true,
        errors: [],
        warnings: [],
        collisions: [],
        changes: [{ area: 'service', kind: 'update', key: 'service:1', summary: 'renamed web-1' }],
        nginx: [],
      },
    });
    const applied = { ...GRAPH, services: GRAPH.services.map((row) => (row.id === 1 ? { ...row, name: 'web-renamed' } : row)) };
    renderStudio();
    fireEvent.click(screen.getByRole('button', { name: 'Table' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Inspector' })[0]);
    await setInput('Name', 'web-renamed');

    const applyButton = screen.getByRole('button', { name: 'Apply' }) as HTMLButtonElement;
    expect(applyButton.disabled).toBe(true);

    mocks.apply.mockResolvedValue({ success: true, graph: applied });
    fireEvent.click(screen.getByRole('button', { name: 'Dry-run' }));
    await waitFor(() => expect(screen.getByText('Ready to apply')).toBeTruthy());
    expect(screen.getByText(/renamed web-1/)).toBeTruthy();

    await waitFor(() => expect((screen.getByRole('button', { name: 'Apply' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    await waitFor(() => expect(mocks.apply).toHaveBeenCalledTimes(1));
    expect(mocks.apply.mock.calls[0][0].services[0].name).toBe('web-renamed');
    await waitFor(() => expect(screen.getByText('Topology applied.')).toBeTruthy());
    expect(mocks.refresh).toHaveBeenCalled();
  });

  it('keeps an interrupted apply behind the resume bar and replays it only after confirm', async () => {
    authCoordinator.setPrincipal('admin-1');
    window.sessionStorage.clear();
    mocks.dryRun.mockResolvedValue({
      success: true,
      result: {
        ok: true,
        errors: [],
        warnings: [],
        collisions: [],
        changes: [{ area: 'service', kind: 'update', key: 'service:1', summary: 'renamed web-1' }],
        nginx: [],
      },
    });
    mocks.apply.mockResolvedValue({ success: false, error: 'Request refused', code: 'session_expired' });
    const tree = (
      <PrincipalProvider value="admin-1">
        <DictionaryProvider dict={en}>
          <WiringStudio
            initialGraph={GRAPH}
            contests={CONTESTS}
            permissionKeys={['container:control']}
            route="/infrastructure/services"
          />
        </DictionaryProvider>
      </PrincipalProvider>
    );
    const first = render(tree);
    fireEvent.click(screen.getByRole('button', { name: 'Table' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Inspector' })[0]);
    await setInput('Name', 'web-renamed');
    fireEvent.click(screen.getByRole('button', { name: 'Dry-run' }));
    await waitFor(() => expect((screen.getByRole('button', { name: 'Apply' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    await waitFor(() => expect(mocks.apply).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(authCoordinator.readPendingAction('wiring-studio-apply', 'admin-1')).not.toBeNull());
    first.unmount();

    mocks.apply.mockClear();
    mocks.apply.mockResolvedValue({ success: true, graph: GRAPH });
    render(tree);
    expect(screen.getByRole('button', { name: 'Resume and confirm' })).toBeTruthy();
    expect(mocks.apply).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Resume and confirm' }));
    await waitFor(() => expect(mocks.apply).toHaveBeenCalledTimes(1));
    expect((mocks.apply.mock.calls[0] as [BackboneGraph])[0].services[0].name).toBe('web-renamed');
    await waitFor(() => expect(authCoordinator.readPendingAction('wiring-studio-apply', 'admin-1')).toBeNull());
  });

  it('keeps apply disabled when the dry-run reports errors', async () => {
    mocks.dryRun.mockResolvedValue({
      success: true,
      result: {
        ok: false,
        errors: ['service wiring cycle: web-1 -> proxy-1 -> web-1'],
        warnings: [],
        collisions: [],
        changes: [],
        nginx: [],
      },
    });
    renderStudio();
    fireEvent.click(screen.getByRole('button', { name: 'Add service' }));
    fireEvent.click(screen.getByRole('button', { name: 'Dry-run' }));
    await waitFor(() => expect(screen.getByText('Blocked by errors')).toBeTruthy());
    expect(screen.getByText(/service wiring cycle/)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Apply' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('restores an unsaved topology draft and discards it', () => {
    const draft = { ...GRAPH, services: [...GRAPH.services, service(-1, 'service-1', 'ContestWebServer')] };
    mocks.snapshot = { data: { baseFingerprint: JSON.stringify(GRAPH), draft } };
    renderStudio();
    expect(screen.getByText('Restored the unsaved topology draft.')).toBeTruthy();
    expect(screen.getByText('node:service-1')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Discard draft' }));
    expect(screen.queryByText('node:service-1')).toBeNull();
    expect(screen.queryByText('Restored the unsaved topology draft.')).toBeNull();
  });

  it('keeps a stored draft out of the first server render so hydration matches', () => {
    const draft = { ...GRAPH, services: [...GRAPH.services, service(-1, 'service-1', 'ContestWebServer')] };
    mocks.snapshot = { data: { baseFingerprint: JSON.stringify(GRAPH), draft } };
    const html = renderToStaticMarkup(
      <DictionaryProvider dict={en}>
        <WiringStudio
          initialGraph={GRAPH}
          contests={CONTESTS}
          permissionKeys={['container:control']}
          route="/infrastructure/services"
        />
      </DictionaryProvider>,
    );
    expect(html).not.toContain('node:service-1');
    expect(html).not.toContain('Restored the unsaved topology draft.');
    expect(html).toContain('node:web-1');
  });

  it('edits a wiring edge and adds a lane rule through the inspector', async () => {
    renderStudio();
    fireEvent.click(screen.getByRole('button', { name: 'edge:relay' }));
    expect(screen.getByRole('complementary', { name: 'Inspector' })).toBeTruthy();
    await setInput('Relation', 'rpc');
    expect(screen.getByText('edge:rpc')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'node:web-1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Table' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Inspector' }).at(-1) as HTMLElement);
    // Selecting the lane row from the Lanes tab exercises the lane inspector with rules and workers.
    fireEvent.click(screen.getByRole('button', { name: 'Lanes' }));
    const laneInspectorButtons = screen.getAllByRole('button', { name: 'Inspector' });
    fireEvent.click(laneInspectorButtons[0]);
    expect(screen.getAllByText('Workers').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Add rule' }));
    expect(screen.getAllByText(/^#-?\d+$/).length).toBeGreaterThanOrEqual(2);
  });
});
