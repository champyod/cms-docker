import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  NO_FLASH_THEME_SCRIPT,
  THEME_CHANGE_EVENT,
  THEME_COOKIE_NAME,
  THEME_PREFERENCES,
  THEME_STORAGE_KEY,
  applyTheme,
  getAppliedPreference,
  getAppliedTheme,
  getSystemPrefersDark,
  isThemePreference,
  persistThemePreference,
  readThemePreference,
  resolveTheme,
  setThemePreference,
  subscribeToTheme,
} from '@/lib/theme';

afterEach(() => {
  vi.unstubAllGlobals();
});

function createFakeClassList(initial: string[] = []) {
  const classes = new Set<string>(initial);
  return {
    classes,
    remove: (...names: string[]) => names.forEach((name) => classes.delete(name)),
    add: (...names: string[]) => names.forEach((name) => classes.add(name)),
    contains: (name: string) => classes.has(name),
  };
}

function createFakeDocument(initialClass: string[] = []) {
  const attributes = new Map<string, string>();
  return {
    attributes,
    document: {
      cookie: '',
      documentElement: {
        classList: createFakeClassList(initialClass),
        setAttribute: (name: string, value: string) => attributes.set(name, value),
        getAttribute: (name: string) => attributes.get(name) ?? null,
      },
      dispatchEvent: () => true,
    },
  };
}

describe('the three states', () => {
  it('names every state, system included', () => {
    expect(THEME_PREFERENCES).toEqual(['light', 'dark', 'system']);
  });

  it('recognises only the three states', () => {
    expect(isThemePreference('system')).toBe(true);
    expect(isThemePreference('blue')).toBe(false);
    expect(isThemePreference(null)).toBe(false);
  });
});

describe('resolveTheme', () => {
  it('returns the stored light preference', () => {
    expect(resolveTheme('light', true)).toBe('light');
  });

  it('returns the stored dark preference', () => {
    expect(resolveTheme('dark', false)).toBe('dark');
  });

  it('follows the OS when the stored preference is system', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
  });

  it('follows the OS when nothing is stored', () => {
    expect(resolveTheme(null, true)).toBe('dark');
    expect(resolveTheme(undefined, false)).toBe('light');
  });

  it('ignores invalid stored values and uses the OS preference', () => {
    expect(resolveTheme('blue', true)).toBe('dark');
    expect(resolveTheme('', false)).toBe('light');
  });
});

describe('getSystemPrefersDark', () => {
  it('reads prefers-color-scheme dark from matchMedia', () => {
    vi.stubGlobal('window', { matchMedia: (query: string) => ({ matches: query.includes('dark') }) });
    expect(getSystemPrefersDark()).toBe(true);
  });

  it('reads prefers-color-scheme light from matchMedia', () => {
    vi.stubGlobal('window', { matchMedia: (query: string) => ({ matches: !query.includes('dark') }) });
    expect(getSystemPrefersDark()).toBe(false);
  });

  it('defaults to dark outside the browser', () => {
    expect(getSystemPrefersDark()).toBe(true);
  });
});

describe('readThemePreference', () => {
  it('prefers the cookie over localStorage', () => {
    vi.stubGlobal('document', { cookie: 'other=1; cms-theme=light; session=x' });
    vi.stubGlobal('window', { localStorage: { getItem: () => 'dark' } });
    expect(readThemePreference()).toBe('light');
  });

  it('reads an explicit system preference from the cookie', () => {
    vi.stubGlobal('document', { cookie: 'cms-theme=system' });
    vi.stubGlobal('window', { localStorage: { getItem: () => 'dark' } });
    expect(readThemePreference()).toBe('system');
  });

  it('falls back to localStorage when no theme cookie exists', () => {
    vi.stubGlobal('document', { cookie: 'other=1' });
    vi.stubGlobal('window', { localStorage: { getItem: () => 'dark' } });
    expect(readThemePreference()).toBe('dark');
  });

  it('returns null when nothing is persisted, so the system default applies', () => {
    vi.stubGlobal('document', { cookie: '' });
    vi.stubGlobal('window', { localStorage: { getItem: () => null } });
    expect(readThemePreference()).toBe(null);
  });
});

describe('persistThemePreference', () => {
  it('writes both localStorage and the cookie, system included', () => {
    const setItem = vi.fn();
    const documentStub = { cookie: '' };
    vi.stubGlobal('window', { localStorage: { setItem } });
    vi.stubGlobal('document', documentStub);

    persistThemePreference('system');

    expect(setItem).toHaveBeenCalledWith(THEME_STORAGE_KEY, 'system');
    expect(documentStub.cookie).toContain(THEME_COOKIE_NAME + '=system');
    expect(documentStub.cookie).toContain('max-age=');
  });

  it('overwrites a previous cookie value', () => {
    const setItem = vi.fn();
    const documentStub = { cookie: THEME_COOKIE_NAME + '=light' };
    vi.stubGlobal('window', { localStorage: { setItem } });
    vi.stubGlobal('document', documentStub);

    persistThemePreference('dark');

    expect(setItem).toHaveBeenCalledWith(THEME_STORAGE_KEY, 'dark');
    expect(documentStub.cookie).toContain(THEME_COOKIE_NAME + '=dark');
  });
});

describe('applyTheme', () => {
  it('swaps the root class and notifies subscribers', () => {
    const classList = createFakeClassList(['dark']);
    const eventTypes: string[] = [];
    vi.stubGlobal('document', {
      documentElement: { classList },
      dispatchEvent: (event: Event) => {
        eventTypes.push(event.type);
        return true;
      },
    });

    applyTheme('light');

    expect(classList.classes.has('light')).toBe(true);
    expect(classList.classes.has('dark')).toBe(false);
    expect(eventTypes).toEqual([THEME_CHANGE_EVENT]);
  });
});

describe('setThemePreference', () => {
  it('stores the preference, marks it on the root, and paints the resolution', () => {
    const { document: documentStub, attributes } = createFakeDocument(['light']);
    vi.stubGlobal('document', documentStub);
    vi.stubGlobal('window', {
      localStorage: { setItem: vi.fn() },
      matchMedia: () => ({ matches: true }),
    });

    setThemePreference('system');

    expect(documentStub.cookie).toContain('cms-theme=system');
    expect(attributes.get('data-theme-preference')).toBe('system');
    expect(documentStub.documentElement.classList.classes.has('dark')).toBe(true);
    expect(documentStub.documentElement.classList.classes.has('light')).toBe(false);
  });

  it('keeps an explicit light choice even when the OS is dark', () => {
    const { document: documentStub, attributes } = createFakeDocument(['dark']);
    vi.stubGlobal('document', documentStub);
    vi.stubGlobal('window', {
      localStorage: { setItem: vi.fn() },
      matchMedia: () => ({ matches: true }),
    });

    setThemePreference('light');

    expect(attributes.get('data-theme-preference')).toBe('light');
    expect(documentStub.documentElement.classList.classes.has('light')).toBe(true);
  });
});

describe('getAppliedTheme and getAppliedPreference', () => {
  it('returns the painted class', () => {
    vi.stubGlobal('document', { documentElement: { classList: createFakeClassList(['dark']), getAttribute: () => 'dark' } });
    expect(getAppliedTheme()).toBe('dark');
  });

  it('returns null before the no-flash script runs', () => {
    vi.stubGlobal('document', { documentElement: { classList: createFakeClassList([]), getAttribute: () => null } });
    expect(getAppliedTheme()).toBe(null);
    expect(getAppliedPreference()).toBe('system');
  });

  it('reads the explicit preference off the root', () => {
    vi.stubGlobal('document', { documentElement: { classList: createFakeClassList(['dark']), getAttribute: () => 'light' } });
    expect(getAppliedPreference()).toBe('light');
  });
});

describe('subscribeToTheme', () => {
  it('adds and removes the change listener', () => {
    const listeners = new Set<unknown>();
    vi.stubGlobal('document', {
      addEventListener: (_type: string, listener: unknown) => listeners.add(listener),
      removeEventListener: (_type: string, listener: unknown) => listeners.delete(listener),
    });

    const onChange = (): void => undefined;
    const unsubscribe = subscribeToTheme(onChange);

    expect(listeners.has(onChange)).toBe(true);

    unsubscribe();

    expect(listeners.has(onChange)).toBe(false);
  });
});

describe('NO_FLASH_THEME_SCRIPT', () => {
  it('checks every persistence layer before paint', () => {
    expect(NO_FLASH_THEME_SCRIPT).toContain(THEME_COOKIE_NAME);
    expect(NO_FLASH_THEME_SCRIPT).toContain(THEME_STORAGE_KEY);
    expect(NO_FLASH_THEME_SCRIPT).toContain('prefers-color-scheme');
    expect(NO_FLASH_THEME_SCRIPT).toContain("c.add(t)");
  });

  it('defaults to system and records the preference it resolved', () => {
    expect(NO_FLASH_THEME_SCRIPT).toContain("p='system'");
    expect(NO_FLASH_THEME_SCRIPT).toContain("setAttribute('data-theme-preference',p)");
  });

  it('is an IIFE so it executes immediately when injected', () => {
    expect(NO_FLASH_THEME_SCRIPT.startsWith('(function()')).toBe(true);
    expect(NO_FLASH_THEME_SCRIPT.endsWith('})();')).toBe(true);
  });
});
