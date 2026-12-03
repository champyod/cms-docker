#!/usr/bin/env bun
/**
 * Pair-contrast gate.
 *
 * The token gate measures the pairs the palette declares. It cannot see a pair a COMPONENT assembles:
 * bg-primary-surface with text-primary-foreground was two tokens that each passed their own measurement,
 * and the pair drew white on a pale pink fill at 1.6:1. The default and destructive buttons were invisible
 * in light mode for as long as that pairing shipped. This gate reads the class strings in the primitive
 * layer, resolves the background and the text a string puts together (including a tinted background such as
 * bg-primary/10, blended over the ground), and measures the resting pair in light mode.
 *
 * Usage: bun scripts/__check_pair_contrast.mjs
 * Exit 0 when every assembled pair clears 4.5:1, 1 when it does not.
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
const light = block(/^:root,\s*\n\.light\s*\{/m);
const GROUND = light.background;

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
function valueOf(name) {
  if (name === 'background') return GROUND;
  if (name === 'transparent') return GROUND;
  return light[name] ?? null;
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
const COLOUR = /[a-z][a-z0-9-]*/;
for (const root of ['core', 'ui']) {
  for (const file of files(join(ROOT, 'src/components', root))) {
    const source = readFileSync(file, 'utf8');
    for (const [, quoted] of source.matchAll(/'([^']*)'/g)) {
      // The resting state only: a hover, focus or active run carries its own pair and its own measurement.
      const rest = quoted.split(/hover:|active:|focus/)[0];
      // The token name may carry hyphens (text-muted-foreground); a word-character class would stop at the
      // first hyphen and measure the wrong colour, which is how this gate first reported eleven false pairs.
      const bgMatch = rest.match(/\bbg-([a-z][a-z0-9-]*)(?:\/(\d+))?\b/);
      const fgMatch = rest.match(/\btext-([a-z][a-z0-9-]*)(?:\/(\d+))?\b/);
      if (!bgMatch || !fgMatch) continue;
      const bgName = bgMatch[1]; const fgName = fgMatch[1];
      if (!COLOUR.test(bgName) || !COLOUR.test(fgName)) continue;
      const bgRaw = valueOf(bgName); const fgRaw = valueOf(fgName);
      if (bgRaw === null || fgRaw === null) continue;
      const bgAlpha = bgMatch[2] === undefined ? 1 : Number(bgMatch[2]) / 100;
      const fgAlpha = fgMatch[2] === undefined ? 1 : Number(fgMatch[2]) / 100;
      const bgValue = bgAlpha === 1 ? bgRaw : blend(bgRaw, bgAlpha, GROUND);
      const fgValue = fgAlpha === 1 ? fgRaw : blend(fgRaw, fgAlpha, bgValue);
      if (bgValue === null || fgValue === null) continue;
      pairs += 1;
      const ratio = contrast(bgValue, fgValue);
      if (ratio !== null && ratio < TEXT_MIN) {
        problems.push(relative(ROOT, file) + ': bg-' + bgName + (bgMatch[2] ? '/' + bgMatch[2] : '') + ' with text-' + fgName + (fgMatch[2] ? '/' + fgMatch[2] : '') + ' measures ' + ratio.toFixed(2) + ':1');
      }
    }
  }
}

if (problems.length) {
  console.error('pair contrast: ' + problems.length + ' pair(s) below ' + TEXT_MIN + ':1');
  for (const problem of [...new Set(problems)].slice(0, 20)) console.error('  - ' + problem);
  process.exit(1);
}
console.log('pair contrast: OK - ' + pairs + ' assembled pair(s) clear ' + TEXT_MIN + ':1 in light mode');