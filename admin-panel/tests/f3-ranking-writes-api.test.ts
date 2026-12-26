import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  endRankingOverrides,
  endRankingTarget,
  getRankingImpact,
  saveRankingOverride,
  saveRankingOverrides,
  searchRankingTargets,
  showRankingTarget,
} from '@/lib/api/ranking';

const INPUT = {
  contestId: '3',
  targetKind: 'user',
  targetKey: 'ada',
  action: 'hide',
  value: '1',
  reason: 'Duplicate',
};

const IMPACT = {
  columns: ['sum'],
  users: ['Ada Lovelace'],
  teams: [],
  scopeMismatch: false,
  unknownTarget: false,
};

const MATCHES = [{ kind: 'user', key: 'ada', label: 'Ada Lovelace' }];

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

describe('the ranking target and override write client calls', () => {
  it('shows and ends a shown target, throwing on refusal', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Forbidden' }, 403))
      .mockResolvedValueOnce(reply({ success: true }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Unknown target' }, 400));

    await expect(showRankingTarget({ kind: 'contest', targetKey: '3', reason: 'Autumn' })).resolves.toBeUndefined();
    expect(fetchStub.mock.calls[0][0]).toBe('/api/ranking/targets');
    expect((fetchStub.mock.calls[0][1] as RequestInit).method).toBe('POST');
    expect(JSON.parse(String((fetchStub.mock.calls[0][1] as RequestInit).body))).toEqual({
      kind: 'contest',
      targetKey: '3',
      reason: 'Autumn',
    });
    await expect(showRankingTarget({ kind: 'contest', targetKey: '3', reason: 'Autumn' })).rejects.toThrow(
      'Forbidden',
    );

    await expect(endRankingTarget('7', 'done')).resolves.toBeUndefined();
    expect(fetchStub.mock.calls[2][0]).toBe('/api/ranking/targets/7/end');
    expect(JSON.parse(String((fetchStub.mock.calls[2][1] as RequestInit).body))).toEqual({
      reason: 'done',
    });
    await expect(endRankingTarget('7', 'done')).rejects.toThrow('Unknown target');
  });

  it('searches ranking targets and reads the impact, throwing on refusal', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, matches: MATCHES }))
      .mockResolvedValueOnce(reply({ success: true, matches: MATCHES }))
      .mockResolvedValueOnce(reply({ success: true, ...IMPACT }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Forbidden' }, 403));

    expect(await searchRankingTargets('user', 'ada', 3)).toEqual(MATCHES);
    expect(fetchStub.mock.calls[0][0]).toBe('/api/ranking/targets/search?kind=user&q=ada&contestId=3');

    expect(await searchRankingTargets('task', 'sum', null)).toEqual(MATCHES);
    expect(fetchStub.mock.calls[1][0]).toBe('/api/ranking/targets/search?kind=task&q=sum');

    expect(await getRankingImpact(3, 'user', 'ada')).toEqual(IMPACT);
    expect(fetchStub.mock.calls[2][0]).toBe('/api/ranking/impact?contestId=3&targetKind=user&targetKey=ada');

    await expect(getRankingImpact(3, 'user', 'ada')).rejects.toThrow('Forbidden');
  });

  it('saves one override, saves a batch and ends a selection', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Reason required' }, 400))
      .mockResolvedValueOnce(reply({ success: true, filed: 2 }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Invalid target' }, 400))
      .mockResolvedValueOnce(reply({ success: true, ended: 1 }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Forbidden' }, 403));

    await expect(saveRankingOverride(INPUT)).resolves.toBeUndefined();
    expect(fetchStub.mock.calls[0][0]).toBe('/api/ranking/overrides');
    expect(JSON.parse(String((fetchStub.mock.calls[0][1] as RequestInit).body))).toEqual(INPUT);
    await expect(saveRankingOverride(INPUT)).rejects.toThrow('Reason required');

    expect(await saveRankingOverrides([INPUT, { ...INPUT, targetKey: 'bob' }])).toBe(2);
    expect(fetchStub.mock.calls[2][0]).toBe('/api/ranking/overrides/batch');
    expect(JSON.parse(String((fetchStub.mock.calls[2][1] as RequestInit).body))).toEqual({
      overrides: [INPUT, { ...INPUT, targetKey: 'bob' }],
    });
    await expect(saveRankingOverrides([INPUT])).rejects.toThrow('Invalid target');

    expect(await endRankingOverrides([1, 2], 'duplicate')).toBe(1);
    expect(fetchStub.mock.calls[4][0]).toBe('/api/ranking/overrides/end');
    expect(JSON.parse(String((fetchStub.mock.calls[4][1] as RequestInit).body))).toEqual({
      ids: [1, 2],
      reason: 'duplicate',
    });
    await expect(endRankingOverrides([1], 'duplicate')).rejects.toThrow('Forbidden');
  });
});
