import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  loadTaskDatasets,
  loadTaskFiles,
  loadTaskOverview,
  loadTaskSettings,
  loadTaskSummary,
  loadTasksPage,
} from '@/lib/api/server/tasks';
import {
  batchAssignTasks,
  createTask,
  deleteTask,
  getTaskDatasets,
  getTaskSettings,
  getTasks,
  updateTask,
} from '@/lib/api/tasks';
import { getAvailableContests } from '@/lib/api/contests';

vi.mock('next/headers', () => ({
  cookies: async () => ({ getAll: () => [{ name: 'session', value: 'task-cookie' }] }),
  headers: async () => new Headers({ 'x-request-id': 'req-task', 'x-locale': 'en' }),
}));

const TASK_ROW = {
  id: 9,
  name: 'sum',
  title: 'Sum',
  contest_tasks: [{ contests: { id: 3, name: 'Thailand Cup' } }],
  statements: [{ id: 1 }],
  datasets_datasets_task_idTotasks: [{ id: 5 }],
  _count: { submissions: 2 },
  diagnostics: [{ type: 'error', message: 'No active dataset selected.' }],
};

const SUMMARY = {
  id: 9,
  name: 'sum',
  title: 'Sum',
  contest: { id: 3, name: 'Thailand Cup' },
  permissionKeys: ['task:read'],
};

const OVERVIEW = {
  task: {
    id: 9,
    name: 'sum',
    title: 'Sum',
    score_precision: 0,
    score_mode: 'max',
    feedback_level: 'restricted',
    submissions: 2,
  },
  statements: [
    { id: 1, language: 'en', digest: 'd', filename: 'statement.pdf', size: 10, uploadedAt: null },
  ],
  permissionKeys: ['task:read', 'statement:read'],
};

const DATASETS = {
  taskId: 9,
  activeDatasetId: null,
  datasets: [
    {
      id: 5,
      description: 'Main set',
      time_limit: 1000,
      memory_limit: '512',
      task_type: 'batch',
      score_type: 'score',
      autojudge: false,
      task_type_parameters: null,
      score_type_parameters: null,
      testcases: [{ id: 2, codename: '01', public: true }],
    },
  ],
  permissionKeys: ['task:read', 'dataset:read'],
};

const FILES = {
  taskId: 9,
  attachments: [{ id: 3, filename: 'a.txt' }],
  permissionKeys: ['task:read', 'attachment:read'],
};

const SETTINGS = {
  task: {
    id: 9,
    name: 'sum',
    title: 'Sum',
    score_mode: 'max',
    feedback_level: 'restricted',
    score_precision: null,
    allowed_languages: [],
    submission_format: [],
    token_mode: 'disabled',
    token_max_number: null,
    token_min_interval: null,
    token_gen_initial: null,
    token_gen_number: null,
    token_gen_interval: null,
    token_gen_max: null,
    max_submission_number: null,
    max_user_test_number: null,
    min_submission_interval: null,
    min_user_test_interval: null,
    evaluation_throttle_delay_s: null,
  },
  permissionKeys: ['task:read'],
};

let fetchStub: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchStub = vi.fn();
  vi.stubGlobal('fetch', fetchStub);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('the task API contracts and loaders', () => {
  it('loads the task list with the query and forwarded cookie', async () => {
    fetchStub.mockResolvedValue(reply({ success: true, tasks: [TASK_ROW], totalPages: 1, total: 1 }));

    const page = await loadTasksPage({ page: 1, search: 'sum', sort: { key: 'name', direction: 'desc' } });

    expect(page).toEqual({ tasks: [TASK_ROW], totalPages: 1 });
    const [url, init] = fetchStub.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://cms-admin-api:8889/api/tasks?page=1&search=sum&sort=name&dir=desc');
    expect((init.headers as Record<string, string>).Cookie).toBe('session=task-cookie');
    expect((init.headers as Record<string, string>)['X-Request-Id']).toBe('req-task');
  });

  const resources: Array<{
    resource: string;
    payload: Record<string, unknown>;
    load: () => Promise<Record<string, unknown> | null>;
  }> = [
    { resource: 'summary', payload: SUMMARY, load: () => loadTaskSummary(9) as Promise<Record<string, unknown> | null> },
    { resource: 'overview', payload: OVERVIEW, load: () => loadTaskOverview(9) as Promise<Record<string, unknown> | null> },
    { resource: 'datasets', payload: DATASETS, load: () => loadTaskDatasets(9) as Promise<Record<string, unknown> | null> },
    { resource: 'files', payload: FILES, load: () => loadTaskFiles(9) as Promise<Record<string, unknown> | null> },
    { resource: 'settings', payload: SETTINGS, load: () => loadTaskSettings(9) as Promise<Record<string, unknown> | null> },
  ];

  it.each(resources)('loads the $resource endpoint and strips the envelope', async ({ resource, payload, load }) => {
    fetchStub.mockResolvedValue(reply({ success: true, ...payload }));

    expect(await load()).toEqual(payload);
    expect(fetchStub.mock.calls[0][0]).toBe(`http://cms-admin-api:8889/api/tasks/9/${resource}`);
  });

  it.each(resources)('returns null when the $resource read answers 404', async ({ load }) => {
    fetchStub.mockResolvedValue(reply({ success: false, error: 'Not found' }, 404));
    expect(await load()).toBeNull();
  });

  it('throws loudly when a task payload breaks the contract', async () => {
    fetchStub.mockResolvedValue(reply({ success: true, ...SUMMARY, title: 7 }));
    await expect(loadTaskSummary(9)).rejects.toThrow(/did not match its contract/);
  });

  it('reads the task settings on the client, with 404 as null and other refusals as errors', async () => {
    fetchStub.mockResolvedValue(reply({ success: true, ...SETTINGS }));
    expect(await getTaskSettings(9)).toEqual(SETTINGS);
    expect(fetchStub.mock.calls[0][0]).toBe('/api/tasks/9/settings');

    fetchStub.mockResolvedValue(reply({ success: false, error: 'Not found' }, 404));
    expect(await getTaskSettings(9)).toBeNull();

    fetchStub.mockResolvedValue(reply({ success: false, error: 'API down' }, 503));
    await expect(getTaskSettings(9)).rejects.toThrow('API down');
  });

  it('reads the task list and datasets on the client with the same query and 404 rules', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, tasks: [TASK_ROW], totalPages: 2, total: 21 }))
      .mockResolvedValueOnce(reply({ success: true, ...DATASETS }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Not found' }, 404));
    expect(await getTasks({ page: 2, search: 'sum', sort: { key: 'name', direction: 'desc' } })).toEqual({
      tasks: [TASK_ROW],
      totalPages: 2,
      total: 21,
    });
    expect(fetchStub.mock.calls[0][0]).toBe('/api/tasks?page=2&search=sum&sort=name&dir=desc');

    expect(await getTaskDatasets(9)).toEqual(DATASETS);
    expect(fetchStub.mock.calls[1][0]).toBe('/api/tasks/9/datasets');

    expect(await getTaskDatasets(9)).toBeNull();
  });

  it('creates, updates, deletes and batch-assigns tasks through their endpoints', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, message: 'Task created successfully', id: 42 }))
      .mockResolvedValueOnce(reply({ success: true, message: 'Task updated successfully' }))
      .mockResolvedValueOnce(reply({ success: true, message: 'Task deleted successfully' }))
      .mockResolvedValueOnce(reply({ success: true, assignedCount: 2, failed: [], contestIds: [3] }));
    expect(await createTask({ name: 'sum', title: 'Sum' })).toEqual({ success: true, id: 42 });
    expect(fetchStub.mock.calls[0][0]).toBe('/api/tasks');
    expect((fetchStub.mock.calls[0][1] as RequestInit).method).toBe('POST');

    expect(await updateTask(9, { name: 'sum', title: 'Sum 2' })).toEqual({ success: true });
    expect(fetchStub.mock.calls[1][0]).toBe('/api/tasks/9');
    expect((fetchStub.mock.calls[1][1] as RequestInit).method).toBe('PUT');

    expect(await deleteTask(9)).toEqual({ success: true });
    expect(fetchStub.mock.calls[2][0]).toBe('/api/tasks/9');
    expect((fetchStub.mock.calls[2][1] as RequestInit).method).toBe('DELETE');

    expect(await batchAssignTasks([1, 2], [3])).toEqual({ success: true, assignedCount: 2 });
    expect(fetchStub.mock.calls[3][0]).toBe('/api/tasks/batch');
    expect((fetchStub.mock.calls[3][1] as RequestInit).method).toBe('POST');
    expect(JSON.parse(String((fetchStub.mock.calls[3][1] as RequestInit).body))).toEqual({
      action: 'assign',
      taskIds: [1, 2],
      contestIds: [3],
    });
  });

  it('loads the available contests for the bulk assign dialog', async () => {
    fetchStub.mockResolvedValue(
      reply({ success: true, contests: [{ id: 3, name: 'Thailand Cup', is_active: true }] }),
    );
    expect(await getAvailableContests()).toEqual({
      success: true,
      contests: [{ id: 3, name: 'Thailand Cup', is_active: true }],
    });
    expect(fetchStub.mock.calls[0][0]).toBe('/api/contests/available');
  });
});
