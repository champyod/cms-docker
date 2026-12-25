import type { ContestListRow } from '@/lib/api/contracts';

export interface FakeContestSeed {
  id: number;
  name: string;
  description?: string;
  is_active: boolean;
  start: string;
  stop: string;
  timezone: string | null;
  contest_tasks?: number;
  participations?: number;
}

export interface FakeContestCall {
  method: string;
  path: string;
  search: string;
  headers: Record<string, string>;
}

export interface FakeContestApi {
  readonly fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
  readonly calls: FakeContestCall[];
}

const PAGE_SIZE = 20;

const DEFAULT_CONTESTS: FakeContestSeed[] = [
  {
    id: 4,
    name: 'Autumn Open',
    is_active: true,
    start: '2026-09-01T10:00:00.000Z',
    stop: '2026-09-02T10:00:00.000Z',
    timezone: 'Asia/Bangkok',
    contest_tasks: 4,
    participations: 12,
  },
  {
    id: 5,
    name: 'Spring Sprint',
    is_active: false,
    start: '2026-03-01T10:00:00.000Z',
    stop: '2026-03-02T10:00:00.000Z',
    timezone: null,
    contest_tasks: 3,
    participations: 8,
  },
];

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function rowOf(contest: FakeContestSeed): ContestListRow {
  return {
    id: contest.id,
    name: contest.name,
    is_active: contest.is_active,
    start: contest.start,
    stop: contest.stop,
    timezone: contest.timezone,
    _count: {
      contest_tasks: contest.contest_tasks ?? 0,
      participations: contest.participations ?? 0,
    },
  };
}

function sorted(rows: ContestListRow[], search: URLSearchParams): ContestListRow[] {
  const sort = search.get('sort');
  const direction = search.get('dir') === 'desc' ? -1 : 1;
  if (sort === null || sort === '') return rows;
  return [...rows].sort((left, right) => {
    if (sort === 'name') return left.name.localeCompare(right.name) * direction;
    if (sort === 'start') return left.start.localeCompare(right.start) * direction;
    if (sort === 'stop') return left.stop.localeCompare(right.stop) * direction;
    if (sort === 'id') return (left.id - right.id) * direction;
    return 0;
  });
}

export function createFakeCmsContestsApi(options: { contests?: FakeContestSeed[] } = {}): FakeContestApi {
  const contests = options.contests ?? DEFAULT_CONTESTS;
  const calls: FakeContestCall[] = [];

  async function fetchFake(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const parsed = new URL(url, 'http://panel.test');
    const method = (init?.method ?? 'GET').toUpperCase();
    const headers: Record<string, string> = {};
    if (init?.headers !== undefined) {
      for (const [name, value] of Object.entries(init.headers as Record<string, string>)) headers[name] = value;
    }
    calls.push({ method, path: parsed.pathname, search: parsed.search, headers });

    if (method === 'GET' && parsed.pathname === '/api/contests') {
      const search = parsed.searchParams;
      const term = (search.get('search') ?? '').trim().toLowerCase();
      const filtered = contests.filter(
        (contest) =>
          term === '' ||
          contest.name.toLowerCase().includes(term) ||
          (contest.description ?? '').toLowerCase().includes(term),
      );
      const ordered = sorted(filtered.map(rowOf), search);
      const page = Math.max(1, Number.parseInt(search.get('page') ?? '1', 10) || 1);
      const perPage = Math.max(1, Number.parseInt(search.get('perPage') ?? String(PAGE_SIZE), 10) || PAGE_SIZE);
      return json({
        success: true,
        contests: ordered.slice((page - 1) * perPage, page * perPage),
        totalPages: Math.max(1, Math.ceil(ordered.length / perPage)),
        total: ordered.length,
      });
    }
    return json({ success: false, error: 'Not found' }, 404);
  }

  return { fetch: fetchFake, calls };
}
