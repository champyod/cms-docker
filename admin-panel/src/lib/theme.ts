export const THEME_STORAGE_KEY = 'cms-theme';
export const THEME_COOKIE_NAME = 'cms-theme';
export const THEME_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;
export const THEME_CHANGE_EVENT = 'cms-theme-change';

/**
 * Topic 10 (2026-11-27) decided three states, not two: System is the default, and an explicit choice
 * outranks the system after it is made.
 *
 * WHY "system" is a stored value rather than an absence: an operator who picked Light on a dark OS must
 * keep Light, and an operator who picked System must follow the OS again. A missing value cannot tell
 * those apart, so the preference is stored exactly.
 */
export type ThemePreference = 'light' | 'dark' | 'system';
/** What the page actually paints: a preference of system resolves to one of these. */
export type ResolvedTheme = 'light' | 'dark';

export const THEME_PREFERENCES: readonly ThemePreference[] = ['light', 'dark', 'system'];

const STORED_THEME_PATTERN = new RegExp(
  '(?:^|;\\s*)' + THEME_COOKIE_NAME + '=(light|dark|system)(?:;|$)',
);

export function isThemePreference(value: unknown): value is ThemePreference {
  return value === 'light' || value === 'dark' || value === 'system';
}

/** Resolves a stored preference to the class the page paints; an absent or unknown value means system. */
export function resolveTheme(
  stored: string | null | undefined,
  systemPrefersDark: boolean,
): ResolvedTheme {
  if (stored === 'light' || stored === 'dark') return stored;
  return systemPrefersDark ? 'dark' : 'light';
}

export function getSystemPrefersDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return true;
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

/** The stored preference, or null when nothing was ever chosen (the system default). */
export function readThemePreference(): ThemePreference | null {
  if (typeof document === 'undefined') return null;
  const cookieMatch = document.cookie.match(STORED_THEME_PATTERN);
  if (cookieMatch && isThemePreference(cookieMatch[1])) return cookieMatch[1];
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isThemePreference(stored) ? stored : null;
  } catch {
    // Storage can be blocked (private mode); a blocked store means the system default.
    return null;
  }
}

/** Paints the resolved class. The class is the one input the stylesheet needs. */
export function applyTheme(theme: ResolvedTheme): void {
  if (typeof document === 'undefined') return;
  const rootClassList = document.documentElement.classList;
  rootClassList.remove('light', 'dark');
  rootClassList.add(theme);
  document.dispatchEvent(new Event(THEME_CHANGE_EVENT));
}

export function persistThemePreference(preference: ThemePreference): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    // Non-critical mirror; the cookie below remains the durable store for a non-JS paint.
  }
  document.cookie =
    THEME_COOKIE_NAME +
    '=' +
    preference +
    '; path=/; max-age=' +
    THEME_COOKIE_MAX_AGE_SECONDS +
    '; samesite=lax';
}

/** Records the preference and paints what it resolves to. */
export function setThemePreference(preference: ThemePreference): void {
  if (typeof document === 'undefined') return;
  persistThemePreference(preference);
  document.documentElement.setAttribute('data-theme-preference', preference);
  applyTheme(resolveTheme(preference, getSystemPrefersDark()));
}

export function subscribeToTheme(onChange: () => void): () => void {
  if (typeof document === 'undefined') return () => undefined;
  document.addEventListener(THEME_CHANGE_EVENT, onChange);
  return () => document.removeEventListener(THEME_CHANGE_EVENT, onChange);
}

export function getAppliedTheme(): ResolvedTheme | null {
  if (typeof document === 'undefined') return null;
  const rootClassList = document.documentElement.classList;
  if (rootClassList.contains('dark')) return 'dark';
  if (rootClassList.contains('light')) return 'light';
  return null;
}

export function getAppliedPreference(): ThemePreference {
  if (typeof document === 'undefined') return 'system';
  const stored = document.documentElement.getAttribute('data-theme-preference');
  return isThemePreference(stored) ? stored : 'system';
}

/**
 * The pre-paint script: System is the default, and an explicit light or dark choice outranks the OS.
 * It writes both the class the stylesheet reads and the preference the control reads back.
 */
export const NO_FLASH_THEME_SCRIPT = [
  '(function(){try{',
  'var m=document.cookie.match(/(?:^|;\\s*)' + THEME_COOKIE_NAME + '=(light|dark|system)(?:;|$)/);',
  'var p=m?m[1]:null;',
  "if(!p){try{p=window.localStorage.getItem('" + THEME_STORAGE_KEY + "')}catch(e){}}",
  "if(p!=='light'&&p!=='dark'&&p!=='system'){p='system'}",
  "var t=p==='light'||p==='dark'?p:(window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light')",
  "var c=document.documentElement.classList;c.remove('light','dark');c.add(t);",
  "document.documentElement.setAttribute('data-theme-preference',p)",
  '}catch(e){}})();',
].join('');
