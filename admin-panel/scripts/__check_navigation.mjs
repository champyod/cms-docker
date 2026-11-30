#!/usr/bin/env bun
/**
 * The navigation gate: topic 12a's recorded anatomy.
 *
 * WHY this exists: DESIGN-SCAFFOLD.md recorded 12a and 12b as "not re-measured in this pass", and the
 * sidebar was still 224px wide with a filled active row and a plain label above each group. A recorded
 * decision that never reached the code is not applied, so the recorded values are measured here.
 *
 * Usage: bun scripts/__check_navigation.mjs
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const read = (path) => readFileSync(join(ROOT, path), 'utf8');
const problems = [];

const sidebar = read('src/components/layout/Sidebar.tsx');
if (!sidebar.includes("w-[190px]")) problems.push('the expanded sidebar is not the recorded 190px');
if (sidebar.includes("w-56")) problems.push('the expanded sidebar is 224px again');

const item = read('src/components/layout/SidebarNavItem.tsx');
for (const required of ['pl-[17px]', 'outline-2', '-outline-offset-2', 'outline-[var(--primary)]', '›', 'bg-secondary', 'size-1.5']) {
  if (!item.includes(required)) problems.push('the navigation anatomy lost ' + required);
}
if (item.includes('bg-primary/10')) problems.push('the selected page is a filled row again, not an accent outline');
if (!/NavGroupBar/.test(item)) problems.push('the group bar component is gone');
if (!/export function NavGroupBar[\s\S]*\{count\}/.test(item)) {
  problems.push('the group bar no longer states the number of routes under it');
}
if (/<a\b/.test(item.split('NavGroupBar')[1] ?? '')) problems.push('a group bar became a link again; a group is not a page');

const overlay = read('src/components/layout/FullScreenNavOverlay.tsx');
if (!overlay.includes('NavGroupBar')) problems.push('the narrow full-screen menu no longer draws the group bar');

if (problems.length) {
  console.error('navigation: ' + problems.length + ' problem(s)');
  for (const problem of problems) console.error('  - ' + problem);
  console.error('\nDESIGN.md §1 rows 12a and 12b are the source.');
  process.exit(1);
}

console.log('navigation: OK - 190px sidebar, group bars with marker and count, pages indented 17px with a chevron, the current page outlined 2px inset by 2px');
