import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { RouteDescriptor } from '@/lib/navigation/types';

const mocks = vi.hoisted(() => ({
  routes: [] as RouteDescriptor[],
  loadSessionBootstrap: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error('NEXT_HTTP_ERROR_FALLBACK;404');
  }),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/navigation/registry', () => ({ ROUTE_REGISTRY: mocks.routes }));
vi.mock('@/lib/api/server/auth', () => ({
  loadSessionBootstrap: mocks.loadSessionBootstrap,
}));
vi.mock('next/navigation', () => ({ notFound: mocks.notFound }));

import {
  authorizeRoutePage,
  getRoutePermissions,
} from '@/lib/navigation/page-authorization';
import { AuthorizationError } from '@/lib/server/authorization';

function descriptor(enabled: boolean): RouteDescriptor {
  return {
    id: 'administration.audit',
    path: '/administration/audit',
    kind: 'page',
    permission: { all: ['audit:read', 'audit:list'] },
    labelKey: 'navigation.administration.audit.label',
    legacyPaths: ['/audit'],
    tabIds: [],
    surfaces: ['sidebar'],
    enabled,
  };
}

function bootstrap(permissions: string[]) {
  return { success: true, admin: { id: 1, username: 'ada' }, permissions };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.routes.length = 0;
  mocks.loadSessionBootstrap.mockResolvedValue(bootstrap(['audit:read', 'audit:list']));
});

describe('authorizeRoutePage route-state and auth contract', () => {
  it('does not use getPermissions() in the authorization adapter', () => {
    const source = fs.readFileSync(
      path.resolve(__dirname, '..', 'src/lib/navigation/page-authorization.ts'),
      'utf8',
    );
    expect(source).not.toMatch(/import\s+\{\s*getPermissions\s*\}/);
    expect(source).not.toMatch(/\bgetPermissions\s*\(\s*\)/);
  });

  it('returns not-found for a missing descriptor before session loading', async () => {
    await expect(authorizeRoutePage('administration.audit')).rejects.toThrow(
      'NEXT_HTTP_ERROR_FALLBACK;404',
    );
    expect(mocks.loadSessionBootstrap).not.toHaveBeenCalled();
  });

  it('returns not-found for a disabled descriptor before session loading', async () => {
    mocks.routes.push(descriptor(false));
    await expect(authorizeRoutePage('administration.audit')).rejects.toThrow(
      'NEXT_HTTP_ERROR_FALLBACK;404',
    );
    expect(mocks.loadSessionBootstrap).not.toHaveBeenCalled();
  });

  it('throws typed 401 when the session read has no session', async () => {
    mocks.routes.push(descriptor(true));
    mocks.loadSessionBootstrap.mockResolvedValue(null);
    await expect(authorizeRoutePage('administration.audit')).rejects.toMatchObject({
      name: 'AuthorizationError',
      status: 401,
    });
  });

  it('returns the API permission keys for an enabled permitted route', async () => {
    mocks.routes.push(descriptor(true));
    const effective = await authorizeRoutePage('administration.audit');

    expect(effective).toEqual(new Set(['audit:read', 'audit:list']));
    expect(mocks.loadSessionBootstrap).toHaveBeenCalledOnce();
  });

  it('denies an enabled route when its permission predicate fails', async () => {
    mocks.routes.push(descriptor(true));
    mocks.loadSessionBootstrap.mockResolvedValue(bootstrap(['audit:list']));
    await expect(authorizeRoutePage('administration.audit')).rejects.toMatchObject({
      name: 'RouteDeniedError',
      digest: 'ROUTE_DENIED',
    });
    expect(mocks.notFound).not.toHaveBeenCalled();
  });

  it('rethrows an unexpected session failure unchanged', async () => {
    mocks.routes.push(descriptor(true));
    const failure = new Error('session store unavailable');
    mocks.loadSessionBootstrap.mockRejectedValue(failure);
    await expect(authorizeRoutePage('administration.audit')).rejects.toBe(failure);
  });
});

describe('AuthorizationError contract used by the adapter', () => {
  it('carries the typed status the pages branch on', () => {
    expect(new AuthorizationError(401).status).toBe(401);
    expect(new AuthorizationError(403).status).toBe(403);
  });
});

describe('getRoutePermissions legacy-redirect adapter', () => {
  it('returns the API permission set for a permitted caller', async () => {
    mocks.loadSessionBootstrap.mockResolvedValue(bootstrap(['admin:list', 'admin:read']));
    await expect(getRoutePermissions()).resolves.toEqual(new Set(['admin:list', 'admin:read']));
  });

  it('throws typed 401 when the session read has no session', async () => {
    mocks.loadSessionBootstrap.mockResolvedValue(null);
    await expect(getRoutePermissions()).rejects.toMatchObject({
      name: 'AuthorizationError',
      status: 401,
    });
  });

  it('rethrows an unexpected permission-store failure unchanged', async () => {
    const failure = new Error('permission store unavailable');
    mocks.loadSessionBootstrap.mockRejectedValue(failure);
    await expect(getRoutePermissions()).rejects.toBe(failure);
  });
});
