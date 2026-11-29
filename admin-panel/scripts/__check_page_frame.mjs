#!/usr/bin/env bun
/**
 * The page-frame gate: topic 13 as a measurement, not a habit.
 *
 * WHY this exists: every surface drew its own frame and two of them capped it at max-w-7xl, so the
 * panel never had one page frame. The values are recorded in DESIGN.md §1 row 13, and the measured
 * result is what this gate reads: full width, one title, no subtitle, 16px content inset, and the
 * first block 20px below the header.
 *
 * The shell's inset is measured too, because the page frame's padding is the distance a reader sees,
 * not the file it lives in. A surface that adds its own horizontal padding on top would double it.
 *
 * Usage: bun scripts/__check_page_frame.mjs
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const read = (path) => readFileSync(join(ROOT, path), 'utf8');

const SURFACES = [
  ['src/components/core/PageSurface.tsx', 'PageSurface'],
  ['src/components/core/DetailSurface.tsx', 'DetailSurface'],
  ['src/components/navigation/ModuleShell.tsx', 'ModuleShell'],
];

const problems = [];

for (const [path, name] of SURFACES) {
  const source = read(path);
  if (!source.includes('w-full')) problems.push(name + ' no longer states w-full');
  if (/\bmax-w-(?:\w|-)+/.test(source)) {
    problems.push(name + ' caps its width; topic 13 decided the content is full width');
  }
  if (!source.includes('space-y-5')) {
    problems.push(name + ' no longer puts 20px between the header and the first block (space-y-5)');
  }
  if (/\bspace-y-6\b/.test(source)) {
    problems.push(name + ' still carries the 24px gap the frame replaced');
  }
  if (/description/.test(source)) {
    problems.push(name + ' still carries a description slot; topic 13 decided one title and no subtitle');
  }
}

const HEADER = read('src/components/core/SurfaceHeader.tsx');
if (/description/.test(HEADER)) {
  problems.push('SurfaceHeader still renders a description; topic 13 decided there is no subtitle');
}

const PAGE_TYPES = read('src/components/patterns/page-types.ts');
if (/description/.test(PAGE_TYPES)) {
  problems.push('page-types still forwards a description slot to the surfaces');
}

const SHELL = read('src/app/[locale]/(authenticated)/layout.tsx');
const shellClass = /id=\{MAIN_SCROLL_CONTAINER_ID\}[^>]*className="([^"]+)"/.exec(SHELL)?.[1] ?? '';
if (!/\bp-4\b/.test(shellClass)) {
  problems.push('the shell content area no longer carries the 16px inset (p-4): ' + shellClass);
}
if (/\b(?:sm|md|lg|xl):p-[0-9]/.test(shellClass)) {
  problems.push('the shell breaks the 16px inset at a breakpoint: ' + shellClass);
}

if (problems.length) {
  console.error('page frame: ' + problems.length + ' problem(s)');
  for (const problem of problems) console.error('  - ' + problem);
  console.error('\nDESIGN.md §1 row 13 is the source; change it first, then the frame.');
  process.exit(1);
}

console.log(
  'page frame: OK - 3 surfaces full width, 20px header gap, one title and no subtitle; ' +
    'shell inset ' + (shellClass.match(/\bp-4\b/) ? '16px' : 'unknown'),
);
