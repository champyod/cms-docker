import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  loadTeamContests,
  loadTeamEditData,
  loadTeamMembers,
  loadTeamSummary,
  loadTeams,
} from '@/lib/api/server/teams';
import {
  addUsersToTeamByUsername,
  createTeam,
  deleteTeam,
  getTeamEditData,
  getTeams,
  updateTeam,
} from '@/lib/api/teams';
import { applyTeamParticipationSettings } from '@/lib/api/participations';

vi.mock('next/headers', () => ({
  cookies: async () => ({ getAll: () => [{ name: 'session', value: 'team-cookie' }] }),
  headers: async () => new Headers({ 'x-request-id': 'req-team', 'x-locale': 'en' }),
}));

const TEAM = {
  id: 4,
  code: 'THA-01',
  name: 'Thailand Team 1',
  organization: 'MWIT',
  leaderId: 17,
  registerable: true,
  leader: { id: 17, username: 'ada', firstName: 'Ada', lastName: 'Lovelace' },
  participationCount: 2,
};

const EDIT = { id: 4, code: 'THA-01', name: 'Thailand Team 1', registerable: true };

const MEMBER = {
  userId: 17,
  username: 'ada',
  firstName: 'Ada',
  lastName: 'Lovelace',
  contests: [{ id: 3, name: 'Thailand Cup' }],
};

const CONTEST = {
  id: 3,
  name: 'Thailand Cup',
  description: 'Main contest',
  start: '2026-09-01T10:00:00.000Z',
  stop: '2026-09-02T10:00:00.000Z',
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

describe('the teams API contracts and loaders', () => {
  it('loads the sorted team list with the forwarded cookie', async () => {
    fetchStub.mockResolvedValue(reply({ success: true, teams: [TEAM] }));

    expect(await loadTeams({ key: 'name', direction: 'asc' })).toEqual([TEAM]);
    const [url, init] = fetchStub.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://cms-admin-api:8889/api/teams?sort=name&dir=asc');
    expect((init.headers as Record<string, string>).Cookie).toBe('session=team-cookie');
    expect((init.headers as Record<string, string>)['X-Request-Id']).toBe('req-team');
  });

  const resources: Array<{
    resource: string;
    payload: Record<string, unknown>;
    expected: unknown;
    load: () => Promise<unknown>;
  }> = [
    { resource: 'summary', payload: { ...TEAM }, expected: TEAM, load: () => loadTeamSummary(4) },
    { resource: 'edit', payload: { ...EDIT }, expected: EDIT, load: () => loadTeamEditData(4) },
    { resource: 'members', payload: { members: [MEMBER] }, expected: [MEMBER], load: () => loadTeamMembers(4) },
    { resource: 'contests', payload: { contests: [CONTEST] }, expected: [CONTEST], load: () => loadTeamContests(4) },
  ];

  it.each(resources)('loads the $resource endpoint and strips the envelope', async ({ resource, payload, expected, load }) => {
    fetchStub.mockResolvedValue(reply({ success: true, ...payload }));

    expect(await load()).toEqual(expected);
    expect(fetchStub.mock.calls[0][0]).toBe(`http://cms-admin-api:8889/api/teams/4/${resource}`);
  });

  it.each(resources)('returns null when the $resource read answers 404', async ({ load }) => {
    fetchStub.mockResolvedValue(reply({ success: false, error: 'Not found' }, 404));
    expect(await load()).toBeNull();
  });

  it('throws loudly when a team payload breaks the contract', async () => {
    fetchStub.mockResolvedValue(reply({ success: true, ...TEAM, code: 7 }));
    await expect(loadTeamSummary(4)).rejects.toThrow(/did not match its contract/);
  });

  it('reads teams and edit data on the client', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, teams: [TEAM] }))
      .mockResolvedValueOnce(reply({ success: true, ...EDIT }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Not found' }, 404));

    expect(await getTeams()).toEqual([TEAM]);
    expect(fetchStub.mock.calls[0][0]).toBe('/api/teams');

    expect(await getTeamEditData(4)).toEqual(EDIT);
    expect(fetchStub.mock.calls[1][0]).toBe('/api/teams/4/edit');

    expect(await getTeamEditData(4)).toBeNull();
  });

  it('creates, updates and deletes teams through their endpoints', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, message: 'Team created successfully' }))
      .mockResolvedValueOnce(reply({ success: true, message: 'Team updated successfully' }))
      .mockResolvedValueOnce(reply({ success: true, message: 'Team deleted successfully' }));

    expect(await createTeam({ code: 'THA-01', name: 'Thailand Team 1' })).toEqual({ success: true });
    expect(fetchStub.mock.calls[0][0]).toBe('/api/teams');
    expect((fetchStub.mock.calls[0][1] as RequestInit).method).toBe('POST');

    expect(await updateTeam(4, { registerable: true })).toEqual({ success: true });
    expect(fetchStub.mock.calls[1][0]).toBe('/api/teams/4');
    expect((fetchStub.mock.calls[1][1] as RequestInit).method).toBe('PUT');

    expect(await deleteTeam(4)).toEqual({ success: true });
    expect(fetchStub.mock.calls[2][0]).toBe('/api/teams/4');
    expect((fetchStub.mock.calls[2][1] as RequestInit).method).toBe('DELETE');
  });

  it('adds members by username and applies participation settings', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, added: 1, missing: ['bob'] }))
      .mockResolvedValueOnce(reply({ success: false, error: 'No usernames provided' }, 400))
      .mockResolvedValueOnce(reply({ success: true, updated: 2 }));

    expect(await addUsersToTeamByUsername(4, 3, ['ada', 'bob'])).toEqual({
      success: true,
      added: 1,
      missing: ['bob'],
    });
    expect(fetchStub.mock.calls[0][0]).toBe('/api/teams/4/members');
    expect(JSON.parse(String((fetchStub.mock.calls[0][1] as RequestInit).body))).toEqual({
      contestId: 3,
      usernames: ['ada', 'bob'],
    });

    expect(await addUsersToTeamByUsername(4, 3, [])).toEqual({
      success: false,
      error: 'No usernames provided',
    });

    expect(await applyTeamParticipationSettings(3, [17, 18], { hidden: true, ip: '203.0.113.5' })).toEqual({
      success: true,
      updated: 2,
    });
    expect(fetchStub.mock.calls[2][0]).toBe('/api/contests/3/participation-settings');
    expect((fetchStub.mock.calls[2][1] as RequestInit).method).toBe('POST');
    expect(JSON.parse(String((fetchStub.mock.calls[2][1] as RequestInit).body))).toEqual({
      userIds: [17, 18],
      settings: { hidden: true, ip: '203.0.113.5' },
    });
  });
});
