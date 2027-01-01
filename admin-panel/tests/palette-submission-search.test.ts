import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { buildEntitySearchers, runEntitySearch } from '@/components/palette/entity-searchers';
import { buildNavVisibility } from '@/components/palette/palette-data';
import { searchAll } from '@/lib/api/search';

const EMPTY_SEARCH = {
  users: [],
  tasks: [],
  contests: [],
  admins: [],
  submissions: [],
  truncated: false,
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

function paletteVisibility(permissionKeys: readonly string[]) {
  return buildNavVisibility(permissionKeys);
}

describe('palette submission family search', () => {
  it('returns submission-family hits and keeps the API hit over the numeric fallback once', async () => {
    fetchStub.mockResolvedValue(
      reply({
        success: true,
        ...EMPTY_SEARCH,
        submissions: [{ id: 42, task_name: 'Sum', username: 'ada', verdict: 'AC' }],
      }),
    );
    const searchers = buildEntitySearchers(paletteVisibility(['submission:list']), 'en');

    const hits = await runEntitySearch(searchers, '42', new AbortController().signal);

    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ label: '#42 · Sum', detail: 'ada · AC' });
    expect(hits[0]?.path).toBe('/en/evaluation/submissions/42/summary');
    expect(fetchStub).toHaveBeenCalledTimes(1);
    expect(String(fetchStub.mock.calls[0]?.[0])).toBe('/api/search?q=42');
  });

  it('returns text submission hits for a non-numeric query', async () => {
    fetchStub.mockResolvedValue(
      reply({
        success: true,
        ...EMPTY_SEARCH,
        submissions: [{ id: 7, task_name: 'Graph', username: 'ada', verdict: null }],
      }),
    );
    const searchers = buildEntitySearchers(paletteVisibility(['submission:read']), 'en');

    const hits = await runEntitySearch(searchers, 'ada', new AbortController().signal);

    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ label: '#7 · Graph', detail: 'ada' });
  });

  it('searches only when submission visibility is granted, not on contest:list alone', async () => {
    fetchStub.mockResolvedValue(reply({ success: true, ...EMPTY_SEARCH }));

    const searchers = buildEntitySearchers(paletteVisibility(['contest:list']), 'en');
    await runEntitySearch(searchers, 'ada', new AbortController().signal);

    const urls = fetchStub.mock.calls.map((call) => String(call[0]));
    expect(urls.some((url) => url.startsWith('/api/search'))).toBe(false);
  });

  it('forwards the caller AbortSignal to the request and rejects when aborted', async () => {
    fetchStub.mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    );
    const controller = new AbortController();

    const pending = searchAll('ada', { signal: controller.signal });
    await new Promise((resolve) => setTimeout(resolve, 0));
    controller.abort();

    await expect(pending).rejects.toThrow('aborted');
    expect(fetchStub).toHaveBeenCalledTimes(1);
  });
});
