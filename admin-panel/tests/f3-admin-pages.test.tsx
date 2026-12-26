// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ConfirmProvider } from '@/components/providers/ConfirmProvider';
import { DictionaryProvider } from '@/components/providers/DictionaryProvider';
import en from '@/dictionaries/en.json';
import { createFakeCmsAdminApi, type FakeCmsApi } from './fakes/cmsAdminApi';

vi.mock('next/headers', () => ({
  cookies: async () => ({ getAll: () => [{ name: 'session', value: 'page-cookie' }] }),
  headers: async () => new Headers({ 'x-request-id': 'req-page', 'x-locale': 'en' }),
}));
const mocks = vi.hoisted(() => ({
  permissions: new Set<string>(),
  pathname: '/en/administration/admins',
}));
vi.mock('@/lib/navigation/page-authorization', () => ({
  authorizeRoutePage: async () => mocks.permissions,
  getRoutePermissions: async () => mocks.permissions,
}));
vi.mock('@/i18n', () => ({ getDictionary: async () => en }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => mocks.pathname,
}));

let api: FakeCmsApi;

function withProviders(node: React.ReactNode): React.JSX.Element {
  return (
    <DictionaryProvider dict={en}>
      <ConfirmProvider>{node}</ConfirmProvider>
    </DictionaryProvider>
  );
}

async function renderAdminsPage(): Promise<void> {
  const { default: AdminsPage } = await import(
    '@/app/[locale]/(authenticated)/administration/admins/page'
  );
  const element = await AdminsPage({
    params: Promise.resolve({ locale: 'en' }),
    searchParams: Promise.resolve({ sort: 'name', dir: 'desc' }),
  });
  render(withProviders(element));
}

async function renderGroupsPage(): Promise<void> {
  const { default: GroupsPage } = await import(
    '@/app/[locale]/(authenticated)/administration/groups/page'
  );
  const element = await GroupsPage({
    params: Promise.resolve({ locale: 'en' }),
    searchParams: Promise.resolve({ sort: 'name', dir: 'asc' }),
  });
  render(withProviders(element));
}

beforeEach(() => {
  api = createFakeCmsAdminApi();
  vi.stubGlobal('fetch', api.fetch);
  mocks.permissions = new Set([
    'admin:list',
    'admin:read',
    'admin:update',
    'admin:delete',
    'admin:create',
    'group:read',
    'group:update',
    'group:create',
    'group:delete',
    'permission:read',
  ]);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the admins and groups pages over the API', () => {
  it('loads the admin rows through the SSR loader with the forwarded cookie and sort', async () => {
    await renderAdminsPage();

    expect((await screen.findAllByText('Ada Lovelace')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Root Admin').length).toBeGreaterThan(0);
    const call = api.calls[0];
    expect(call.path).toBe('/api/admins');
    expect(call.search).toBe('?sort=name&dir=desc');
    expect(call.headers.Cookie).toBe('session=page-cookie');
    expect(call.headers['X-Request-Id']).toBe('req-page');
  });

  it('loads the group rows with their permission keys through the SSR loader', async () => {
    await renderGroupsPage();

    expect((await screen.findAllByText('Read only')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Superadmin').length).toBeGreaterThan(0);
    const call = api.calls[0];
    expect(call.path).toBe('/api/access/groups');
    expect(call.search).toBe('?sort=name&dir=asc');
    expect(call.headers.Cookie).toBe('session=page-cookie');
  });

  it('renders the surface error when the group API refuses the read', async () => {
    vi.stubGlobal(
      'fetch',
      async () =>
        new Response(JSON.stringify({ success: false, error: 'Groups API is unavailable' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        }),
    );

    await renderGroupsPage();

    expect(await screen.findByText('Groups API is unavailable')).toBeTruthy();
  });
});
