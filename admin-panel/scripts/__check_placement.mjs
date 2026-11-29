#!/usr/bin/env bun
/**
 * The placement gate: topic 16 as a measurement, not a habit.
 *
 * WHY this exists: B (page band, chosen 2026-11-29) moves the query, the identity and the pager to
 * the page and leaves the card carrying content only. Three of those are easy to undo by accident:
 * a filter row grows back inside a card, a pager drifts into the block, a create button reappears in
 * a list header. This gate reads the files that paint the list and detail archetypes, so the shape
 * cannot silently regress while every contrast pair keeps passing.
 *
 * Usage: bun scripts/__check_placement.mjs
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const read = (path) => readFileSync(join(ROOT, path), 'utf8');
const problems = [];

// The list archetype: one page band holds the query and the count, above the block.
const LIST_PAGE = read('src/components/patterns/ListPage.tsx');
if (!LIST_PAGE.includes("from '@/components/core/PageBand'")) {
  problems.push('ListPage no longer imports PageBand, so the query has no page band');
}
if (!/<PageBand/.test(LIST_PAGE)) {
  problems.push('ListPage no longer renders a PageBand');
}

// The detail archetype: identity facts are a band under the tabs, not a hand-framed definition list.
const DETAIL_PAGE = read('src/components/patterns/DetailPage.tsx');
if (!DETAIL_PAGE.includes('FactsBand')) {
  problems.push('DetailPage no longer renders the identity facts as a FactsBand');
}
if (DETAIL_PAGE.includes('border-[3px]')) {
  problems.push('DetailPage still hand-frames its facts; topic 16 moved them into a band');
}

// The judged list: the block is a content-only card, the pager is outside it, the action is page-level.
const CONTEST_LIST = read('src/components/contests/ContestList.tsx');
const cardAt = CONTEST_LIST.indexOf('<CardBlock');
const tableAt = CONTEST_LIST.indexOf('<ResponsiveTable');
if (cardAt === -1) {
  problems.push('ContestList no longer wraps its rows in a CardBlock, so the block has no name');
} else if (tableAt === -1 || tableAt < cardAt) {
  problems.push('ContestList renders rows outside the content-only card');
}
const closeAt = CONTEST_LIST.indexOf('</CardBlock>');
const pagerAt = CONTEST_LIST.indexOf('<TablePaginationControls');
if (pagerAt === -1) {
  problems.push('ContestList no longer renders a pager');
} else if (closeAt === -1 || pagerAt < closeAt) {
  problems.push('ContestList draws its pager inside the card; topic 16 put it below the block');
}
if (/list\.create/.test(CONTEST_LIST)) {
  problems.push('ContestList draws its own create action; topic 16 made it the page action');
}
if (CONTEST_LIST.includes('ContestListHeader')) {
  problems.push('ContestList still imports the removed in-block header');
}

// The save is a page action, not a body row: the record shell owns the slot, the tab publishes it.
const CONTESTS_RECORD_LAYOUT = read('src/app/[locale]/(authenticated)/contests/[id]/layout.tsx');
if (!/<PageActionScope[\s>]/.test(CONTESTS_RECORD_LAYOUT)) {
  problems.push('the contest record shell no longer mounts a page action scope');
}
if (!/<PageActionOutlet\s*\/>/.test(CONTESTS_RECORD_LAYOUT)) {
  problems.push('the contest record shell no longer renders the page action outlet');
}
const CONTEST_OVERVIEW = read('src/components/contests/contest-detail/ContestOverviewTab.tsx');
if (!/usePublishPageAction\(/.test(CONTEST_OVERVIEW)) {
  problems.push('the contest overview no longer publishes its save as the page action');
}
if (/flex justify-end/.test(CONTEST_OVERVIEW)) {
  problems.push('the contest overview draws its save inside the body again');
}

const CONTESTS_PAGE = read('src/app/[locale]/(authenticated)/contests/page.tsx');
if (!/<ContestListActions/.test(CONTESTS_PAGE)) {
  problems.push('the contests page no longer owns the list action');
}
if (!/(?<![-\w])actions=\{[\s\S]{0,200}<ContestListActions/.test(CONTESTS_PAGE)) {
  problems.push('the contests list action is no longer passed to the surface header');
}

// The pager sits at the far end of the page, not centred inside a block.
const PAGER = read('src/components/core/TablePaginationControls.tsx');
if (!PAGER.includes('justify-end')) {
  problems.push('TablePaginationControls is no longer right-aligned at page level');
}

// A card header carries the block's name, never a control: topic 16 kept cards content-only.
function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (full.endsWith('.tsx')) out.push(full);
  }
  return out;
}
const INTERACTIVE = /<(Button|Input|Select|input|select|button)\b/;
for (const file of walk(join(ROOT, 'src/components'))) {
  const source = readFileSync(file, 'utf8');
  const headers = source.matchAll(/<CardHeader[^>]*>([\s\S]*?)<\/CardHeader>/g);
  for (const header of headers) {
    if (INTERACTIVE.test(header[1] ?? '')) {
      problems.push(relative(ROOT, file).replaceAll('\\', '/') + ' puts a control inside a card header');
      break;
    }
  }
}

if (problems.length) {
  console.error('placement: ' + problems.length + ' problem(s)');
  for (const problem of problems) console.error('  - ' + problem);
  console.error('\nDESIGN.md §1 row 16 is the source; change it first, then the placement.');
  process.exit(1);
}

console.log(
  'placement: OK - page band holds the query and count, facts band under the tabs, ' +
    'content-only cards, pager below the block, list action at page level',
);
