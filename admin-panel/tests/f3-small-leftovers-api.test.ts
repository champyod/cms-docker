import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { readConfigToml } from '@/lib/api/appearance';
import { rotateContestAccounts } from '@/lib/api/contests';
import { getFileByDigest } from '@/lib/api/files';
import { listLimitTargets } from '@/lib/api/limits';
import { searchAll } from '@/lib/api/search';

const SEARCH = {
  users: [{ id: 17, username: 'ada', first_name: 'Ada', last_name: 'Lovelace' }],
  tasks: [{ id: 5, name: 'sum', title: 'Sum' }],
  contests: [{ id: 3, name: 'Autumn Open', description: 'Main contest' }],
  admins: [{ id: 1, username: 'root', name: 'Root' }],
  submissions: [],
  truncated: false,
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

describe('the small leftover client endpoints', () => {
  it('reads the appearance config and maps a refusal', async () => {
    fetchStub
      .mockResolvedValueOnce(
        reply({ success: true, content: '[core]\nurl = "x"', values: { url: '"x"' } }),
      )
      .mockResolvedValueOnce(reply({ success: false, error: 'Forbidden' }, 403));

    expect(await readConfigToml()).toEqual({
      success: true,
      content: '[core]\nurl = "x"',
      values: { url: '"x"' },
    });
    expect(fetchStub.mock.calls[0][0]).toBe('/api/appearance');
    expect(await readConfigToml()).toEqual({ success: false, error: 'Forbidden' });
  });

  it('searches all entities and throws on a refusal', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, ...SEARCH }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Forbidden' }, 403));

    expect(await searchAll('ada')).toEqual(SEARCH);
    expect(fetchStub.mock.calls[0][0]).toBe('/api/search?q=ada');
    await expect(searchAll('ada')).rejects.toThrow('Forbidden');
  });

  it('lists the limit targets for a kind', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, targets: [{ id: 3, label: 'Autumn Open' }] }))
      .mockResolvedValueOnce(reply({ success: true, targets: [{ id: 5, label: 'sum' }] }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Forbidden' }, 403));

    expect(await listLimitTargets('contest')).toEqual([{ id: 3, label: 'Autumn Open' }]);
    expect(fetchStub.mock.calls[0][0]).toBe('/api/limit-targets?kind=contest');
    expect(await listLimitTargets('task')).toEqual([{ id: 5, label: 'sum' }]);
    await expect(listLimitTargets('task')).rejects.toThrow('Forbidden');
  });

  it('reads a file by digest with 404 as null and other failures as errors', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, data: 'aGVsbG8=' }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Not found' }, 404))
      .mockResolvedValueOnce(reply({ success: false, error: 'Forbidden' }, 403))
      .mockResolvedValueOnce(reply({ success: true, data: 'eA==' }));

    expect(await getFileByDigest('abc')).toEqual({ data: 'aGVsbG8=' });
    expect(fetchStub.mock.calls[0][0]).toBe('/api/files/abc');
    expect(await getFileByDigest('abc')).toBeNull();
    await expect(getFileByDigest('abc')).rejects.toThrow('Forbidden');
    expect(await getFileByDigest('a/b')).toEqual({ data: 'eA==' });
    expect(fetchStub.mock.calls[3][0]).toBe('/api/files/a%2Fb');
  });

  it('rotates contest accounts and maps a refusal', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, rotated: 2, assigned: 1 }))
      .mockResolvedValueOnce(reply({ success: false, error: 'team not in contest' }, 400));

    expect(await rotateContestAccounts(9, [1, 2], 4, 'day two')).toEqual({
      success: true,
      rotated: 2,
      assigned: 1,
    });
    expect(fetchStub.mock.calls[0][0]).toBe('/api/contests/9/accounts/rotate');
    expect((fetchStub.mock.calls[0][1] as RequestInit).method).toBe('POST');
    expect(JSON.parse(String((fetchStub.mock.calls[0][1] as RequestInit).body))).toEqual({
      userIds: [1, 2],
      teamId: 4,
      reason: 'day two',
    });

    expect(await rotateContestAccounts(9, [1], null, 'day two')).toEqual({
      success: false,
      error: 'team not in contest',
    });
  });
});
