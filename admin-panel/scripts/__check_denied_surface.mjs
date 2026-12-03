#!/usr/bin/env bun
/**
 * The denied-surface gate: topic 23d's shape as a measurement.
 *
 * WHY this exists: a denied block used to hide itself entirely, and the first proposals drew an icon with
 * a sentence explaining the permission, which the owner rejected: that is a developer's note, not the
 * reader's information. He chose redacted rows under a keyhole mark (2026-12-01), with the words decided
 * separately (row 23d-copy).
 *
 * Usage: bun scripts/__check_denied_surface.mjs
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const read = (path) => readFileSync(join(ROOT, path), 'utf8');
const problems = [];

const surface = read('src/components/core/DeniedSurface.tsx');
for (const required of ['data-denied-surface', 'border-2 border-primary', 'bg-foreground', 'TableHeader', '<KeyholeMark />']) {
  if (!surface.includes(required)) problems.push('the denied surface lost ' + required);
}
// An early return null above the surface hides the block entirely while every required string is still in the
// unreachable body; an independent audit planted exactly that and the presence list stayed green (2026-12-03).
const firstNull = surface.indexOf('return null');
const firstJsx = surface.indexOf('return (');
if (firstNull !== -1 && firstJsx !== -1 && firstNull < firstJsx) {
  problems.push('the surface returns null before it renders, so the block can hide itself');
}
if (/from 'lucide-react'/.test(surface)) problems.push('the mark is an icon again; topic 23d draws it as geometry');
if (/permission/i.test(surface.replace(/\/\*[\s\S]*?\*\//g, ''))) problems.push('the surface explains a permission again');
if (!/readonly label: string/.test(surface)) problems.push('the words are no longer the caller\'s to pass');

// Reveal instead of conceal (23d-where, C): a route that exists but is withheld throws the typed error and
// the boundary draws the veiled page; a route that does not exist stays a 404.
const authorization = read('src/lib/navigation/page-authorization.ts');
if (!/throw new RouteDeniedError\(routeId\)/.test(authorization)) problems.push('a withheld route conceals as a 404 again');
if (!/if \(!descriptor\) notFound\(\)/.test(authorization)) problems.push('a route that does not exist no longer 404s');
const boundary = read('src/app/[locale]/(authenticated)/error.tsx');
if (!/<DeniedPage /.test(boundary)) problems.push('the boundary no longer renders the veiled page');
if (!/instanceof RouteDeniedError/.test(boundary)) problems.push('the boundary cannot tell a denial from a crash');
// Fields and actions stay withheld: a denied field is not a place to explain access.
if (/DeniedSurface/.test(read('src/components/core/RestrictedField.tsx'))) problems.push('a restricted field renders a denial block');

// The wording is decided (23d-copy, 2026-12-01): one phrase in both dictionaries, read through one hook.
const en = JSON.parse(read('src/dictionaries/en.json'));
const th = JSON.parse(read('src/dictionaries/th.json'));
if (en.states?.behindTheRope !== 'Behind the rope') problems.push('the English phrase is not the decided one');
if (th.states?.behindTheRope !== 'หลังเชือกกั้น') problems.push('the Thai phrase is not the decided one');
const hook = read('src/components/core/useDeniedWords.ts');
if (!hook.includes('states.behindTheRope')) problems.push('the denial words no longer come from the dictionary');
// Comments explain; they do not render. A comment naming the phrase it is explaining must not trip the
// rule, the same way the style and colour gates strip prose before they scan.
const withoutComments = (path) => read(path)
  .replace(/\/\*[\s\S]*?\*\//g, ' ')
  .split('\n')
  .filter((line) => !/^\s*\//.test(line))
  .join('\n');
if (/Behind the rope/.test(withoutComments('src/components/core/DeniedSurface.tsx')) || /Behind the rope/.test(withoutComments('src/components/core/DeniedPage.tsx'))) {
  problems.push('a denial component spells the phrase instead of taking it');
}

// The whole-page variant: a veil at 72% with the skeleton ghosting through and a rubber stamp on it.
const page = read('src/components/core/DeniedPage.tsx');
for (const required of ['data-denied-page', '-rotate-6', 'border-2 border-primary', '4px 4px 0', '72%']) {
  if (!page.includes(required)) problems.push('the denied page lost ' + required);
}
if (/permission/i.test(page.replace(/\/\*[\s\S]*?\*\//g, ''))) problems.push('the denied page explains a permission again');
if (!/readonly label: string/.test(page)) problems.push('the denied page no longer takes its words from the caller');

const test = read('tests/denied-surface.test.tsx');
if (!/querySelectorAll\('tbody tr'\)/.test(test)) problems.push('no test holds the three redacted rows');

if (problems.length) {
  console.error('denied surface: ' + problems.length + ' problem(s)');
  for (const problem of problems) console.error('  - ' + problem);
  console.error('\nDESIGN.md §1 rows 23d and 23d-copy are the source.');
  process.exit(1);
}

console.log('denied surface: OK - the header stays, three rows are redacted, the mark is geometry, and the words arrive from the caller');
