import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { loadAuditLog } from '@/lib/api/server/audit';
import { exportAuditLog, getAuditEntry, getDistinctEntities } from '@/lib/api/audit';

vi.mock('next/headers', () => ({
  cookies: async () => ({ getAll: () => [{ name: 'session', value: 'audit-cookie' }] }),
  headers: async () => new Headers({ 'x-request-id': 'req-audit', 'x-locale': 'en' }),
}));

const ROW = {
  id: '11',
  actor_id: 1,
  actor_name: 'root',
  timestamp: '2026-09-01T10:00:00.000Z',
  verb: 'contest:update',
  entity: 'contest',
  entity_id: '3',
  entity_name: 'Autumn Open',
  ip: '203.0.113.5',
  result: 'success',
  reason: null,
};

const DETAIL = {
  ...ROW,
  before_values: { name: 'Old' },
  after_values: { name: 'Autumn' },
  session_id: 'sess',
  entry_hash: 'hash',
  prev_hash: 'prev',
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

describe('the audit API loaders and client calls', () => {
  it('loads the audit log with every filter and the forwarded cookie', async () => {
    fetchStub.mockResolvedValue(
      reply({ success: true, data: { entries: [ROW], total: 1, totalPages: 1 } }),
    );

    expect(
      await loadAuditLog({
        page: 2,
        entity: 'contest',
        verb: 'update',
        actorId: '1',
        result: 'success',
        ip: '203.0.113.5',
        showViews: true,
        search: 'Autumn',
        fromDate: '2026-09-01',
        toDate: '2026-09-02',
        sort: { key: 'timestamp', direction: 'desc' },
      }),
    ).toEqual({ success: true, data: { entries: [ROW], total: 1, totalPages: 1 } });

    const [url, init] = fetchStub.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(
      'http://cms-admin-api:8889/api/audit?page=2&entity=contest&verb=update&actorId=1&result=success&ip=203.0.113.5&views=all&search=Autumn&fromDate=2026-09-01&toDate=2026-09-02&sort=timestamp&dir=desc',
    );
    expect((init.headers as Record<string, string>).Cookie).toBe('session=audit-cookie');
    expect((init.headers as Record<string, string>)['X-Request-Id']).toBe('req-audit');
  });

  it('maps a refused audit log read to the failure result', async () => {
    fetchStub.mockResolvedValue(reply({ success: false, error: 'Missing audit:read permission' }, 403));
    expect(await loadAuditLog()).toEqual({
      success: false,
      error: 'Missing audit:read permission',
    });
  });

  it('reports a contract mismatch on the log read as a failure result', async () => {
    fetchStub.mockResolvedValue(
      reply({ success: true, data: { entries: [{ ...ROW, actor_id: '1' }], total: 1, totalPages: 1 } }),
    );
    const result = await loadAuditLog();
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toMatch(/did not match its contract/);
  });

  it('reads one entry and the distinct entities on the client', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, data: DETAIL }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Audit entry not found' }, 404))
      .mockResolvedValueOnce(reply({ success: true, data: ['contest', 'user'] }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Forbidden' }, 403));

    expect(await getAuditEntry(11)).toEqual({ success: true, data: DETAIL });
    expect(fetchStub.mock.calls[0][0]).toBe('/api/audit/11');
    expect(await getAuditEntry(12)).toEqual({ success: false, error: 'Audit entry not found' });

    expect(await getDistinctEntities()).toEqual({ success: true, data: ['contest', 'user'] });
    expect(fetchStub.mock.calls[2][0]).toBe('/api/audit/entities');
    expect(await getDistinctEntities()).toEqual({ success: false, error: 'Forbidden' });
  });

  it('exports the filtered log as CSV and maps a refusal', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, csv: 'id,verb\n11,contest:update', rowCount: 1 }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Forbidden' }, 403));

    expect(
      await exportAuditLog({
        entity: 'contest',
        verb: 'update',
        actorId: '1',
        result: 'success',
        ip: '203.0.113.5',
        showViews: true,
        search: 'Autumn',
        fromDate: '2026-09-01',
        toDate: '2026-09-02',
      }),
    ).toEqual({ success: true, csv: 'id,verb\n11,contest:update', rowCount: 1 });
    expect(fetchStub.mock.calls[0][0]).toBe('/api/audit/export');
    expect((fetchStub.mock.calls[0][1] as RequestInit).method).toBe('POST');
    expect(JSON.parse(String((fetchStub.mock.calls[0][1] as RequestInit).body))).toEqual({
      entity: 'contest',
      verb: 'update',
      actorId: '1',
      result: 'success',
      ip: '203.0.113.5',
      showViews: true,
      search: 'Autumn',
      fromDate: '2026-09-01',
      toDate: '2026-09-02',
    });

    expect(await exportAuditLog({ entity: 'contest' })).toEqual({
      success: false,
      error: 'Forbidden',
    });
  });
});
