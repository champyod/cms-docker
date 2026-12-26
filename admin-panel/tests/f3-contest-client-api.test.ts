import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  addParticipant,
  addTaskToContest,
  addTeamToContest,
  addTeamToRoster,
  activateContest,
  attachContestTasks,
  detachContestTasks,
  getContestCountdown,
  getContestEditData,
  getBoundContestId,
  getContests,
  getShardContestBindings,
  listContestRoster,
  removeParticipant,
  removeTaskFromContest,
  removeTeamFromRoster,
  setContestTeamRegisterable,
  updateContestSettings,
} from '@/lib/api/contests';
import { setTestUser } from '@/lib/api/participations';

interface Call {
  method: string;
  url: string;
  body: unknown;
}

let calls: Call[];
let responder: (method: string, url: string, body: unknown) => { status: number; body: unknown };

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

beforeEach(() => {
  calls = [];
  responder = () => ({ status: 200, body: { success: true } });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method ?? 'GET').toUpperCase();
      const body = typeof init?.body === 'string' && init.body !== '' ? JSON.parse(init.body) : undefined;
      calls.push({ method, url, body });
      const reply = responder(method, url, body);
      return json(reply.status, reply.body);
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the contest and participation client endpoints', () => {
  it('sends the settings update with date instants serialized and maps a refusal', async () => {
    expect(
      await updateContestSettings(7, {
        name: 'Autumn Open',
        timezone: 'Asia/Bangkok',
        start: new Date('2026-09-01T10:00:00.000Z'),
        stop: '2026-09-02T10:00:00.000Z',
      }),
    ).toEqual({ success: true });

    expect(calls[0]).toMatchObject({
      method: 'PUT',
      url: '/api/contests/7/settings',
      body: {
        name: 'Autumn Open',
        timezone: 'Asia/Bangkok',
        start: '2026-09-01T10:00:00.000Z',
        stop: '2026-09-02T10:00:00.000Z',
      },
    });

    responder = () => ({ status: 400, body: { success: false, error: 'Start must precede stop' } });
    expect(await updateContestSettings(7, { name: 'Bad' })).toEqual({
      success: false,
      error: 'Start must precede stop',
    });
  });

  it('reads the countdown and edit data, turning 404 into null and other failures into an error', async () => {
    const countdown = {
      success: true,
      id: 7,
      name: 'Autumn Open',
      start: '2026-09-01T10:00:00.000Z',
      stop: '2026-09-02T10:00:00.000Z',
      analysis_start: null,
      analysis_stop: null,
      timezone: 'Asia/Bangkok',
    };
    responder = () => ({ status: 200, body: countdown });
    expect(await getContestCountdown(7)).toEqual({
      id: 7,
      name: 'Autumn Open',
      start: '2026-09-01T10:00:00.000Z',
      stop: '2026-09-02T10:00:00.000Z',
      analysis_start: null,
      analysis_stop: null,
      timezone: 'Asia/Bangkok',
    });

    responder = () => ({ status: 404, body: { success: false, error: 'Not found' } });
    expect(await getContestCountdown(7)).toBeNull();
    expect(await getContestEditData(7)).toBeNull();

    responder = () => ({ status: 503, body: { success: false, error: 'API down' } });
    await expect(getContestCountdown(7)).rejects.toThrow('API down');
    await expect(getContestEditData(7)).rejects.toThrow('API down');
  });

  it('returns the edit data without the envelope on success', async () => {
    const contest = {
      id: 7,
      name: 'Autumn Open',
      description: 'Autumn contest',
      start: '2026-09-01T10:00:00.000Z',
      stop: '2026-09-02T10:00:00.000Z',
      timezone: 'Asia/Bangkok',
      allowed_localizations: [],
      languages: [],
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
    responder = () => ({ status: 200, body: { success: true, contest, permissionKeys: ['contest:update'] } });

    expect(await getContestEditData(7)).toEqual({ contest, permissionKeys: ['contest:update'] });
  });

  it('returns the roster rows and throws on a refused roster read', async () => {
    const roster = [{ teamId: 2, code: 'alpha', name: 'Alpha', registerable: true, teamDefault: true, state: 'inherited' }];
    responder = () => ({ status: 200, body: { success: true, contestId: 7, roster, permissionKeys: [] } });
    expect(await listContestRoster(7)).toEqual(roster);

    responder = () => ({ status: 403, body: { success: false, error: 'Forbidden' } });
    await expect(listContestRoster(7)).rejects.toThrow('Forbidden');
  });

  it('posts and deletes participants, tasks and test-user flags on the right paths', async () => {
    expect(await addParticipant(7, 9)).toEqual({ success: true });
    expect(calls.at(-1)).toEqual({ method: 'POST', url: '/api/contests/7/participants', body: { userId: 9 } });

    expect(await removeParticipant(3)).toEqual({ success: true });
    expect(calls.at(-1)).toMatchObject({ method: 'DELETE', url: '/api/participations/3' });

    expect(await setTestUser(3)).toEqual({ success: true });
    expect(calls.at(-1)).toMatchObject({ method: 'POST', url: '/api/participations/3/test-user' });

    expect(await addTaskToContest(7, 11)).toEqual({ success: true });
    expect(calls.at(-1)).toMatchObject({ method: 'POST', url: '/api/contests/7/tasks', body: { taskId: 11 } });

    expect(await removeTaskFromContest(7, 11)).toEqual({ success: true });
    expect(calls.at(-1)).toMatchObject({ method: 'DELETE', url: '/api/contests/7/tasks/11' });
  });

  it('drives the task batch attach and detach with the changed count', async () => {
    responder = () => ({ status: 200, body: { success: true, changed: 2 } });
    expect(await attachContestTasks(7, [1, 2])).toEqual({ success: true, changed: 2 });
    expect(calls.at(-1)).toMatchObject({
      method: 'POST',
      url: '/api/contests/7/tasks/batch',
      body: { action: 'attach', taskIds: [1, 2] },
    });

    responder = () => ({ status: 400, body: { success: false, error: 'Task 2 is already on the contest' } });
    expect(await detachContestTasks(7, [2])).toEqual({
      success: false,
      error: 'Task 2 is already on the contest',
    });
  });

  it('writes the roster and the team participant rows with the expected bodies', async () => {
    expect(await setContestTeamRegisterable(7, 3, true)).toEqual({ success: true });
    expect(calls.at(-1)).toMatchObject({ method: 'PUT', url: '/api/contests/7/teams/3', body: { registerable: true } });

    expect(await addTeamToRoster(7, 3)).toEqual({ success: true });
    expect(calls.at(-1)).toMatchObject({ method: 'POST', url: '/api/contests/7/teams', body: { teamId: 3 } });

    expect(await removeTeamFromRoster(7, 3)).toEqual({ success: true });
    expect(calls.at(-1)).toMatchObject({ method: 'DELETE', url: '/api/contests/7/teams/3' });

    responder = () => ({ status: 200, body: { success: true, added: 2 } });
    expect(await addTeamToContest(7, 3, { hidden: true })).toEqual({ success: true, added: 2 });
    expect(calls.at(-1)).toMatchObject({
      method: 'POST',
      url: '/api/contests/7/participants/teams',
      body: { teamId: 3, hidden: true },
    });
  });

  it('reads the contest list, bound contest and shard bindings on the client', async () => {
    const row = {
      id: 4,
      name: 'Autumn Open',
      is_active: true,
      start: '2026-09-01T10:00:00.000Z',
      stop: '2026-09-02T10:00:00.000Z',
      timezone: 'Asia/Bangkok',
    };
    responder = (method, url) => {
      if (url === '/api/contests?page=1&search=Autumn') {
        return { status: 200, body: { success: true, contests: [row], totalPages: 1, total: 1 } };
      }
      if (url === '/api/contests/bound') {
        return {
          status: 200,
          body: {
            success: true,
            binding: { source: 'registry', contestId: 3, matchedBy: 'declared-shard' },
          },
        };
      }
      if (url === '/api/contests/shard-bindings') {
        return {
          status: 200,
          body: {
            success: true,
            bindings: [{ id: 1, name: 'contest-web', role: 'contest-web-server', shard: 0, contestId: 3 }],
          },
        };
      }
      return { status: 200, body: { success: true } };
    };

    expect(await getContests({ page: 1, search: 'Autumn' })).toEqual({
      contests: [row],
      totalPages: 1,
      total: 1,
    });

    expect(await getBoundContestId()).toEqual({
      success: true,
      binding: { source: 'registry', contestId: 3, matchedBy: 'declared-shard' },
    });
    expect(calls.at(-1)?.url).toBe('/api/contests/bound');

    expect(await getShardContestBindings()).toEqual({
      success: true,
      bindings: [{ id: 1, name: 'contest-web', role: 'contest-web-server', shard: 0, contestId: 3 }],
    });

    responder = () => ({ status: 503, body: { success: false, error: 'API down' } });
    expect(await getBoundContestId()).toEqual({ success: false, error: 'API down' });
    expect(await getShardContestBindings()).toEqual({
      success: false,
      bindings: [],
      error: 'API down',
    });
  });

  it('activates a contest and maps a refusal', async () => {
    expect(await activateContest(3)).toEqual({ success: true });
    expect(calls.at(-1)).toMatchObject({ method: 'POST', url: '/api/contests/3/activate' });

    responder = () => ({ status: 400, body: { success: false, error: 'Contest not found' } });
    expect(await activateContest(3)).toEqual({ success: false, error: 'Contest not found' });
  });
});
