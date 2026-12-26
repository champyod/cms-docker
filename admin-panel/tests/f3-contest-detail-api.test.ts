import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  loadContestCountdown,
  loadContestEditData,
  loadContestOverview,
  loadContestParticipants,
  loadContestRoster,
  loadContestSettings,
  loadContestSummary,
  loadContestTasks,
} from '@/lib/api/server/contests';

vi.mock('next/headers', () => ({
  cookies: async () => ({ getAll: () => [{ name: 'session', value: 'contest-cookie' }] }),
  headers: async () => new Headers({ 'x-request-id': 'req-detail', 'x-locale': 'en' }),
}));

const SUMMARY = {
  id: 7,
  name: 'Autumn Open',
  description: 'Autumn contest',
  is_active: true,
  start: '2026-09-01T10:00:00.000Z',
  stop: '2026-09-02T10:00:00.000Z',
  analysis_start: null,
  analysis_stop: null,
  timezone: 'Asia/Bangkok',
  permissionKeys: ['contest:read'],
};

const SETTINGS_FIELDS = {
  name: 'Autumn Open',
  description: 'Autumn contest',
  timezone: 'Asia/Bangkok',
  allow_questions: true,
  allow_user_tests: false,
  submissions_download_allowed: true,
  allow_password_authentication: true,
  allow_registration: true,
  analysis_enabled: false,
  token_mode: 'normal',
  score_precision: 2,
  start: '2026-09-01T10:00:00.000Z',
  stop: '2026-09-02T10:00:00.000Z',
  analysis_start: null,
  analysis_stop: null,
};

const EDIT_FIELDS = {
  id: 7,
  name: 'Autumn Open',
  description: 'Autumn contest',
  start: '2026-09-01T10:00:00.000Z',
  stop: '2026-09-02T10:00:00.000Z',
  timezone: 'Asia/Bangkok',
  allowed_localizations: ['en'],
  languages: ['cpp'],
  submissions_download_allowed: true,
  allow_questions: true,
  allow_user_tests: false,
  allow_unofficial_submission_before_analysis_mode: false,
  block_hidden_participations: false,
  allow_password_authentication: true,
  allow_registration: true,
  ip_restriction: false,
  ip_autologin: false,
  token_mode: 'normal',
  token_max_number: null,
  token_min_interval: null,
  token_gen_initial: 0,
  token_gen_number: 0,
  token_gen_interval: null,
  token_gen_max: null,
  max_submission_number: null,
  max_user_test_number: null,
  min_submission_interval: null,
  min_user_test_interval: null,
  queue_fairness_penalty_seconds: null,
  evaluation_throttle_delay_s: 0,
  evaluation_throttle_window_s: 0,
  evaluation_throttle_max: 0,
  evaluation_final_open: false,
  evaluation_final_open_at: null,
  score_precision: 2,
  analysis_enabled: false,
  analysis_start: null,
  analysis_stop: null,
};

const COUNTDOWN = {
  id: 7,
  name: 'Autumn Open',
  start: '2026-09-01T10:00:00.000Z',
  stop: '2026-09-02T10:00:00.000Z',
  analysis_start: null,
  analysis_stop: null,
  timezone: 'Asia/Bangkok',
};

interface ResourceCase {
  readonly resource: string;
  readonly payload: Record<string, unknown>;
  readonly load: () => Promise<Record<string, unknown> | null>;
}

const cases: ResourceCase[] = [
  { resource: 'summary', payload: SUMMARY, load: () => loadContestSummary(7) as Promise<Record<string, unknown> | null> },
  {
    resource: 'overview',
    payload: { contest: SUMMARY, permissionKeys: ['contest:read'] },
    load: () => loadContestOverview(7) as Promise<Record<string, unknown> | null>,
  },
  {
    resource: 'tasks',
    payload: {
      contestId: 7,
      tasks: [{ id: 11, name: 'sum', title: 'Sum', num: 1 }],
      availableTasks: [],
      permissionKeys: ['contest:read', 'task:read'],
    },
    load: () => loadContestTasks(7) as Promise<Record<string, unknown> | null>,
  },
  {
    resource: 'participants',
    payload: {
      contestId: 7,
      participations: [
        {
          id: 3,
          user_id: 9,
          hidden: false,
          unrestricted: false,
          user: { username: 'ada', first_name: 'Ada', last_name: 'Lovelace' },
          team: null,
        },
      ],
      availableUsers: [],
      teams: [],
      permissionKeys: ['contest:read'],
    },
    load: () => loadContestParticipants(7) as Promise<Record<string, unknown> | null>,
  },
  {
    resource: 'roster',
    payload: {
      contestId: 7,
      roster: [
        { teamId: 2, code: 'alpha', name: 'Alpha', registerable: true, teamDefault: true, state: 'inherited' },
      ],
      permissionKeys: ['contest:read', 'team:read'],
    },
    load: () => loadContestRoster(7) as Promise<Record<string, unknown> | null>,
  },
  {
    resource: 'settings',
    payload: { contestId: 7, fields: SETTINGS_FIELDS, permissionKeys: ['contest:read'] },
    load: () => loadContestSettings(7) as Promise<Record<string, unknown> | null>,
  },
  {
    resource: 'countdown',
    payload: COUNTDOWN,
    load: () => loadContestCountdown(7) as Promise<Record<string, unknown> | null>,
  },
  {
    resource: 'edit',
    payload: { contest: EDIT_FIELDS, permissionKeys: ['contest:read', 'contest:update'] },
    load: () => loadContestEditData(7) as Promise<Record<string, unknown> | null>,
  },
];

let fetchStub: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchStub = vi.fn();
  vi.stubGlobal('fetch', fetchStub);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the contest detail SSR loaders', () => {
  it.each(cases)('loads the $resource endpoint and strips the envelope', async ({ resource, payload, load }) => {
    fetchStub.mockImplementation(async () =>
      new Response(JSON.stringify({ success: true, ...payload }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    expect(await load()).toEqual(payload);
    const [url, init] = fetchStub.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`http://cms-admin-api:8889/api/contests/7/${resource}`);
    expect((init.headers as Record<string, string>).Cookie).toBe('session=contest-cookie');
    expect((init.headers as Record<string, string>)['X-Request-Id']).toBe('req-detail');
  });

  it.each(cases)('returns null when the $resource read answers 404', async ({ load }) => {
    fetchStub.mockResolvedValue(
      new Response(JSON.stringify({ success: false, error: 'Not found' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    expect(await load()).toBeNull();
  });

  it('renames the API contract mismatch into a loud error', async () => {
    fetchStub.mockResolvedValue(
      new Response(JSON.stringify({ success: true, ...SUMMARY, name: 7 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    await expect(loadContestSummary(7)).rejects.toThrow(/did not match its contract/);
  });
});
