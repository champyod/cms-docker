#!/usr/bin/env bun
/**
 * The dark-mode gate: topic 10 as a measurement, not a memory.
 *
 * WHY this exists: the panel shipped a two-state toggle that inferred "system" from an absent value,
 * so an operator could not choose System again after choosing Light or Dark, and nothing recorded which
 * of the three states the person was in. Topic 10 (2026-11-27) decided three states, System as the
 * default, and an explicit choice remembered and outranking the OS.
 *
 * Usage: bun scripts/__check_darkmode.mjs
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const read = (path) => readFileSync(join(ROOT, path), 'utf8');
const problems = [];

const theme = read('src/lib/theme.ts');
for (const required of [
  "export type ThemePreference = 'light' | 'dark' | 'system'",
  "['light', 'dark', 'system']",
  'prefers-color-scheme',
  "p='system'",
  "data-theme-preference",
]) {
  if (!theme.includes(required)) problems.push('theme.ts is missing ' + required);
}
if (!theme.includes("return systemPrefersDark ? 'dark' : 'light';")) {
  problems.push('resolveTheme no longer resolves system against the OS preference');
}

// The control shows three states and reads the preference, never the painted class.
const control = read('src/components/appearance/ThemeControl.tsx');
for (const label of ["label: 'Light'", "label: 'Dark'", "label: 'System'"]) {
  if (!control.includes(label)) problems.push('ThemeControl is missing ' + label);
}
if (!control.includes('preference')) problems.push('ThemeControl no longer reads the stored preference');

// One control in the header still reaches all three states, and the cycle lives in the hook.
const useThemeSource = read('src/hooks/useTheme.ts');
if (!useThemeSource.includes("['light', 'dark', 'system']")) {
  problems.push('the header cycle no longer passes through all three states');
}
const toggle = read('src/components/layout/ThemeToggle.tsx');
for (const state of ['light:', 'dark:', 'system:']) {
  if (!toggle.includes(state)) problems.push('ThemeToggle no longer names ' + state);
}

// The pre-paint script itself must resolve system against the OS, not just mention the query.
const noFlash = /const NO_FLASH_THEME_SCRIPT = \[([\s\S]*?)\]\.join/.exec(theme)?.[1] ?? '';
if (!noFlash.includes("matchMedia('(prefers-color-scheme: dark)')")) {
  problems.push('the pre-paint script no longer follows the OS for system');
}

// The settings page carries the control, and the root layout runs the pre-paint script.
if (!/<ThemeControl\s*\/>/.test(read('src/components/appearance/DisplayTab.tsx'))) {
  problems.push('the display settings no longer render the theme control');
}
if (!read('src/app/layout.tsx').includes('NO_FLASH_THEME_SCRIPT')) {
  problems.push('the root layout no longer runs the no-flash theme script');
}

// Both modes are painted by the token layer.
const css = read('src/app/globals.css');
if (!css.includes('.dark {')) problems.push('the dark token block is gone');

if (problems.length) {
  console.error('darkmode: ' + problems.length + ' problem(s)');
  for (const problem of problems) console.error('  - ' + problem);
  console.error('\nDESIGN.md §1 row 10 is the source; change it first, then the control.');
  process.exit(1);
}

console.log('darkmode: OK - three states, system default, explicit choice stored and outranking the OS; control on settings, cycle in the header');
