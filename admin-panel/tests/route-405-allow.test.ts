import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { namedBundles, isNamed, withMethodSet } from '../scripts/name-405-methods.mjs';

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
    const bundles = namedBundles();
    expect(bundles.length, 'app-route runtime bundles found').toBeGreaterThan(0);
    for (const bundle of bundles) {
      const source = readFileSync(bundle, 'utf8');
      expect(isNamed(source), `${bundle}: 405 answers with an Allow header`).toBe(true);
      expect(source, `${bundle}: no 405 left without a method set`).not.toContain('status:405}');
    }
  });

  it('rewrites the bare 405 it still finds, and refuses a form it does not know', () => {
    const bare =
      'function rw(){return new Response(null,{status:405})}function rx(e){let t=tV.reduce((t,r)=>({...t,[r]:e[r]??rw}),{}),r=new Set(tV.filter(t=>e[t]));';
    expect(withMethodSet('bundle.js', bare)).toContain('status:405,headers:{Allow:');
    expect(() => withMethodSet('bundle.js', 'function rw(){return null}')).toThrow(/bundle\.js/);
  });
});
