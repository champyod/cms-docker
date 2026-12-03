#!/usr/bin/env bun
/**
 * Chain-manifest gate: the constraint chain must contain every gate that exists, and nothing else.
 *
 * WHY: `design:constraints` is a hand-written `&&` list. A gate dropped from that list — or a gate file that no
 * alias runs — leaves the chain green with one fewer rule, and nothing in the output says so. The chain is only as
 * strong as the list it runs, so the list is itself measured.
 *
 * Usage: bun scripts/__check_chain.mjs
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const manifest = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8'));
const chain = manifest.scripts['design:constraints'] ?? '';
const chained = [...chain.matchAll(/design:([a-z0-9-]+)/g)].map((match) => match[1]).filter((name) => name !== 'constraints');
const aliases = Object.entries(manifest.scripts).filter(([name]) => name.startsWith('design:'));
const gates = aliases
  .filter(([, command]) => /scripts\/__check_[a-z_]+?\.mjs/.test(command))
  .map(([name, command]) => ({ name: name.replace('design:', ''), command }));
const files = readdirSync(resolve(ROOT, 'scripts')).filter((name) => /^__check_.+\.mjs$/.test(name));

const problems = [];
// 1. Every name in the chain has an alias that exists.
for (const name of chained) {
  if (!manifest.scripts['design:' + name]) problems.push('the chain runs design:' + name + ' which is not an alias');
}
// 2. Every gate alias is in the chain, so no gate can sit on disk unused.
for (const gate of gates) {
  if (!chained.includes(gate.name)) problems.push('design:' + gate.name + ' exists but the chain does not run it');
}
// 2b. Every gate alias runs only its script: a shell operator in the command can neuter the gate while the
// chain still lists it. WHY: an independent audit showed 'bun scripts/__check_stale.mjs || true' passing this
// very check, which means any gate could be silenced with one word and the chain would still read OK.
const EXACT = /^bun scripts\/__check_[a-z_]+?\.mjs$/;
for (const gate of gates) {
  if (!EXACT.test(gate.command.trim())) {
    problems.push('design:' + gate.name + ' runs "' + gate.command + '" rather than exactly its script, so a shell operator could silence it');
  }
}
// 3. Every gate alias points at a file that exists.
for (const gate of gates) {
  const file = /scripts\/__check_[a-z_]+?\.mjs/.exec(gate.command)?.[0];
  if (file !== undefined && !existsSync(resolve(ROOT, file))) problems.push('design:' + gate.name + ' runs ' + file + ' which is missing');
}
// 4b. Every chained gate is named in the gate document, so a rule cannot enter the chain undocumented.
const doc = readFileSync(resolve(ROOT, 'DESIGN-GATES.md'), 'utf8');
for (const gate of gates) {
  if (!doc.includes('`design:' + gate.name + '`')) problems.push('design:' + gate.name + ' runs in the chain but DESIGN-GATES.md does not name it');
}
// 4. Every gate file is reachable from an alias, so no script sits on disk unrunnable.
const targeted = new Set(gates.map((gate) => (/scripts\/__check_[a-z_]+?\.mjs/.exec(gate.command)?.[0] ?? '')));
for (const file of files) {
  if (!targeted.has('scripts/' + file)) problems.push('scripts/' + file + ' is not run by any alias');
}

if (problems.length > 0) {
  console.error('chain: ' + problems.length + ' problem(s)');
  for (const problem of problems) console.error('  - ' + problem);
  process.exit(1);
}
console.log('chain: OK - ' + gates.length + ' gate(s) are all in the chain, every alias resolves, ' + files.length +
  ' gate file(s) are all reachable, and every one is named in DESIGN-GATES.md');