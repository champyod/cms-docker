import { afterEach, describe, expect, it, vi } from 'vitest';

import { ContestOverviewTab } from '@/components/contests/contest-detail/ContestOverviewTab';
import { findElement } from './helpers/findElement';

vi.mock('next/headers', () => ({
  cookies: async () => ({ getAll: () => [{ name: 'session', value: 'overview-cookie' }] }),
  headers: async () => new Headers({ 'x-request-id': 'req-overview', 'x-locale': 'en' }),
}));
vi.mock('next/navigation', () => ({
  notFound: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
}));
vi.mock('@/components/contests/contest-detail/ContestOverviewTab', () => ({
  ContestOverviewTab: () => null,
}));

import ContestOverviewPage from '@/app/[locale]/(authenticated)/contests/[id]/overview/page';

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

const OVERVIEW = { contest: SUMMARY, permissionKeys: ['contest:read'] };

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the contest overview tab page over the API', () => {
  it('authorizes from the session API, loads the tab data and passes it to the tab', async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        calls.push(url);
        if (url.endsWith('/api/auth/session')) {
          return jsonResponse({ success: true, admin: { id: 1, username: 'ada' }, permissions: ['all:all'] });
        }
        if (url.endsWith('/api/contests/7/overview')) return jsonResponse({ success: true, ...OVERVIEW });
        return jsonResponse({ success: false, error: 'Not found' }, 404);
      }),
    );

    const tree = await ContestOverviewPage({ params: Promise.resolve({ locale: 'en', id: '7' }) });

    expect(calls).toContain('http://cms-admin-api:8889/api/auth/session');
    expect(calls).toContain('http://cms-admin-api:8889/api/contests/7/overview');
    const tab = findElement(tree, ContestOverviewTab);
    expect(tab?.props.data).toEqual(OVERVIEW);
  });

  it('turns a missing contest into the not-found boundary', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.endsWith('/api/auth/session')) {
          return jsonResponse({ success: true, admin: { id: 1, username: 'ada' }, permissions: ['all:all'] });
        }
        return jsonResponse({ success: false, error: 'Not found' }, 404);
      }),
    );

    await expect(
      ContestOverviewPage({ params: Promise.resolve({ locale: 'en', id: '7' }) }),
    ).rejects.toThrow('NEXT_NOT_FOUND');
  });
});
