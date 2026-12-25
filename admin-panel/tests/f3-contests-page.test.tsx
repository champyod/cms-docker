import { describe, expect, it, vi } from 'vitest';

import en from '@/dictionaries/en.json';
import { ContestList } from '@/components/contests/ContestList';
import { createFakeCmsContestsApi, type FakeContestApi } from './fakes/cmsContestsApi';
import { findElement } from './helpers/findElement';

vi.mock('next/headers', () => ({
  cookies: async () => ({ getAll: () => [{ name: 'session', value: 'contests-cookie' }] }),
  headers: async () => new Headers({ 'x-request-id': 'req-contests', 'x-locale': 'en' }),
}));
vi.mock('@/i18n', () => ({ getDictionary: async () => en }));
vi.mock('@/lib/navigation/page-authorization', () => ({
  authorizeRoutePage: async () => new Set(['contest:list', 'contest:update']),
  getRoutePermissions: async () => new Set(['contest:list', 'contest:update']),
}));
vi.mock('@/components/contests/ContestList', () => ({ ContestList: () => null }));

import ContestsPage from '@/app/[locale]/(authenticated)/contests/page';

describe('the contests list page over the API', () => {
  it('loads the page through the SSR loader and hands date-shaped rows to the list', async () => {
    const api: FakeContestApi = createFakeCmsContestsApi();
    vi.stubGlobal('fetch', api.fetch);

    const tree = await ContestsPage({
      params: Promise.resolve({ locale: 'en' }),
      searchParams: Promise.resolve({ page: '1', search: 'autumn', sort: 'name', dir: 'desc' }),
    });
    vi.unstubAllGlobals();

    const call = api.calls[0];
    expect(call.path).toBe('/api/contests');
    expect(call.search).toBe('?page=1&search=autumn&sort=name&dir=desc');
    expect(call.headers.Cookie).toBe('session=contests-cookie');
    expect(call.headers['X-Request-Id']).toBe('req-contests');

    const list = findElement(tree, ContestList);
    expect(list?.props.totalPages).toBe(1);
    expect(list?.props.permissionKeys).toEqual(['contest:list', 'contest:update']);
    expect(list?.props.initialSort).toEqual({ key: 'name', direction: 'desc' });
    const contests = list?.props.initialContests as Array<{ name: string; start: Date; stop: Date }>;
    expect(contests).toHaveLength(1);
    expect(contests[0].name).toBe('Autumn Open');
    expect(contests[0].start).toBeInstanceOf(Date);
    expect(contests[0].start.toISOString()).toBe('2026-09-01T10:00:00.000Z');
  });
});
