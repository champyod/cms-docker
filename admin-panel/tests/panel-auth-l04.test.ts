import { describe, expect, it, vi } from 'vitest';

import { DEFAULT_LOCALE, SUPPORTED_LOCALES, type Locale } from '@/lib/locales';

/**
 * A login redirect must be built from a locale the application serves.
 *
 * The authenticated layout reads `[locale]` straight off the path, and Next renders the layout for
 * any unmatched path before the proxy can answer, so the segment a stranger types reaches this code:
 * `GET /robots.txt` redirected to `/robots.txt/auth/login`, a target no route resolves. The
 * regression below is the redirect itself, so it fails on a layout that interpolates the segment.
 */

class RedirectSignal extends Error {
  constructor(readonly target: string) {
    super(`redirect: ${target}`);
  }
}

interface SessionFixture {
  readonly userId: string;
  readonly username: string;
}

const NO_SESSION = null;

async function redirectTargetFor(
  locale: string,
  session: SessionFixture | null,
  options: { readonly expired?: boolean } = {},
): Promise<string> {
  vi.resetModules();
  vi.doMock('next/navigation', () => ({
    redirect: (target: string) => {
      throw new RedirectSignal(target);
    },
  }));
  vi.doMock('@/lib/api/server/auth', () => ({
    loadSessionBootstrap: async () =>
      session === null || options.expired === true
        ? null
        : {
            success: true,
            admin: { id: Number(session.userId), username: session.username },
            permissions: [],
          },
  }));
  vi.doMock('@/i18n', () => ({ getDictionary: async () => ({}) }));
  vi.doMock('next/headers', () => ({
    cookies: async () => ({ get: () => undefined }),
  }));
  // The shell's components are not the subject and each pulls a browser-only chain the node
  // environment cannot load; the redirect happens before any of them renders.
  for (const path of [
    '@/components/layout/Sidebar',
    '@/components/layout/MobileNav',
    '@/components/layout/Header',
    '@/components/core/PageBackground',
    '@/components/core/Layout',
    '@/components/layout/ShortcutOverlay',
    '@/components/layout/ScrollReset',
    '@/components/providers/DeployContestProvider',
    '@/components/providers/DictionaryProvider',
    '@/components/providers/ConfirmProvider',
    '@/lib/live/notifications',
  ]) {
    vi.doMock(path, () => ({
      [path.split('/').pop() as string]: () => null,
      SIDEBAR_STORAGE_KEY: 'sidebar',
      MAIN_SCROLL_CONTAINER_ID: 'main',
      ScrollReset: () => null,
      Stack: () => null,
    }));
  }

  const { default: AuthenticatedLayout } = await import('@/app/[locale]/(authenticated)/layout');
  try {
    await AuthenticatedLayout({
      children: null,
      params: Promise.resolve({ locale }),
    });
  } catch (error) {
    if (error instanceof RedirectSignal) return error.target;
    throw error;
  }
  throw new Error('the authenticated layout returned without redirecting');
}

describe('authenticated layout login redirect', () => {
  it.each(SUPPORTED_LOCALES)('keeps the served locale %s', async (locale: Locale) => {
    await expect(redirectTargetFor(locale, NO_SESSION)).resolves.toBe(`/${locale}/auth/login`);
  });

  it.each(['robots.txt', 'package.json', 'openapi.json', 'api', 'fr', 'EN', ''])(
    'falls back to the default locale for the unserved segment %j',
    async (segment) => {
      const target = await redirectTargetFor(segment, NO_SESSION);

      expect(target).toBe(`/${DEFAULT_LOCALE}/auth/login`);
      if (segment !== '') {
        expect(target).not.toContain(segment);
      }
    },
  );

  it('never emits a login target appended to the requested path', async () => {
    const target = await redirectTargetFor('robots.txt', NO_SESSION);

    expect(target.startsWith('/')).toBe(true);
    expect(target).not.toMatch(/^\/\/|^https?:/);
    expect(target.endsWith('/auth/login')).toBe(true);
    expect(target.split('/').filter(Boolean)).toEqual([DEFAULT_LOCALE, 'auth', 'login']);
  });

  it('applies the same rule to the expired-session redirect', async () => {
    const target = await redirectTargetFor('sitemap.xml', { userId: '7', username: 'ada' }, { expired: true });

    expect(target).toBe(`/${DEFAULT_LOCALE}/auth/login`);
  });
});
