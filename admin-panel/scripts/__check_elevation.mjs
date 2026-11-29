#!/usr/bin/env bun
/**
 * The elevation gate: topic 6 as a measurement, not a habit.
 *
 * WHY this exists: the panel's primitives had grown a 3px stroke and six soft-shadow utilities on top
 * of the decided edge, so the panel read as a heavier language than the one the owner chose. Topic 6
 * (2026-11-27) is one 1px rule plus a 4px hard offset, with the offset colour per mode.
 *
 * Overlays are the one allowance, and it is a ratchet: a dialog or a menu's own surface is topic 18
 * and 19, still open, so a soft shadow there is not this topic's defect yet. The allowance may only
 * shrink; a file that stops using one must leave the list.
 *
 * Usage: bun scripts/__check_elevation.mjs
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const read = (path) => readFileSync(join(ROOT, path), 'utf8');
const problems = [];

// The allowance, one line each. Their surface belongs to an open topic, not to topic 6.
const OVERLAY_ALLOWANCE = new Map([
  ['src/components/ui/dialog.tsx', 'dialog surface, topic 18'],
  ['src/components/ui/sheet.tsx', 'sheet surface, topic 18'],
  ['src/components/tasks/task-modal-sections.tsx', 'modal surface, topic 18'],
  ['src/components/tasks/taskColumns.tsx', 'modal surface, topic 18'],
  ['src/components/admins/adminModalSections.tsx', 'modal surface, topic 18'],
  ['src/components/submissions/SubmissionRerunMenu.tsx', 'menu surface, topic 20'],
  ['src/components/ranking/RankingTargetCombobox.tsx', 'popover surface, topic 20'],
  ['src/components/layout/NotificationPopup.tsx', 'popover surface, topic 20'],
  ['src/components/core/LogFollowButton.tsx', 'popover surface, topic 20'],
  ['src/components/core/LanguagePicker.tsx', 'popover surface, topic 20'],
  ['src/components/contests/contest-detail/ContestCountdownTimezoneMenu.tsx', 'menu surface, topic 20'],
]);

// The primitives read the decided edge and the decided offset; nothing else may draw depth.
const button = read('src/components/ui/button.tsx');
if (!button.includes('border border-border')) problems.push('ui/button no longer reads the 1px edge');
if (!button.includes('shadow-[var(--stroke-shadow)_var(--ink)]')) problems.push('ui/button no longer casts the hard offset');
if (button.includes('border-[3px]')) problems.push('ui/button draws the old 3px stroke');

const input = read('src/components/ui/input.tsx');
if (!input.includes('border border-border')) problems.push('ui/input no longer reads the 1px edge');
if (input.includes('border-[3px]')) problems.push('ui/input draws the old 3px stroke');

const table = read('src/components/core/Table.tsx');
const frame = /const TABLE_FRAME = "([^"]+)"/.exec(table)?.[1] ?? '';
if (!frame.includes('border border-border')) problems.push('the table frame no longer reads the 1px edge');
if (!frame.includes('shadow-[var(--shadow-hard)]')) problems.push('the table frame no longer casts the 4px offset');
if (/shadow-(?:sm|md|lg|xl|2xl)/.test(frame)) problems.push('the table frame carries a soft shadow');

// The offset value is topic 6's token, not a literal in a component.
const css = read('src/app/globals.css');
const hardDeclarations = [...css.matchAll(/--shadow-hard:\s*([^;]+);/g)].map((match) => match[1].trim());
if (hardDeclarations.length === 0) {
  problems.push('--shadow-hard is gone; the offset has no token');
} else if (hardDeclarations.some((value) => value !== '4px 4px 0 var(--offset)')) {
  problems.push('--shadow-hard is not the decided 4px offset in every mode: ' + hardDeclarations.join(' | '));
}
if (!/--stroke:\s*1px;/.test(css)) problems.push('--stroke is no longer 1px');

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (full.endsWith('.tsx')) out.push(full);
  }
  return out;
}

const SOFT = /shadow-(?:sm|md|lg|xl|2xl)\b/;
for (const file of walk(join(ROOT, 'src'))) {
  const path = relative(ROOT, file).replaceAll('\\', '/');
  const source = readFileSync(file, 'utf8');
  if (/border-(?:[tblsrexy]-)?\[3px\]/.test(source) || /divide-[xy]-\[3px\]/.test(source)) {
    problems.push(path + ' draws the old 3px stroke');
  }
  const soft = SOFT.test(source);
  const allowed = OVERLAY_ALLOWANCE.has(path);
  if (soft && !allowed) {
    problems.push(path + ' carries a soft shadow; topic 6 decided the 4px offset');
  }
  if (!soft && allowed) {
    problems.push(path + ' no longer carries a soft shadow; drop it from the allowance so it cannot return');
  }
}

if (problems.length) {
  console.error('elevation: ' + problems.length + ' problem(s)');
  for (const problem of problems) console.error('  - ' + problem);
  console.error('\nDESIGN.md §1 row 6 is the source; change it first, then the shadow.');
  process.exit(1);
}

console.log(
  'elevation: OK - 1px edge and 4px hard offset in the primitives, no 3px stroke anywhere, ' +
    OVERLAY_ALLOWANCE.size + ' overlay surface(s) still on an open topic',
);
