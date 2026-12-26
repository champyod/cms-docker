import type {
  AdminAccessOverride,
  AdminRow,
  CaptchaState,
  GroupListRow,
  GroupWithPermissions,
} from '@/lib/api/contracts';
import type { OverrideEffect } from '@/lib/permission-engine';

export interface FakeAdminSeed {
  id: number;
  username: string;
  name: string;
  enabled: boolean;
  last_login_at: string | null;
  groupIds: number[];
  overrides: AdminAccessOverride[];
}

export interface FakeGroupSeed {
  id: number;
  name: string;
  description: string | null;
  is_seeded: boolean;
  permissionKeys: string[];
}

export interface FakeApiCall {
  method: string;
  path: string;
  search: string;
  body: unknown;
  headers: Record<string, string>;
}

export interface FakeCmsApiOptions {
  admins?: FakeAdminSeed[];
  groups?: FakeGroupSeed[];
  session?: { adminId: number; permissions: string[] } | null;
  captcha?: Partial<CaptchaState>;
  password?: string;
}

export interface FakeCmsApi {
  readonly fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
  readonly admins: FakeAdminSeed[];
  readonly groups: FakeGroupSeed[];
  readonly calls: FakeApiCall[];
}

const DEFAULT_CAPTCHA: CaptchaState = {
  success: true,
  required: false,
  enabled: false,
  provider: 'turnstile',
  siteKey: '',
  threshold: 3,
  banThreshold: 5,
};

const DEFAULT_ADMINS: FakeAdminSeed[] = [
  {
    id: 1,
    username: 'root',
    name: 'Root Admin',
    enabled: true,
    last_login_at: '2026-12-24T10:00:00.000Z',
    groupIds: [1],
    overrides: [],
  },
  {
    id: 2,
    username: 'ada',
    name: 'Ada Lovelace',
    enabled: false,
    last_login_at: null,
    groupIds: [],
    overrides: [{ permissionKey: 'ranking:read', effect: 'allow', reason: 'Committee observer' }],
  },
];

const DEFAULT_GROUPS: FakeGroupSeed[] = [
  { id: 1, name: 'Superadmin', description: 'Full access', is_seeded: true, permissionKeys: ['all:all'] },
  { id: 2, name: 'Read only', description: null, is_seeded: false, permissionKeys: ['admin:read'] },
];

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function sortedByName<T extends { name: string }>(items: T[], search: URLSearchParams): T[] {
  const direction = search.get('dir') === 'desc' ? -1 : 1;
  return [...items].sort((left, right) => left.name.localeCompare(right.name) * direction);
}

function adminRow(admin: FakeAdminSeed): AdminRow {
  return {
    id: admin.id,
    username: admin.username,
    name: admin.name,
    enabled: admin.enabled,
    last_login_at: admin.last_login_at,
  };
}

type Handler = (context: {
  method: string;
  parts: string[];
  search: URLSearchParams;
  body: Record<string, unknown>;
}) => Response | null;

export function createFakeCmsAdminApi(options: FakeCmsApiOptions = {}): FakeCmsApi {
  const admins = (options.admins ?? DEFAULT_ADMINS).map((admin) => ({ ...admin, groupIds: [...admin.groupIds], overrides: [...admin.overrides] }));
  const groups = (options.groups ?? DEFAULT_GROUPS).map((group) => ({ ...group, permissionKeys: [...group.permissionKeys] }));
  const calls: FakeApiCall[] = [];
  const captcha: CaptchaState = { ...DEFAULT_CAPTCHA, ...options.captcha };
  const password = options.password ?? 'secret';
  let nextId = 100;

  function findAdmin(id: number): FakeAdminSeed | undefined {
    return admins.find((admin) => admin.id === id);
  }

  function findGroup(id: number): FakeGroupSeed | undefined {
    return groups.find((group) => group.id === id);
  }

  function accessOf(admin: FakeAdminSeed): { groups: Array<{ id: number; name: string }>; overrides: AdminAccessOverride[] } {
    return {
      groups: admin.groupIds
        .map((id) => findGroup(id))
        .filter((group): group is FakeGroupSeed => group !== undefined)
        .map((group) => ({ id: group.id, name: group.name })),
      overrides: admin.overrides,
    };
  }

  function adminRoutes(method: string, parts: string[], search: URLSearchParams, body: Record<string, unknown>): Response | null {
    if (parts[1] !== 'admins') return null;
    if (parts.length === 2 && method === 'GET') {
      const query = new URLSearchParams(search);
      const adminsSorted = sortedByName(
        admins.map((admin) => ({ ...adminRow(admin), name: adminRow(admin).name })),
        query,
      );
      return json({ success: true, admins: adminsSorted });
    }
    if (parts.length === 2 && method === 'POST') {
      if (admins.some((admin) => admin.username === String(body.username))) {
        return json({ success: false, error: 'Admin username already exists' }, 409);
      }
      const created: FakeAdminSeed = {
        id: nextId++,
        username: String(body.username),
        name: String(body.name),
        enabled: true,
        last_login_at: null,
        groupIds: Array.isArray(body.groupIds) ? (body.groupIds as number[]) : [],
        overrides: Array.isArray(body.overrides) ? (body.overrides as AdminAccessOverride[]) : [],
      };
      admins.push(created);
      return json({ success: true, adminId: created.id });
    }
    if (parts.length === 3 && parts[2] === 'access-summary' && method === 'GET') {
      return json({
        success: true,
        summaries: admins.map((admin) => ({
          adminId: admin.id,
          groupNames: accessOf(admin).groups.map((group) => group.name),
          overrideCount: admin.overrides.length,
        })),
      });
    }
    const id = Number(parts[2]);
    const admin = Number.isInteger(id) ? findAdmin(id) : undefined;
    if (!admin) return json({ success: false, error: 'Admin not found' }, 404);
    if (parts.length === 3 && method === 'PUT') {
      if (typeof body.name === 'string' && body.name !== '') admin.name = body.name;
      if (typeof body.enabled === 'boolean') admin.enabled = body.enabled;
      if (Array.isArray(body.groupIds)) admin.groupIds = body.groupIds as number[];
      if (Array.isArray(body.overrides)) admin.overrides = body.overrides as AdminAccessOverride[];
      return json({ success: true });
    }
    if (parts.length === 3 && method === 'DELETE') {
      admins.splice(admins.indexOf(admin), 1);
      return json({ success: true });
    }
    if (parts.length === 4 && parts[3] === 'password-reveal' && method === 'POST') {
      return json({ success: true, kind: 'bcrypt' });
    }
    if (parts.length === 4 && parts[3] === 'access' && method === 'GET') {
      return json({ success: true, access: accessOf(admin) });
    }
    if (parts.length === 4 && parts[3] === 'groups' && method === 'PUT') {
      admin.groupIds = Array.isArray(body.groupIds) ? (body.groupIds as number[]) : [];
      return json({ success: true, adminId: admin.id });
    }
    if (parts.length === 4 && parts[3] === 'overrides') {
      const permissionKey = String(method === 'DELETE' ? search.get('permissionKey') : body.permissionKey);
      if (method === 'PUT') {
        const effect: OverrideEffect = body.effect === 'deny' ? 'deny' : 'allow';
        admin.overrides = [
          ...admin.overrides.filter((override) => override.permissionKey !== permissionKey),
          { permissionKey, effect, reason: typeof body.reason === 'string' ? body.reason : null },
        ];
      }
      if (method === 'DELETE') {
        admin.overrides = admin.overrides.filter((override) => override.permissionKey !== permissionKey);
      }
      return json({ success: true, adminId: admin.id, permissionKey });
    }
    return json({ success: false, error: 'Admin route not found' }, 404);
  }

  function groupRoutes(method: string, parts: string[], search: URLSearchParams, body: Record<string, unknown>): Response | null {
    if (parts[1] === 'groups') {
      if (parts.length === 2 && method === 'GET') {
        const rows: GroupListRow[] = sortedByName(groups, search).map((group) => ({
          id: group.id,
          name: group.name,
          description: group.description,
          is_seeded: group.is_seeded,
          permissionCount: group.permissionKeys.length,
        }));
        return json({ success: true, groups: rows });
      }
      if (parts.length === 2 && method === 'POST') {
        const created: FakeGroupSeed = {
          id: nextId++,
          name: String(body.name),
          description: typeof body.description === 'string' && body.description !== '' ? body.description : null,
          is_seeded: false,
          permissionKeys: Array.isArray(body.permissionKeys) ? (body.permissionKeys as string[]) : [],
        };
        groups.push(created);
        return json({ success: true, id: created.id });
      }
      const id = Number(parts[2]);
      const group = Number.isInteger(id) ? findGroup(id) : undefined;
      if (!group) return json({ success: false, error: 'Group not found' }, 404);
      if (parts.length === 3 && method === 'PUT') {
        group.name = String(body.name);
        group.description = typeof body.description === 'string' && body.description !== '' ? body.description : null;
        group.permissionKeys = Array.isArray(body.permissionKeys) ? (body.permissionKeys as string[]) : [];
        return json({ success: true, id: group.id });
      }
      if (parts.length === 3 && method === 'DELETE') {
        groups.splice(groups.indexOf(group), 1);
        for (const admin of admins) admin.groupIds = admin.groupIds.filter((groupId) => groupId !== group.id);
        return json({ success: true, id: group.id });
      }
    }
    if (parts[1] === 'access' && parts[2] === 'groups' && method === 'GET') {
      const rows: GroupWithPermissions[] = sortedByName(groups, search).map((group) => ({
        id: group.id,
        name: group.name,
        description: group.description,
        is_seeded: group.is_seeded,
        permissionKeys: group.permissionKeys,
      }));
      return json({ success: true, groups: rows });
    }
    return null;
  }

  function authRoutes(method: string, parts: string[], body: Record<string, unknown>): Response | null {
    if (parts[1] !== 'auth') return null;
    if (parts[2] === 'session' && method === 'GET') {
      if (options.session === null) return json({ code: 'session_expired', redirect: '/login' }, 401);
      const session = options.session ?? { adminId: 1, permissions: ['all:all'] };
      const admin = findAdmin(session.adminId);
      if (!admin) return json({ code: 'session_expired', redirect: '/login' }, 401);
      return json({ success: true, admin: { id: admin.id, username: admin.username }, permissions: session.permissions });
    }
    if (parts[2] === 'captcha-state' && method === 'GET') return json(captcha);
    if (parts[2] === 'login' && method === 'POST') {
      const admin = admins.find((candidate) => candidate.username === String(body.username));
      if (!admin || !admin.enabled || String(body.password) !== password) {
        return json({ success: false, error: 'Invalid credentials' }, 401);
      }
      return json({ success: true, admin: { id: admin.id, username: admin.username } });
    }
    if (parts[2] === 'logout' && method === 'POST') return json({ success: true });
    return json({ success: false, error: 'Auth route not found' }, 404);
  }

  async function fetchFake(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const parsed = new URL(url, 'http://panel.test');
    const method = (init?.method ?? 'GET').toUpperCase();
    const parts = parsed.pathname.split('/').filter((segment) => segment !== '');
    const body: Record<string, unknown> =
      typeof init?.body === 'string' && init.body !== '' ? (JSON.parse(init.body) as Record<string, unknown>) : {};
    const headers: Record<string, string> = {};
    if (init?.headers !== undefined) {
      for (const [name, value] of Object.entries(init.headers as Record<string, string>)) headers[name] = value;
    }
    calls.push({ method, path: parsed.pathname, search: parsed.search, body, headers });

    const handler: Handler = ({ method: callMethod, parts: callParts, search, body: callBody }) =>
      authRoutes(callMethod, callParts, callBody) ??
      adminRoutes(callMethod, callParts, search, callBody) ??
      groupRoutes(callMethod, callParts, search, callBody);
    return handler({ method, parts, search: parsed.searchParams, body }) ?? json({ success: false, error: 'Not found' }, 404);
  }

  return { fetch: fetchFake, admins, groups, calls };
}
