import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import en from '@/dictionaries/en.json';
import th from '@/dictionaries/th.json';
import DashboardPage from '@/app/[locale]/(authenticated)/page';
import ContestsPage from '@/app/[locale]/(authenticated)/contests/page';
import TasksPage from '@/app/[locale]/(authenticated)/tasks/page';
import { getContests } from '@/app/actions/contests';
import { getTasks } from '@/app/actions/tasks';
import { getServiceStatus } from '@/app/actions/services';
import { prisma } from '@/lib/prisma';
import { checkPermission } from '@/lib/permissions';

vi.mock('next/navigation', () => ({
  notFound: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
  redirect: vi.fn(() => {
    throw new Error('NEXT_REDIRECT');
  }),
  // The list search reads and writes the address bar, so the list pages cannot render without it.
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/en/tasks',
}));

vi.mock('@/i18n', () => ({
  getDictionary: vi.fn(async (locale: string) => (locale === 'th' ? th : en)),
}));

vi.mock('@/lib/permissions', () => ({
  checkPermission: vi.fn(async () => true),
  getPermissions: vi.fn(async () => new Set(['contest:list', 'task:list', 'user:read'])),
}));

// Why: the dashboard authorizes through the route registry, which is server-only. This suite is
// about what each page renders on the shared surface, so it hands back a permitted set.
vi.mock('@/lib/navigation/page-authorization', () => ({
  authorizeRoutePage: vi.fn(async () => new Set(['service:read', 'service:list'])),
}));

// Why: the reads are server-only modules (they import the database). This suite asserts what the
// dashboard renders, so it supplies the numbers the page would have measured.
vi.mock('@/lib/dashboard-reads', () => ({
  getStats: vi.fn(async () => ({
    usersCount: 3,
    contestsCount: 2,
    activeContestsCount: 1,
    submissionsCount: 5,
    pendingSubmissions: 4,
    activeContesters: 1,
  })),
  getDailySubmissionCounts: vi.fn(async () => [
    { label: '26', value: 4 },
    { label: '27', value: 5 },
  ]),
  getRecentActivity: vi.fn(async () => []),
}));

vi.mock('@/lib/dashboard-extras', () => ({
  readBackupSummary: vi.fn(async () => ({ lastStartedAt: null, lastStatus: null, nextRunAt: null })),
  readContestSummary: vi.fn(async () => ({ active: 1, closingToday: 0, nextStopAt: null })),
  readPendingSummary: vi.fn(async () => ({ count: 4, oldestAt: null })),
  readProductSummary: vi.fn(async () => ({ tasks: 2, datasets: 1, testcases: 3, teams: 1 })),
}));

vi.mock('@/app/actions/monitor', () => ({
  getMonitorTargets: vi.fn(async () => ({ success: true, data: [] })),
}));
vi.mock('@/app/actions/securityBlocks', () => ({
  readBannedAddresses: vi.fn(async () => ({ bans: [], jailNames: [], agentStateUpdatedAt: null, agentReported: true })),
  readLoginLockouts: vi.fn(async () => []),
}));

vi.mock('@/app/actions/contests', () => ({ getContests: vi.fn() }));
vi.mock('@/app/actions/tasks', () => ({ getTasks: vi.fn() }));
vi.mock('@/app/actions/services', () => ({ getServiceStatus: vi.fn() }));

vi.mock('@/components/contests/ContestList', () => ({ ContestList: vi.fn(() => null) }));
vi.mock('@/components/tasks/TaskList', () => ({ TaskList: vi.fn(() => null) }));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    users: { count: vi.fn(async () => 3) },
    contests: { count: vi.fn(async () => 2) },
    submissions: { count: vi.fn(async () => 5), findMany: vi.fn(async () => []) },
    participations: { count: vi.fn(async () => 1) },
    // The day series reads buckets straight from the table, so the mock answers with no rows.
    $queryRaw: vi.fn(async () => []),
  },
}));

const LOCALES = ['en', 'th'] as const;

function headerOf(html: string): string {
  return html.slice(html.indexOf('data-testid="surface-header"'));
}

async function renderContests(locale: string): Promise<string> {
  vi.mocked(getContests).mockResolvedValue({ contests: [], totalPages: 1 } as never);
  const element = await ContestsPage({
    params: Promise.resolve({ locale }),
    searchParams: Promise.resolve({ page: '1', search: '' }),
  });
  return renderToStaticMarkup(element);
}

async function renderTasks(locale: string): Promise<string> {
  vi.mocked(getTasks).mockResolvedValue({ tasks: [], totalPages: 1 } as never);
  const element = await TasksPage({
    params: Promise.resolve({ locale }),
    searchParams: Promise.resolve({ page: '1', search: '' }),
  });
  return renderToStaticMarkup(element);
}

async function renderDashboard(locale: string): Promise<string> {
  vi.mocked(getServiceStatus).mockResolvedValue({
    status: 'ok',
    running: 3,
    total: 3,
  } as never);
  const element = await DashboardPage({ params: Promise.resolve({ locale }) });
  return renderToStaticMarkup(element);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(checkPermission).mockResolvedValue(true);
});

describe('direct page surfaces', () => {
  it.each(LOCALES)('renders the contests list on the shared surface in %s', async (locale) => {
    const dict = locale === 'th' ? th : en;
    const header = headerOf(await renderContests(locale));

    expect(header).toContain('data-testid="surface-header"');
    expect(header).toContain(dict.contests.title);
    // Topic 13: one title, no subtitle, so the dictionary's subtitle must not reach the header.
    expect(header).not.toContain(dict.contests.subtitle);
  });

  it.each(LOCALES)('renders the tasks list on the shared surface in %s', async (locale) => {
    const dict = locale === 'th' ? th : en;
    const header = headerOf(await renderTasks(locale));

    expect(header).toContain('data-testid="surface-header"');
    expect(header).toContain(dict.tasks.title);
    expect(header).not.toContain(dict.tasks.subtitle);
  });

  it.each(LOCALES)('renders the dashboard on the shared surface in %s', async (locale) => {
    const dict = locale === 'th' ? th : en;
    const header = headerOf(await renderDashboard(locale));

    expect(header).toContain('data-testid="surface-header"');
    expect(header).toContain(dict.dashboard.welcome);
    // The header is one title: a subtitle would restate what the page already shows.
    expect(header).not.toContain(dict.dashboard.description);
  });

  it('gives the contests list the Dashboard crumb without repeating the page', async () => {
    const nav = await renderContests('en');
    const trail = nav.slice(nav.indexOf('<nav'), nav.indexOf('</nav>'));

    expect(trail).toContain('href="/en"');
    expect(trail).toContain('Dashboard');
    expect(trail).not.toContain(en.contests.title);
  });

  it('gives the dashboard no crumb, because its own name is the only one it could show', async () => {
    const html = await renderDashboard('en');

    expect(html).not.toContain('aria-label="Breadcrumb"');
  });
});

describe('direct page concealment', () => {
  it('conceals the contests list from a reader without contest:list', async () => {
    vi.mocked(checkPermission).mockResolvedValue(false);

    await expect(
      ContestsPage({
        params: Promise.resolve({ locale: 'en' }),
        searchParams: Promise.resolve({ page: '1', search: '' }),
      }),
    ).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('conceals the tasks list from a reader without task:list', async () => {
    vi.mocked(checkPermission).mockResolvedValue(false);

    await expect(
      TasksPage({
        params: Promise.resolve({ locale: 'en' }),
        searchParams: Promise.resolve({ page: '1', search: '' }),
      }),
    ).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('renders the dashboard for a reader without all:all', async () => {
    // Home is open to every signed-in admin, so concealing it put a 404 on the default destination.
    vi.mocked(checkPermission).mockResolvedValue(false);

    const element = await DashboardPage({ params: Promise.resolve({ locale: 'en' }) });

    expect(element).toBeTruthy();
  });

  it('reads no contest row for a concealed reader', async () => {
    vi.mocked(checkPermission).mockResolvedValue(false);

    await expect(
      ContestsPage({
        params: Promise.resolve({ locale: 'en' }),
        searchParams: Promise.resolve({ page: '1', search: '' }),
      }),
    ).rejects.toThrow('NEXT_NOT_FOUND');
    expect(getContests).not.toHaveBeenCalled();
    expect(prisma.users.count).not.toHaveBeenCalled();
  });
});

describe('direct page copy parity', () => {
  it('resolves every direct page title and description in both locales', () => {
    for (const dict of [en, th]) {
      for (const text of [
        dict.dashboard.welcome,
        dict.contests.title,
        dict.contests.subtitle,
        dict.tasks.title,
        dict.tasks.subtitle,
      ]) {
        expect(text.trim()).not.toBe('');
      }
    }
  });
});
