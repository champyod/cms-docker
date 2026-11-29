#!/usr/bin/env bun
/**
 * The block-action gate: topic 16b as a measurement.
 *
 * WHY this exists: the card's bar was collecting actions because there was no other home for them.
 * The owner decided (2026-11-29) that a block's own secondary action sits in an action row directly
 * above the card, right aligned and outside the container, and that the rule is normalized.
 *
 * Usage: bun scripts/__check_block_action.mjs
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const read = (path) => readFileSync(join(ROOT, path), 'utf8');
const problems = [];

const row = read('src/components/core/BlockActionRow.tsx');
if (!row.includes('data-block-action')) problems.push('BlockActionRow lost its marker');
if (!row.includes('justify-end')) problems.push('BlockActionRow is no longer right aligned to the card edge');

const section = read('src/components/settings/EnvSectionCard.tsx');
const rowAt = section.indexOf('<BlockActionRow');
const cardAt = section.indexOf('<CardBlock');
if (rowAt === -1) problems.push('the env section no longer puts its Save actions in the action row');
if (cardAt === -1) problems.push('the env section no longer uses the shared block card');
if (rowAt !== -1 && cardAt !== -1 && rowAt > cardAt) problems.push('the action row sits below its card again');
if (section.includes("from '@/components/core/Card'")) problems.push('the env section draws a card of its own again');

// CardBlock's aside is a scope or a kind; an action belongs above the card.
function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.tsx$/.test(full)) out.push(full);
  }
  return out;
}
for (const file of walk(join(ROOT, 'src'))) {
  const source = readFileSync(file, 'utf8');
  if (/aside=\{<Button/.test(source)) {
    problems.push(file.replace(ROOT + '/', '') + ' puts a Button in a card bar again; topic 16b puts it above');
  }
}

if (problems.length) {
  console.error('block action: ' + problems.length + ' problem(s)');
  for (const problem of problems) console.error('  - ' + problem);
  console.error('\nDESIGN.md §1 rows 16 and 16b are the source.');
  process.exit(1);
}

console.log('block action: OK - one action row above the card, right aligned, outside the container; no action in a card bar');
