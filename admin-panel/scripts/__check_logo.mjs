#!/usr/bin/env bun
/**
 * The logo gate: topic 11 as a measurement, not a memory.
 *
 * WHY this exists: the mark is the one surface that appears on every page, in both modes, at three
 * sizes. The decision (2026-11-27) is the current silhouette with no badge fill: the accent draws the
 * hexagon and the glyph on the transparent page, maroon in light and pink in dark. The component
 * already carried it; nothing pinned it, so one fill attribute could have brought the badge back.
 *
 * A dark-scheme favicon is not served yet: the icon generator also rewrites the ranking and CMS
 * favicons, which are outside this lane, so adding a second scheme here would write into other
 * services. The gate records the light icon only until that generator can be split.
 *
 * Usage: bun scripts/__check_logo.mjs
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const REPO = resolve(ROOT, '..');
const read = (path) => readFileSync(join(ROOT, path), 'utf8');
const problems = [];

const MARK = read('src/components/brand/Logo.tsx');
if (!/<polygon[^>]*fill="none"/.test(MARK)) problems.push('LogoMark draws a filled badge again');
if (/<rect|<circle/.test(MARK)) problems.push('LogoMark carries a badge shape');
if ((MARK.match(/stroke="var\(--primary\)"/g) ?? []).length < 5) {
  problems.push('LogoMark no longer draws the hexagon and the four glyph strokes in the accent');
}
if (/fill="#[0-9a-fA-F]{6}"/.test(MARK)) problems.push('LogoMark hardcodes a fill colour');

// The mark is used where the decision says it is: the sidebar, the narrow nav and the login page.
for (const file of ['src/components/layout/Sidebar.tsx', 'src/components/layout/FullScreenNavOverlay.tsx']) {
  if (!read(file).includes('LogoMark')) problems.push(file + ' no longer renders the mark');
}
if (!read('src/app/[locale]/auth/login/page.tsx').includes('LogoMark')) {
  problems.push('the login page no longer renders the mark');
}

// The accent pair is the decision's pair, per mode.
const css = read('src/app/globals.css');
const light = /:root,\s*\n\.light\s*\{[\s\S]*?--primary:\s*([^;]+);/.exec(css)?.[1]?.trim();
const dark = /\n\.dark\s*\{[\s\S]*?--primary:\s*([^;]+);/.exec(css)?.[1]?.trim();
if (light !== '#7a2439') problems.push('the light accent is not the decided maroon: ' + light);
if (dark !== '#f8acb7') problems.push('the dark accent is not the decided pink: ' + dark);

// The served icon is the same outline mark, transparent, and matches its brand source.
const brandIcon = readFileSync(join(REPO, 'brand/icon.svg'), 'utf8');
if (/<rect|<circle/.test(brandIcon)) problems.push('brand/icon.svg carries a badge shape');
if (!brandIcon.includes('stroke="#7a2439"')) problems.push('brand/icon.svg no longer draws the maroon stroke');
if (!brandIcon.includes('fill="none"')) problems.push('brand/icon.svg has a filled silhouette');
for (const copy of ['public/brand/icon.svg', 'src/app/icon.svg']) {
  if (read(copy) !== brandIcon) problems.push(copy + ' no longer matches brand/icon.svg');
}

// The hexes live in the token block only.
for (const hex of ['#7a2439', '#f8acb7']) {
  const used = walk(join(ROOT, 'src')).filter((file) => readFileSync(file, 'utf8').includes(hex));
  if (used.length > 0) {
    problems.push(hex + ' is written in a component: ' + used.map((f) => f.replace(ROOT + '/', '')).join(', '));
  }
}

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (full.endsWith('.tsx') || full.endsWith('.ts')) out.push(full);
  }
  return out;
}

if (problems.length) {
  console.error('logo: ' + problems.length + ' problem(s)');
  for (const problem of problems) console.error('  - ' + problem);
  console.error('\nDESIGN.md §1 row 11 is the source; change it first, then the mark.');
  process.exit(1);
}

console.log(
  'logo: OK - outline mark in the accent (light ' + light + ', dark ' + dark + '), no badge fill, ' +
    'served icon matches its brand source, mark on sidebar, narrow nav and login',
);
