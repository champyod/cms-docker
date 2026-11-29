import { beforeEach, describe, expect, it, vi } from 'vitest';

const discordCalls: { title: string; detail: string }[] = [];
const auditCreate = vi.fn();

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/discord-notifier', () => ({
  logToDiscord: vi.fn(async (title: string, detail: string) => {
    discordCalls.push({ title, detail });
  }),
}));
vi.mock('@/lib/auth', () => ({
  getSession: async () => ({ userId: '2' }),
  getSessionId: async () => 'session-test',
}));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    audit_log: {
      findFirst: async () => ({ entry_hash: null }),
      create: (...args: unknown[]) => auditCreate(...args),
    },
    admins: { findUnique: async () => ({ name: 'Ada', username: 'ada' }) },
    contests: { findUnique: async () => ({ name: 'Midterm' }) },
    announcements: { create: async () => ({ id: 11 }) },
  },
}));
vi.mock('@/lib/permissions', () => ({
  ensurePermission: vi.fn(async () => undefined),
  getPermissions: vi.fn(async () => ({})),
}));
vi.mock('@/lib/field-permissions', () => ({
  stripDisallowedFields: (_table: string, data: Record<string, unknown>) => data,
}));
vi.mock('@/lib/server/acting-admin', () => ({
  NOT_AUTHENTICATED: 'not authenticated',
  resolveActingAdminId: async () => 7,
}));
vi.mock('@/lib/notification-queue', () => ({ publishNotification: vi.fn() }));
vi.mock('@/lib/notification-events', () => ({
  isWebNotify: () => false,
  isDiscordNotify: () => false,
  classifyAuditEventWithNames: () => undefined,
}));

const entry = {
  verb: 'announcement:create',
  entity: 'announcement',
  entityId: '11',
  result: 'success' as const,
};

describe('the audit trail is not silently optional', () => {
  beforeEach(() => {
    discordCalls.length = 0;
    auditCreate.mockReset();
  });

  it('rejects instead of resolving when the row cannot be committed', async () => {
    auditCreate.mockRejectedValue(new Error('audit_log insert refused'));
    const { recordAudit, AuditTrailUnavailableError } = await import('@/lib/audit');

    await expect(recordAudit(entry)).rejects.toBeInstanceOf(AuditTrailUnavailableError);
    expect(discordCalls.map((call) => call.title)).toContain('Audit log write failed');
  });

  it('still resolves when the row commits', async () => {
    auditCreate.mockResolvedValue({ id: BigInt(7), timestamp: new Date(0) });
    const { recordAudit } = await import('@/lib/audit');

    await expect(recordAudit(entry)).resolves.toBeUndefined();
  });

  it('makes the caller report failure when its write landed but the trail did not', async () => {
    auditCreate.mockRejectedValue(new Error('audit_log insert refused'));
    const { createAnnouncement } = await import('@/app/actions/announcements');

    const result = await createAnnouncement(5, { subject: 's', text: 't' });

    expect(result.success).toBe(false);
    if (result.success) throw new Error('unreachable');
    expect(result.error).toContain('audit trail could not be written');
    expect(result.error).toContain('may already have been applied');
  });

  it('lets the caller succeed when the trail commits', async () => {
    auditCreate.mockResolvedValue({ id: BigInt(8), timestamp: new Date(0) });
    const { createAnnouncement } = await import('@/app/actions/announcements');

    await expect(createAnnouncement(5, { subject: 's', text: 't' })).resolves.toEqual({ success: true });
  });
});
