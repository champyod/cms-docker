#!/usr/bin/env bun
/**
 * The error-surface gate: topics 23c and 23c-copy as a measurement.
 *
 * WHY this exists: the shared error surface used to render a title, a description and an action, and a
 * page that passed the server's message as the description produced a three-line block. The owner chose
 * the centred surface for the layout and, asked whether three lines were necessary, chose one line: the
 * title and the retry (2026-12-01).
 *
 * Usage: bun scripts/__check_error_surface.mjs
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const read = (path) => readFileSync(join(ROOT, path), 'utf8');
const problems = [];

const surface = read('src/components/core/SurfaceState.tsx');
if (!/status\.kind !== 'error'/.test(surface)) {
  problems.push('the error surface renders its description again; 23c-copy chose one line');
}
// The description may render once, and only for a non-error state: an independent audit added an error-only
// second sentence and every string check above stayed green (2026-12-03).
// Rendered is not the same as named: the prop type says description too. Only a value inside JSX braces renders.
// The condition and the value are one render, so count only the value inside braces used as a JSX child.
const renderSites = [...surface.matchAll(/>\{\s*status\.description\s*\}/g)];
if (renderSites.length !== 1) problems.push('the error surface renders its description ' + renderSites.length + ' times; 23c-copy chose one line');
const firstRender = renderSites[0]?.index ?? -1;
if (firstRender !== -1 && !/status\.kind !== 'error'/.test(surface.slice(Math.max(0, firstRender - 600), firstRender))) {
  problems.push('the description renders outside the non-error guard');
}
if (!/status\.action &&/.test(surface)) problems.push('the error surface no longer offers its action');
if (!/status\.title/.test(surface)) problems.push('the error surface no longer states its title');

// The two pages that used to pass the server message as a second line state it in the title now.
for (const [file, name] of [
  ['src/app/[locale]/(authenticated)/administration/audit/page.tsx', 'the audit page'],
  ['src/app/[locale]/(authenticated)/administration/groups/page.tsx', 'the groups page'],
]) {
  const source = read(file);
  if (/description:\s*result\.error/.test(source)) problems.push(name + ' passes the server message as a second line again');
  if (!/result\.error === undefined/.test(source)) problems.push(name + ' no longer states the server message at all');
}

if (problems.length) {
  console.error('error surface: ' + problems.length + ' problem(s)');
  for (const problem of problems) console.error('  - ' + problem);
  console.error('\nDESIGN.md §1 rows 23c and 23c-copy are the source.');
  process.exit(1);
}

console.log('error surface: OK - a failed read states its title and its action, with no second sentence, and the message rides the title where a page needs it');