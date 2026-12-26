import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  loadPatchingFindingsPage,
  loadPatchingSnapshot,
} from '@/lib/api/server/security';
import {
  bulkWaiveUnreachable,
  createPatchingWaiver,
  endPatchingWaiver,
} from '@/lib/api/security';

vi.mock('next/headers', () => ({
  cookies: async () => ({ getAll: () => [{ name: 'session', value: 'patching-cookie' }] }),
  headers: async () => new Headers({ 'x-request-id': 'req-patching', 'x-locale': 'en' }),
}));

const FINDING = {
  id: 1,
  source: 'rootfs',
  key: 'CVE-2026-1|linux-image',
  kind: 'package',
  severity: 'HIGH',
  subject: 'linux-image',
  installed: '5.0',
  available: '5.1',
  title: 'CVE-2026-1',
  url: 'https://example.test',
  host: 'node1',
  firstSeen: '2026-09-01T00:00:00.000Z',
  lastSeen: '2026-09-02T00:00:00.000Z',
  reachability: 'unreachable',
  waiver: { status: 'none' },
};

const WAIVER = {
  id: 12,
  source: 'rootfs',
  match: 'CVE-2026-1',
  reason: 'unreachable',
  reviewBy: '2026-12-31',
  createdAt: '2026-09-02T00:00:00.000Z',
  createdBy: 1,
  createdByName: 'root',
  endedAt: null,
  expired: false,
};

const CARDS = { staleImages: 1, unresolvedCves: 3, expiredWaivers: 0, hostOsUpdates: 2 };

const QUERY = {
  page: 1,
  source: 'all',
  severity: 'all',
  reachability: 'all',
  flip: 'all',
  sort: 'lastSeen',
  direction: 'desc',
};

const LIST_STATE = {
  groups: [{ source: 'rootfs', findings: [FINDING] }],
  waivers: [WAIVER],
  cards: CARDS,
  page: { query: QUERY, pageSize: 25, total: 1, pageCount: 1 },
  waivedReachable: 0,
};

const DIGEST = {
  tone: 'watch',
  counts: {
    openFindings: 1,
    unwaivedCritical: 0,
    unwaivedHigh: 1,
    expiredWaivers: 0,
    expiringWaivers: 0,
    agedFindings: 0,
    staleImages: 1,
    staleSources: 0,
    unevaluable: 0,
  },
  worst: {
    label: 'linux-image',
    detail: 'HIGH',
    since: '2026-09-01T00:00:00.000Z',
    ageDays: 1,
  },
  oldest: null,
  triggers: [{ key: 'f1', kind: 'finding-critical', detail: 'CVE-2026-1', since: null }],
  triggerCount: 1,
  riderCounts: { unwaivedHigh: 1, aged: 0, staleImages: 1, expiringWaivers: 0 },
  staleness: [
    {
      channel: 'backup',
      state: 'current',
      ageSeconds: 100,
      observedAtSeconds: 1756720800,
      detail: null,
    },
  ],
};

const SNAPSHOT = { waivers: [WAIVER], cards: CARDS, signal: DIGEST };

const BULK_RESULT = {
  success: true,
  dryRun: true,
  reviewBy: '2026-12-31',
  counts: {
    candidates: 1,
    alreadyWaived: 0,
    refusedReachable: 0,
    refusedUnknown: 0,
    findingsWaived: 1,
    planned: 1,
    waived: 0,
  },
  plan: [{ match: 'CVE-2026-1', reason: 'unreachable', findings: ['CVE-2026-1|linux-image'] }],
  refusals: [],
  waiverIds: [],
  failures: [],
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

describe('the security patching API loaders and client calls', () => {
  it('loads the findings page with the query and the forwarded cookie', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, ...LIST_STATE }))
      .mockResolvedValueOnce(reply({ success: true, ...LIST_STATE }));

    expect(
      await loadPatchingFindingsPage({
        page: '2',
        source: 'rootfs',
        severity: 'HIGH',
        reachability: 'unreachable',
        flip: 'waived',
        sort: 'subject',
        dir: 'asc',
      }),
    ).toEqual(LIST_STATE);
    const [url, init] = fetchStub.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(
      'http://cms-admin-api:8889/api/security/patching/findings?page=2&source=rootfs&severity=HIGH&reachability=unreachable&flip=waived&sort=subject&dir=asc',
    );
    expect((init.headers as Record<string, string>).Cookie).toBe('session=patching-cookie');
    expect((init.headers as Record<string, string>)['X-Request-Id']).toBe('req-patching');

    expect(await loadPatchingFindingsPage()).toEqual(LIST_STATE);
    expect(fetchStub.mock.calls[1][0]).toBe('http://cms-admin-api:8889/api/security/patching/findings');
  });

  it('loads the patching snapshot and rejects a broken digest', async () => {
    fetchStub.mockResolvedValueOnce(reply({ success: true, ...SNAPSHOT }));
    expect(await loadPatchingSnapshot()).toEqual(SNAPSHOT);
    expect(fetchStub.mock.calls[0][0]).toBe('http://cms-admin-api:8889/api/security/patching');

    fetchStub.mockResolvedValueOnce(
      reply({ success: true, ...SNAPSHOT, signal: { ...DIGEST, tone: 'calm' } }),
    );
    await expect(loadPatchingSnapshot()).rejects.toThrow(/did not match its contract/);
  });

  it('creates and ends a waiver', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, id: 12 }))
      .mockResolvedValueOnce(reply({ success: false, error: 'The review date must be in the future' }, 400))
      .mockResolvedValueOnce(reply({ success: true }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Waiver not found' }, 404));

    expect(
      await createPatchingWaiver({
        source: 'rootfs',
        match: 'CVE-2026-1',
        reason: 'unreachable',
        reviewBy: '2026-12-31',
      }),
    ).toEqual({ success: true, id: 12 });
    expect(fetchStub.mock.calls[0][0]).toBe('/api/security/patching/waivers');
    expect(JSON.parse(String((fetchStub.mock.calls[0][1] as RequestInit).body))).toEqual({
      source: 'rootfs',
      match: 'CVE-2026-1',
      reason: 'unreachable',
      reviewBy: '2026-12-31',
    });
    expect(
      await createPatchingWaiver({
        source: 'rootfs',
        match: 'CVE-2026-1',
        reason: 'unreachable',
        reviewBy: '2020-01-01',
      }),
    ).toEqual({ success: false, error: 'The review date must be in the future' });

    expect(await endPatchingWaiver(12, 'fixed')).toEqual({ success: true });
    expect(fetchStub.mock.calls[2][0]).toBe('/api/security/patching/waivers/12/end');
    expect(JSON.parse(String((fetchStub.mock.calls[2][1] as RequestInit).body))).toEqual({
      reason: 'fixed',
    });
    expect(await endPatchingWaiver(12, 'fixed')).toEqual({
      success: false,
      error: 'Waiver not found',
    });
  });

  it('runs the bulk waiver plan and maps a refusal envelope to a refused result', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, result: BULK_RESULT }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Forbidden' }, 403));

    expect(await bulkWaiveUnreachable({ reviewBy: '2026-12-31', dryRun: true })).toEqual(BULK_RESULT);
    expect(fetchStub.mock.calls[0][0]).toBe('/api/security/patching/bulk-waive');
    expect(JSON.parse(String((fetchStub.mock.calls[0][1] as RequestInit).body))).toEqual({
      reviewBy: '2026-12-31',
      dryRun: true,
    });

    expect(await bulkWaiveUnreachable({ reviewBy: '2026-12-31', expectedWaivers: 1 })).toEqual({
      success: false,
      error: 'Forbidden',
      dryRun: false,
      reviewBy: '2026-12-31',
      counts: {
        candidates: 0,
        alreadyWaived: 0,
        refusedReachable: 0,
        refusedUnknown: 0,
        findingsWaived: 0,
        planned: 0,
        waived: 0,
      },
      plan: [],
      refusals: [],
      waiverIds: [],
      failures: [],
    });
  });
});
