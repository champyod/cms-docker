import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * CVE-2026-140097 (vite, fixed 8.3.7) is feed-blind: OSV returns nothing for vite@8.3.5 and
 * `bun audit` is silent at every level, so the audit cannot redden a tree that resolves it.
 * The `overrides` entry is the only control that exists, and a lockfile regeneration would
 * quietly resolve 8.3.5 again while the audit stays green — this test makes that red.
 */
const PANEL = join(__dirname, '..');
const MANIFEST = join(PANEL, 'package.json');
const LOCKFILE = join(PANEL, 'bun.lock');
const FIXED_IN = '8.3.7';

// WHY numeric: a lexical compare orders "8.3.10" below "8.3.7", so the guard would reject the
// very upgrades that are above the fixed version.
const versionAtLeast = (actual: string, floor: string): boolean => {
  const actualParts = actual.split('.').map(Number);
  const floorParts = floor.split('.').map(Number);
  const length = Math.max(actualParts.length, floorParts.length);

  for (let index = 0; index < length; index += 1) {
    const actualPart = actualParts[index] ?? 0;
    const floorPart = floorParts[index] ?? 0;
    if (actualPart !== floorPart) return actualPart > floorPart;
  }
  return true;
};

const resolvedVite = (lockfile: string): string => {
  const entry = lockfile.match(/"vite": \["vite@([0-9.]+)"/);
  if (!entry) throw new Error('bun.lock has no resolved vite entry');
  return entry[1];
};

describe('the feed-blind vite advisory stays pinned', () => {
  it('keeps the override that makes 8.3.5 unrepresentable', () => {
    const manifest = JSON.parse(readFileSync(MANIFEST, 'utf8')) as {
      overrides?: Record<string, string>;
    };

    // WHY exact: a range cannot prove which version a future install picks, and the audit will
    // stay silent if it picks 8.3.5.
    expect(manifest.overrides?.vite).toBe('8.3.8');
  });

  it('resolves vite at or above the fixed 8.3.7', () => {
    const resolved = resolvedVite(readFileSync(LOCKFILE, 'utf8'));

    expect(versionAtLeast('8.3.10', FIXED_IN)).toBe(true);
    expect(versionAtLeast(resolved, FIXED_IN)).toBe(true);
  });
});
