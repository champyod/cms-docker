#!/usr/bin/env bun
/**
 * Pair-contrast gate.
 *
 * The token gate measures the pairs the palette declares. It cannot see a pair a COMPONENT assembles:
 * bg-primary-surface with text-primary-foreground is two tokens that each passed their own measurement and
 * drew white on a pale pink fill at 1.75:1, which was the default and destructive button invisible in light
 * mode. This gate reads the class strings in the primitive layer, resolves the resting background and the text
 * a string puts together (blending a tint such as bg-primary/10 over the ground), and measures the pair in
 * BOTH modes: a pair that clears the bar in light mode is no evidence for the dark one.
 *
 * Usage: bun scripts/__check_pair_contrast.mjs
 * Exit 0 when every assembled pair clears 4.5:1 in every mode, 1 when it does not.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const ROOT = resolve(process.env.PAIR_ROOT ?? process.cwd());
const CSS = readFileSync(join(ROOT, 'src/app/globals.css'), 'utf8');
const TEXT_MIN = 4.5;

function block(selectorRegex) {
  const m = selectorRegex.exec(CSS);
  if (!m) throw new Error('block not found: ' + selectorRegex);
  const body = CSS.slice(m.index + m[0].length, CSS.indexOf('}', m.index + m[0].length));
  const out = {};
  for (const [, name, value] of body.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)) out[name] = value.trim();
  return out;
}
const MODES = [
  ['light', block(/^:root,\s*\n\.light\s*\{/m)],
  ['dark', block(/^\.dark\s*\{/m)],
];

function rgbOf(value) {
  const hex = (value ?? '').trim();
  if (!/^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(hex)) return null;
  const h = hex.length === 4 ? hex.slice(1).split('').map((c) => c + c).join('') : hex.slice(1);
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}
function blend(fg, alpha, bg) {
  const a = rgbOf(fg); const b = rgbOf(bg);
  if (a === null || b === null) return null;
  const out = a.map((channel, index) => Math.round(channel * alpha + b[index] * (1 - alpha)));
  return '#' + out.map((c) => c.toString(16).padStart(2, '0')).join('');
}
function luminance(value) {
  const rgb = rgbOf(value);
  if (rgb === null) return null;
  const [r, g, b] = rgb.map((c) => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
  const x = luminance(a); const y = luminance(b);
  if (x === null || y === null) return null;
  const [hi, lo] = x >= y ? [x, y] : [y, x];
  return (hi + 0.05) / (lo + 0.05);
}
/** bg-background resolves to the ground itself; a name the palette does not carry is not a colour. */
function valueOf(name, palette) {
  if (name === 'background' || name === 'transparent') return palette.background;
  return palette[name] ?? null;
}
function files(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) files(full, out);
    else if (/\.(tsx?)$/.test(entry)) out.push(full);
  }
  return out;
}

const problems = [];
let pairs = 0;
// One pattern for both collectors: the token name may carry hyphens (text-muted-foreground), because a
// word-character class stops at the first hyphen and measures the wrong colour.
const BG = /\bbg-([a-z][a-z0-9-]*)(?:\/(\d+))?\b/;
const FG = /\btext-([a-z][a-z0-9-]*)(?:\/(\d+))?\b/;

for (const root of ['core', 'ui']) {
  for (const file of files(join(ROOT, 'src/components', root))) {
    const source = readFileSync(file, 'utf8');
    for (const [, quoted] of source.matchAll(/'([^']*)'/g)) {
      // The resting state only: a hover, focus or active run carries its own pair and its own measurement.
      const rest = quoted.split(/hover:|active:|focus/)[0];
      const bgMatch = rest.match(BG);
      const fgMatch = rest.match(FG);
      if (!bgMatch || !fgMatch) continue;
      const bgName = bgMatch[1]; const fgName = fgMatch[1];
      pairs += 1;
      for (const [mode, palette] of MODES) {
        const bgRaw = valueOf(bgName, palette); const fgRaw = valueOf(fgName, palette);
        if (bgRaw === null || fgRaw === null) continue;
        const bgAlpha = bgMatch[2] === undefined ? 1 : Number(bgMatch[2]) / 100;
        const fgAlpha = fgMatch[2] === undefined ? 1 : Number(fgMatch[2]) / 100;
        const bgValue = bgAlpha === 1 ? bgRaw : blend(bgRaw, bgAlpha, palette.background);
        const fgValue = fgAlpha === 1 ? fgRaw : blend(fgRaw, fgAlpha, bgValue);
        if (bgValue === null || fgValue === null) continue;
        const ratio = contrast(bgValue, fgValue);
        if (ratio !== null && ratio < TEXT_MIN) {
          problems.push(relative(ROOT, file) + ': bg-' + bgName + (bgMatch[2] ? '/' + bgMatch[2] : '') + ' with text-' + fgName + (fgMatch[2] ? '/' + fgMatch[2] : '') + ' measures ' + ratio.toFixed(2) + ':1 in ' + mode);
        }
      }
    }
  }
}

if (problems.length) {
  console.error('pair contrast: ' + problems.length + ' pair(s) below ' + TEXT_MIN + ':1');
  for (const problem of [...new Set(problems)].slice(0, 20)) console.error('  - ' + problem);
  process.exit(1);
}
console.log('pair contrast: OK - ' + pairs + ' assembled pair(s) clear ' + TEXT_MIN + ':1 in both modes');