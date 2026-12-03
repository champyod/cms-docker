#!/usr/bin/env bun
/**
 * Style-usage gate.
 *
 * The token gate proves the tokens are correct; this one proves the code uses them. A decision
 * that only lives in globals.css is a suggestion - the panel still shipped 3px focus rings in 37
 * places and a second type ladder in Typography until this gate existed.
 *
 * Rules, each a decision from DESIGN-PREFERENCE:
 *   1. focus rings are 2px (topic 6, WCAG 2.4.13)  -> no `ring-[3px]`
 *   2. sizes come from the one ladder, which is declared on Tailwind's step names in `@theme`
 *      so the ladder is measured by __check_design_tokens.mjs and this gate says
 *      nothing about sizes at all. A rule here that named `var(--text-*)` was mine, not the
 *      operator's, and it is gone with the tokens it pointed at.
 *
 * Usage: bun scripts/__check_style_usage.mjs [rootDir]
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const ROOT = resolve(process.argv[2] ?? 'src');
const problems = [];

const RULES = [
  {
    id: 'focus-ring',
    // One ring width comes from a token; a component typing its own pixel value is the defect.
    // A 3px focus ring is the defect whatever utility draws it: an independent audit wrote it as
    // outline-[3px] and the ring-only pattern never saw it (2026-12-03).
    test: (source) => /(?:ring|outline)-\[[0-9.]+(?:px|rem)\]/.test(source),
    message: 'hard-codes a focus ring width; use focus-visible:outline with --focus-ring-width so one theme value reaches every control',
  },
];

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(tsx|ts|css)$/.test(full)) out.push(full);
  }
  return out;
}

for (const file of walk(ROOT)) {
  const rel = relative(resolve('.'), file).replaceAll('\\', '/');
  if (rel.endsWith('globals.css')) continue; // the token block is where sizes are declared
  // Comments are prose, not code: explaining a banned utility must not trip the rule.
  const source = readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
  for (const rule of RULES) {
    if (rule.match && !rule.match.test(file)) continue;
    if (rule.test(source)) problems.push(`${rel}: ${rule.message}`);
  }
}

if (problems.length) {
  console.error(`style usage: ${problems.length} problem(s)`);
  for (const line of problems) console.error(`  - ${line}`);
  process.exit(1);
}
console.log(`style usage: OK - ${RULES.length} rules hold across ${walk(ROOT).length} files`);