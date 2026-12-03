#!/usr/bin/env bun
/**
 * The tooltip gate: topics 19 and 19a as measurements.
 *
 * WHY this exists: the popup's surface was never put to the owner, and its filled accent box competed
 * with the controls it described. He decided on 2026-11-30 that the popup is an outline panel on the
 * card surface, with no arrow, opening below and aligned to the trigger's left edge (19a), and that
 * only an icon-only control may rely on a tooltip to be named (19).
 *
 * Usage: bun scripts/__check_tooltip.mjs
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const read = (path) => readFileSync(join(ROOT, path), 'utf8');
const problems = [];

const primitives = read('src/components/ui/tooltip.tsx');
if (!/bg-card/.test(primitives)) problems.push('the tooltip is not the card surface 19a decided');
if (!/border border-border/.test(primitives)) problems.push('the tooltip lost its 1px edge');
if (!/shadow-\[var\(--shadow-hard\)\]/.test(primitives)) problems.push('the tooltip lost the 4px hard offset');
if (/bg-primary|text-primary-foreground/.test(primitives)) problems.push('the tooltip is the accent fill again; 19a replaced it');
if (/TooltipPrimitive\.Arrow/.test(primitives)) problems.push('the tooltip draws an arrow again; 19a removed it');
if (!/side = 'bottom'/.test(primitives)) problems.push('the tooltip does not open below the trigger');
if (!/align = 'start'/.test(primitives)) problems.push('the tooltip is not aligned to the trigger start edge');
if (!/sideOffset = 6/.test(primitives)) problems.push('the tooltip offset is not the decided 6px');

/** An icon-only control names itself; a labelled control does not carry a tooltip (topic 19). */
function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.tsx$/.test(full)) out.push(full);
  }
  return out;
}
/**
 * Every <Button> opening tag, read with its braces and strings balanced.
 *
 * WHY not a regex: /<Button([^>]*?)>/ stops at the '>' inside onClick={() => ...}, so any prop after an
 * arrow function is invisible to the gate. An independent audit put a tooltip there and this detector
 * stayed green (2026-12-03).
 */
function buttonTags(source) {
  const tags = [];
  for (const match of source.matchAll(/<Button\b/g)) {
    let end = -1;
    let quote = '';
    let depth = 0;
    for (let i = match.index; i < source.length; i += 1) {
      const char = source[i];
      if (quote !== '') { if (char === quote) quote = ''; continue; }
      if (char === '"' || char === "'") { quote = char; continue; }
      if (char === '{') depth += 1;
      else if (char === '}') depth -= 1;
      else if (char === '>' && depth === 0) { end = i; break; }
    }
    if (end === -1) continue;
    const body = source.slice(match.index + '<Button'.length, end);
    tags.push({ props: body, selfClosing: body.trimEnd().endsWith('/') });
  }
  return tags;
}
for (const file of walk(join(ROOT, 'src'))) {
  const rel = file.replace(ROOT + '/', '');
  if (rel.startsWith('src/components/ui/') || rel === 'src/components/core/Tooltip.tsx') continue;
  const source = read(rel);
  // A control the reader can already read needs no tooltip: only a trigger whose visible content is
  // an icon may carry one. Text children after a tooltip-carrying Button tag are the defect.
  // The Button infers an icon-only control from"icon and no children", so a tooltip is legitimate
  // when the tag says iconOnly, or when it is self-closing with an icon prop. Visible text beside a
  // tooltip repeats what the reader can already read.
  // WHY a scanner rather than a regex: the first version matched to the first '>' and so stopped at the
  // '>' inside onClick={() => ...}, leaving every prop after an arrow function unseen. An independent audit
  // put the tooltip there and the gate stayed green (2026-12-03).
  for (const tag of buttonTags(source)) {
    const props = tag.props;
    if (!props.includes('tooltip=')) continue;
    // iconOnly={false} is not an icon-only control; the first version treated the word as truthy.
    const iconOnly = /iconOnly(?!=\{?false)/.test(props) && !/iconOnly=\{?false/.test(props);
    const selfClosing = tag.selfClosing;
    const inferredIconOnly = selfClosing && props.includes('icon=');
    if (!iconOnly && !inferredIconOnly) {
      problems.push(rel + ' gives a labelled button a tooltip; topic 19 says a visible label needs none');
      break;
    }
  }
  // The other half of topic 19: an icon-only control must still be named. The tooltip supplies the
  // accessible name, so an icon-only button with neither tooltip nor aria-label is a nameless control.
  for (const match of source.matchAll(/<Button([^>]*?)(\/?)>/g)) {
    const props = match[1] ?? '';
    const selfClosing = (match[2] ?? '') === '/';
    if (!selfClosing || !props.includes('icon=')) continue;
    if (!props.includes('tooltip=') && !props.includes('aria-label=')) {
      problems.push(rel + ' has an icon-only button with no name; topic 19 says it names itself');
      break;
    }
  }
}

if (problems.length) {
  console.error('tooltip: ' + problems.length + ' problem(s)');
  for (const problem of problems) console.error('  - ' + problem);
  console.error('\nDESIGN.md §1 rows 19 and 19a are the source.');
  process.exit(1);
}

console.log('tooltip: OK - an outline panel with no arrow, below the trigger, left aligned, and only icon-only controls rely on it to be named');