import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_DISPLAY,
  DISPLAY_CHANGE_EVENT,
  NO_FLASH_DISPLAY_SCRIPT,
  TEXT_SIZE_COOKIE_NAME,
  TEXT_SIZE_STORAGE_KEY,
  applyDisplay,
  getAppliedDisplay,
  persistDisplay,
  readStoredDisplay,
  resolveDisplay,
  subscribeToDisplay,
} from '@/lib/display-density';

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

describe('resolveDisplay', () => {
  it('keeps a valid stored text size', () => {
    expect(resolveDisplay({ textSize: 'large' })).toEqual({ textSize: 'large' });
  });

  it('falls back to defaults for missing or invalid values', () => {
    expect(resolveDisplay({})).toEqual(DEFAULT_DISPLAY);
    expect(resolveDisplay({ textSize: 'huge' as never })).toEqual(DEFAULT_DISPLAY);
  });

  it('has one density only: no compact preference exists', () => {
    expect(DEFAULT_DISPLAY).toEqual({ textSize: 'medium' });
    expect(Object.keys(DEFAULT_DISPLAY)).toEqual(['textSize']);
  });
});

describe('readStoredDisplay', () => {
  it('prefers the cookie over localStorage', () => {
    vi.stubGlobal('document', { cookie: `${TEXT_SIZE_COOKIE_NAME}=large` });
    vi.stubGlobal('window', { localStorage: { getItem: () => 'small' } });
    expect(readStoredDisplay()).toEqual({ textSize: 'large' });
  });

  it('falls back to localStorage when no cookie exists', () => {
    vi.stubGlobal('document', { cookie: '' });
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => (key === TEXT_SIZE_STORAGE_KEY ? 'small' : null),
      },
    });
    expect(readStoredDisplay()).toEqual({ textSize: 'small' });
  });
});

describe('applyDisplay', () => {
  it('swaps root classes and notifies subscribers', () => {
    const classList = createFakeClassList(['text-size-large']);
    const eventTypes: string[] = [];
    vi.stubGlobal('document', {
      documentElement: { classList },
      dispatchEvent: (event: Event) => {
        eventTypes.push(event.type);
        return true;
      },
    });

    applyDisplay({ textSize: 'small' });

    expect(classList.classes.has('text-size-small')).toBe(true);
    expect(classList.classes.has('text-size-large')).toBe(false);
    expect(eventTypes).toEqual([DISPLAY_CHANGE_EVENT]);
  });
});

describe('persistDisplay', () => {
  it('writes the localStorage key and the cookie', () => {
    const setItem = vi.fn();
    const documentStub = { cookie: '' };
    vi.stubGlobal('window', { localStorage: { setItem } });
    vi.stubGlobal('document', documentStub);

    persistDisplay({ textSize: 'large' });

    expect(setItem).toHaveBeenCalledWith(TEXT_SIZE_STORAGE_KEY, 'large');
    expect(documentStub.cookie).toContain(`${TEXT_SIZE_COOKIE_NAME}=large`);
    expect(setItem).not.toHaveBeenCalledWith('cms-density', expect.anything());
  });
});

describe('getAppliedDisplay', () => {
  it('reads the text size from the root classes', () => {
    vi.stubGlobal('document', {
      documentElement: { classList: createFakeClassList(['text-size-large']) },
    });
    expect(getAppliedDisplay()).toEqual({ textSize: 'large' });
  });

  it('defaults to medium without state classes', () => {
    vi.stubGlobal('document', { documentElement: { classList: createFakeClassList([]) } });
    expect(getAppliedDisplay()).toEqual({ textSize: 'medium' });
  });

  it('returns the same reference while values are unchanged', () => {
    vi.stubGlobal('document', {
      documentElement: { classList: createFakeClassList(['text-size-large']) },
    });
    expect(getAppliedDisplay()).toBe(getAppliedDisplay());
  });

  it('returns a new reference when values change', () => {
    const classList = createFakeClassList(['text-size-large']);
    vi.stubGlobal('document', { documentElement: { classList } });
    const before = getAppliedDisplay();
    classList.remove('text-size-large');
    classList.add('text-size-small');
    const after = getAppliedDisplay();
    expect(before).not.toBe(after);
    expect(after).toEqual({ textSize: 'small' });
  });
});

describe('subscribeToDisplay', () => {
  it('adds and removes the change listener', () => {
    const listeners = new Set<unknown>();
    vi.stubGlobal('document', {
      addEventListener: (_type: string, listener: unknown) => listeners.add(listener),
      removeEventListener: (_type: string, listener: unknown) => listeners.delete(listener),
    });

    const onChange = (): void => undefined;
    const unsubscribe = subscribeToDisplay(onChange);

    expect(listeners.has(onChange)).toBe(true);

    unsubscribe();

    expect(listeners.has(onChange)).toBe(false);
  });
});

describe('NO_FLASH_DISPLAY_SCRIPT', () => {
  it('restores the text size before paint and never touches a density class', () => {
    expect(NO_FLASH_DISPLAY_SCRIPT).toContain(TEXT_SIZE_COOKIE_NAME);
    expect(NO_FLASH_DISPLAY_SCRIPT).toContain('text-size-');
    expect(NO_FLASH_DISPLAY_SCRIPT).not.toContain('density');
  });

  it('is an IIFE so it executes immediately when injected', () => {
    expect(NO_FLASH_DISPLAY_SCRIPT.startsWith('(function()')).toBe(true);
    expect(NO_FLASH_DISPLAY_SCRIPT.endsWith('})();')).toBe(true);
  });
});
