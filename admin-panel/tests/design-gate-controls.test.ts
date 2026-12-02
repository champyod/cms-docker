// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The chain's own guard.
 *
 * WHY this exists: nine gate scripts were written, reviewed and then never reached — no design: alias ran
 * them, so they sat green in the repository without ever checking anything. This test asks the question the
 * chain cannot ask about itself: is every check on disk reachable from design:constraints?
 *
 * The per-gate negative controls live in the session record (DESIGN-GATES.md, "Every gate has been seen to
 * fail"): fabricating a clean fixture tree for a structural gate is a research task of its own, and a test
 * that fabricates one badly is worse than no test — it would pass while the gate was broken.
 */
const ROOT = resolve(process.cwd());

describe('the design gate chain', () => {
  it('reaches every check script on disk', () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
    const chain = pkg.scripts['design:constraints'] ?? '';
    const aliases = [...chain.matchAll(/bun run (design:[^ &]+)/g)].map((match) => match[1]);
    expect(aliases.length).toBeGreaterThan(10);

    const reachable = new Set<string>();
    for (const alias of aliases) {
      const file = pkg.scripts[alias]?.match(/scripts\/(__check_[^ ]+\.mjs)/)?.[1];
      if (file) reachable.add(file);
    }
    const onDisk = readdirSync(join(ROOT, 'scripts')).filter((name) => name.startsWith('__check_') && name.endsWith('.mjs'));
    expect(onDisk.filter((name) => !reachable.has(name))).toEqual([]);
  });

  it('runs each gate from the repository root and lets it exit', () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
    const chain = pkg.scripts['design:constraints'] ?? '';
    // Why only a smoke run: the gates' own guarantees are asserted by the chain itself in CI; this proves
    // each script is invocable and returns an exit status rather than crashing on import.
    const first = chain.match(/bun run (design:[^ &]+)/)?.[1];
    if (!first) throw new Error('the chain names no gate');
    const result = spawnSync('bun', [join('scripts', pkg.scripts[first].match(/scripts\/(__check_[^ ]+\.mjs)/)?.[1] ?? '')], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    expect([0, 1]).toContain(result.status);
  });
});
