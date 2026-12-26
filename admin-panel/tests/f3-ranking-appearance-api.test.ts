import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { saveRankingCredits, updateRankingAppearance } from '@/lib/api/ranking';
import { loadRankingAppearance } from '@/lib/api/server/ranking';

vi.mock('next/headers', () => ({
  cookies: async () => ({ getAll: () => [{ name: 'session', value: 'ranking-cookie' }] }),
  headers: async () => new Headers({ 'x-request-id': 'req-ranking', 'x-locale': 'en' }),
}));

const FIELDS = {
  title: 'Autumn Open',
  subtitle: '2026',
  organisation: 'MWIT',
  displayName: 'Autumn',
  accessMode: 'public' as const,
  showIdColumn: false,
  anonymous: false,
  footerText: '',
  creditsText: '',
  theme: '',
  scoreFormat: '',
  perspectives: '',
};

const APPEARANCE = { ...FIELDS, credits: '[]' };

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

describe('the ranking appearance and credits API calls', () => {
  it('loads the appearance through the SSR loader with the forwarded cookie', async () => {
    fetchStub.mockResolvedValue(reply({ success: true, ...APPEARANCE }));

    expect(await loadRankingAppearance()).toEqual(APPEARANCE);
    const [url, init] = fetchStub.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://cms-admin-api:8889/api/ranking/appearance');
    expect((init.headers as Record<string, string>).Cookie).toBe('session=ranking-cookie');
    expect((init.headers as Record<string, string>)['X-Request-Id']).toBe('req-ranking');
  });

  it('throws loudly when the appearance payload breaks the contract', async () => {
    fetchStub.mockResolvedValue(reply({ success: true, ...APPEARANCE, accessMode: 'private' }));
    await expect(loadRankingAppearance()).rejects.toThrow(/did not match its contract/);
  });

  it('saves the appearance fields and maps a refusal', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, appearance: APPEARANCE }))
      .mockResolvedValueOnce(reply({ success: false, error: 'the perspective config must be valid JSON' }, 400));

    expect(await updateRankingAppearance(FIELDS)).toEqual({ success: true, appearance: APPEARANCE });
    expect(fetchStub.mock.calls[0][0]).toBe('/api/ranking/appearance');
    expect((fetchStub.mock.calls[0][1] as RequestInit).method).toBe('PUT');
    expect(JSON.parse(String((fetchStub.mock.calls[0][1] as RequestInit).body))).toEqual(FIELDS);

    expect(await updateRankingAppearance(FIELDS)).toEqual({
      success: false,
      error: 'the perspective config must be valid JSON',
    });
  });

  it('saves the credit list as a string and maps a refusal', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true }))
      .mockResolvedValueOnce(reply({ success: false, error: 'every credit entry needs a name' }, 400));

    expect(await saveRankingCredits('[{"name":"Ada"}]')).toEqual({ success: true });
    expect(fetchStub.mock.calls[0][0]).toBe('/api/ranking/credits/save');
    expect((fetchStub.mock.calls[0][1] as RequestInit).method).toBe('POST');
    expect(JSON.parse(String((fetchStub.mock.calls[0][1] as RequestInit).body))).toEqual({
      credits: '[{"name":"Ada"}]',
    });

    expect(await saveRankingCredits('[]')).toEqual({
      success: false,
      error: 'every credit entry needs a name',
    });
  });
});
