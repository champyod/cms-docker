import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const require_ = createRequire(import.meta.url);
const panelRoot = process.cwd();
const CORRECTION_SCRIPT = join('scripts', 'name-405-methods.mjs');

/**
 * The App Router 405 names no methods while its OPTIONS computes the set; the correction reaches
 * the precompiled bundles the build loads, and this guard fails when an upgrade moves the code.
 */
function nextVersion(): string {
  return (require_('next/package.json') as { version: string }).version;
}

function runtimeBundles(): string[] {
  const directory = join(panelRoot, 'node_modules', 'next', 'dist', 'compiled', 'next-server');
  return readdirSync(directory)
    .filter((name) => name.startsWith('app-route') && name.endsWith('.js'))
    .map((name) => join(directory, name));
}

describe('the correction for the App Router 405', () => {
  it('is wired into the build for the installed version', () => {
    const manifest = JSON.parse(readFileSync(join(panelRoot, 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>;
      scripts?: Record<string, string>;
    };
    const installed = nextVersion();
    expect(manifest.dependencies?.next, 'next is a direct dependency').toBeDefined();
    expect(manifest.dependencies?.next, 'the dependency is pinned exactly').toBe(installed);
    expect(manifest.scripts?.prebuild, 'the correction runs before every build').toContain(
      'name-405-methods.mjs'
    );
    expect(existsSync(join(panelRoot, CORRECTION_SCRIPT)), CORRECTION_SCRIPT).toBe(true);
  });

  it('reaches every precompiled app-route runtime bundle', () => {
    const bundles = runtimeBundles();
    expect(bundles.length, 'app-route runtime bundles found').toBeGreaterThan(0);
    for (const bundle of bundles) {
      const source = readFileSync(bundle, 'utf8');
      expect(source, `${bundle}: 405 answers with an Allow header`).toContain(
        'status:405,headers:{Allow:'
      );
      expect(source, `${bundle}: no 405 left without a method set`).not.toContain('status:405}');
    }
  });
});
