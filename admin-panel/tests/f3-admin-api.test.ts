import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  clearAdminOverride,
  createAdmin,
  deleteAdmin,
  getAdminAccess,
  listAdminsAccessSummary,
  revealAdminPassword,
  setAdminGroups,
  setAdminOverride,
  updateAdmin,
} from '@/lib/api/admins';
import { fetchCaptchaState, logout, submitLogin } from '@/lib/api/auth';
import { createGroup, deleteGroup, updateGroup } from '@/lib/api/groups';
import { loadAdmins } from '@/lib/api/server/admins';
import { loadSessionBootstrap } from '@/lib/api/server/auth';
import { loadGroupsWithPermissions } from '@/lib/api/server/groups';
import { createFakeCmsAdminApi, type FakeCmsApi } from './fakes/cmsAdminApi';

vi.mock('server-only', () => ({}));

vi.mock('next/headers', () => ({
  cookies: async () => ({ getAll: () => [{ name: 'session', value: 'cookie-value' }] }),
  headers: async () => new Headers({ 'x-request-id': 'req-7', 'x-locale': 'en' }),
}));

let api: FakeCmsApi;

beforeEach(() => {
  api = createFakeCmsAdminApi();
  vi.stubGlobal('fetch', api.fetch);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the admins, groups and auth API endpoints', () => {
  it('loads admins on the server with the forwarded cookie, request id and sort query', async () => {
    const admins = await loadAdmins({ key: 'name', direction: 'desc' });

    expect(admins.map((admin) => admin.name)).toEqual(['Root Admin', 'Ada Lovelace']);
    expect(admins[1].last_login_at).toBeNull();
    const call = api.calls.at(-1);
    expect(call?.path).toBe('/api/admins');
    expect(call?.search).toBe('?sort=name&dir=desc');
    expect(call?.headers.Cookie).toBe('session=cookie-value');
    expect(call?.headers['X-Request-Id']).toBe('req-7');
    expect(call?.headers['X-Locale']).toBe('en');
  });

  it('creates an admin, returns its id and rejects a duplicate username', async () => {
    const created = await createAdmin({ name: 'Grace Hopper', username: 'grace', password: 'secret' });
    expect(created).toEqual({ success: true, data: { adminId: 100 } });

    const duplicate = await createAdmin({ name: 'Again', username: 'grace', password: 'secret' });
    expect(duplicate.success).toBe(false);
    if (!duplicate.success) expect(duplicate.error).toContain('already exists');
  });

  it('drops an empty password before updating an admin and reports the server refusal', async () => {
    const updated = await updateAdmin(2, { name: 'Ada Byron', password: '' });
    expect(updated).toEqual({ success: true });

    const putCall = api.calls.at(-1);
    expect(putCall?.method).toBe('PUT');
    expect(putCall?.path).toBe('/api/admins/2');
    expect(putCall?.body).toEqual({ name: 'Ada Byron' });

    const missing = await deleteAdmin(999);
    expect(missing).toEqual({ success: false, error: 'Admin not found' });
  });

  it('reads an admin access map and the summary list', async () => {
    expect(await getAdminAccess(2)).toEqual({
      success: true,
      data: {
        groups: [],
        overrides: [{ permissionKey: 'ranking:read', effect: 'allow', reason: 'Committee observer' }],
      },
    });

    const summary = await listAdminsAccessSummary();
    expect(summary).toEqual({
      success: true,
      data: [
        { adminId: 1, groupNames: ['Superadmin'], overrideCount: 0 },
        { adminId: 2, groupNames: [], overrideCount: 1 },
      ],
    });
  });

  it('reveals only the bcrypt marker and never a password', async () => {
    const revealed = await revealAdminPassword(1);
    expect(revealed).toEqual({ success: true, kind: 'bcrypt' });
    expect(api.calls.at(-1)?.path).toBe('/api/admins/1/password-reveal');
  });

  it('changes groups and overrides through the admin access endpoints', async () => {
    expect(await setAdminGroups(2, [1, 2], 'Joined the review board')).toEqual({
      success: true,
      data: { adminId: 2 },
    });
    expect(await setAdminOverride(2, 'task:read', 'deny', 'Temporary block')).toEqual({
      success: true,
      data: { adminId: 2, permissionKey: 'task:read' },
    });
    expect(await clearAdminOverride(2, 'task:read')).toEqual({
      success: true,
      data: { adminId: 2, permissionKey: 'task:read' },
    });

    const overrideCall = api.calls.at(-1);
    expect(overrideCall?.method).toBe('DELETE');
    expect(overrideCall?.search).toBe('?permissionKey=task%3Aread');
    const access = await getAdminAccess(2);
    expect(access.success).toBe(true);
    if (access.success) {
      expect(access.data.groups.map((group) => group.name)).toEqual(['Superadmin', 'Read only']);
      expect(access.data.overrides.map((override) => override.permissionKey)).toEqual(['ranking:read']);
    }
  });

  it('creates, updates, deletes a group with its reason and loads the permission view', async () => {
    const created = await createGroup('Judges', '', ['ranking:read'], 'New committee');
    expect(created).toEqual({ success: true, data: { id: 100 } });
    expect(api.calls.at(-1)?.body).toEqual({
      name: 'Judges',
      description: '',
      permissionKeys: ['ranking:read'],
      reason: 'New committee',
    });

    expect(await updateGroup(100, 'Judges 2', 'Reads the board', ['ranking:read', 'ranking:override'], 'Rename')).toEqual({
      success: true,
      data: { id: 100 },
    });

    const groups = await loadGroupsWithPermissions({ key: 'name', direction: 'asc' });
    expect(groups.map((group) => group.name)).toEqual(['Judges 2', 'Read only', 'Superadmin']);

    expect(await deleteGroup(100, 'Done')).toEqual({ success: true, data: { id: 100 } });
    expect(api.calls.at(-1)?.search).toBe('?reason=Done');
  });

  it('logs in through the API, keeps the captcha failure details and logs out', async () => {
    const captcha = await fetchCaptchaState('root');
    expect(captcha).toMatchObject({ success: true, enabled: false, provider: 'turnstile', threshold: 3 });

    expect(await submitLogin({ username: 'root', password: 'secret' })).toEqual({
      success: true,
      admin: { id: 1, username: 'root' },
    });

    const wrong = await submitLogin({ username: 'root', password: 'wrong' });
    expect(wrong).toEqual({ success: false, error: 'Invalid credentials' });

    const empty = await submitLogin({ username: '', password: 'secret' });
    expect(empty.success).toBe(false);
    if (!empty.success) expect(empty.error).toContain('Username is required');

    expect(await logout()).toEqual({ success: true });
    expect(api.calls.at(-1)?.path).toBe('/api/auth/logout');
  });

  it('reads the session bootstrap and turns a 401 into null', async () => {
    expect(await loadSessionBootstrap()).toEqual({
      success: true,
      admin: { id: 1, username: 'root' },
      permissions: ['all:all'],
    });

    vi.stubGlobal('fetch', createFakeCmsAdminApi({ session: null }).fetch);
    expect(await loadSessionBootstrap()).toBeNull();
  });
});
