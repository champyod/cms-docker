import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { loadSubmissionHistory } from '@/lib/api/server/audit';
import { loadSubmissionsPage } from '@/lib/api/server/submissions';

vi.mock('next/headers', () => ({
  cookies: async () => ({ getAll: () => [{ name: 'session', value: 'submission-list-cookie' }] }),
  headers: async () => new Headers({ 'x-request-id': 'req-submission-list', 'x-locale': 'en' }),
}));

const ROW = {
  id: 19,
  participation_id: 3,
  task_id: 5,
  timestamp: '2026-02-03T04:05:06.000Z',
  language: 'cpp',
  comment: '',
  official: false,
  tasks: { id: 5, name: 'sum', title: 'Sum' },
  participations: {
    users: { username: 'ada' },
    contests: { name: 'Thailand Cup' },
  },
  submission_results: [{ score: 100, compilation_outcome: 'ok', evaluation_outcome: 'ok' }],
  files: [{ filename: 'sum.cpp', digest: 'abc' }],
};

const HISTORY_ENTRY = {
  id: '11',
  actor_id: 1,
  actor_name: 'root',
  timestamp: '2026-02-03T04:06:00.000Z',
  verb: 'submission:recalculate',
  result: 'success',
  reason: null,
  before_values: { official: false },
  after_values: { official: true },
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

describe('the submissions list and record history loaders', () => {
  it('loads the submissions list with the filters, sort and forwarded cookie', async () => {
    fetchStub.mockResolvedValue(reply({ success: true, submissions: [ROW], totalPages: 2, total: 21 }));

    expect(
      await loadSubmissionsPage({
        page: 2,
        search: 'sum',
        contestId: 3,
        taskId: 5,
        userId: 17,
        sort: { key: 'timestamp', direction: 'desc' },
      }),
    ).toEqual({ submissions: [ROW], totalPages: 2, total: 21 });

    const [url, init] = fetchStub.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(
      'http://cms-admin-api:8889/api/submissions?page=2&search=sum&contestId=3&taskId=5&userId=17&sort=timestamp&dir=desc',
    );
    expect((init.headers as Record<string, string>).Cookie).toBe('session=submission-list-cookie');
    expect((init.headers as Record<string, string>)['X-Request-Id']).toBe('req-submission-list');
  });

  it('throws when the list read is refused', async () => {
    fetchStub.mockResolvedValue(reply({ success: false, error: 'Missing submission:list permission' }, 403));
    await expect(loadSubmissionsPage()).rejects.toThrow('Missing submission:list permission');
  });

  it('throws loudly when a submission list row breaks the contract', async () => {
    fetchStub.mockResolvedValue(reply({ success: true, submissions: [{ ...ROW, timestamp: 5 }], totalPages: 1, total: 1 }));
    await expect(loadSubmissionsPage()).rejects.toThrow(/did not match its contract/);
  });

  it('loads the record history and maps a refused read to the inline error result', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, data: [HISTORY_ENTRY] }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Missing audit:read permission' }, 403));

    expect(await loadSubmissionHistory(19)).toEqual({ success: true, data: [HISTORY_ENTRY] });
    expect(fetchStub.mock.calls[0][0]).toBe('http://cms-admin-api:8889/api/audit/submissions/19');

    expect(await loadSubmissionHistory(19)).toEqual({
      success: false,
      error: 'Missing audit:read permission',
    });
  });
});
