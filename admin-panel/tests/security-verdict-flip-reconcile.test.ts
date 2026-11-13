import type { Prisma } from '@prisma/client';
import { describe, expect, it } from 'vitest';

import { reconcileFlips } from '@/lib/security/verdict-flip';

/**
 * The flips no ingest can see.
 *
 * WHY a store and not spies: the rule is "a live waiver covers this row and nothing recorded it",
 * and a mock that answers the question would assert itself. The fake below keeps the three tables
 * the rule reads and filters them the way the caller's `where` claims to, so a wrong predicate
 * shows up as a missing or extra row rather than as a passed assertion.
 */

const NOW = new Date('2026-11-13T12:00:00.000Z');

interface FindingRow {
  id: number;
  source: string;
  key: string;
  title: string | null;
  host: string | null;
  severity: string | null;
  reachability: string;
  resolved_at: Date | null;
}

interface WaiverRow {
  id: number;
  source: string;
  match: string;
  ended_at: Date | null;
}

interface FlipRow {
  finding_id: number;
  host: string | null;
  severity: string | null;
  finding_key: string;
  from_verdict: string;
  waiver_id: number;
  flipped_at: Date;
  cleared_at: Date | null;
}

interface Seed {
  readonly findings?: readonly FindingRow[];
  readonly waivers?: readonly WaiverRow[];
  readonly flips?: readonly FlipRow[];
}

function findingRow(id: number, key: string, reachability: string, extra: Partial<FindingRow> = {}): FindingRow {
  return {
    id,
    source: 'rootfs',
    key,
    title: `${key} in an image layer`,
    host: 'como-main',
    severity: 'HIGH',
    reachability,
    resolved_at: null,
    ...extra,
  };
}

function store(seed: Seed) {
  const findings = [...(seed.findings ?? [])];
  const waivers = [...(seed.waivers ?? [])];
  const flips = [...(seed.flips ?? [])];
  let findingReads = 0;

  const client = {
    security_waivers: {
      findMany: async (args: { where: { ended_at: null; source: string } }) =>
        waivers.filter((row) => row.ended_at === null && row.source === args.where.source),
    },
    security_findings: {
      findMany: async (args: { where: { AND: readonly unknown[] } }) => {
        findingReads += 1;
        // The real predicate narrows to reachable + unresolved; the shared rule decides the rest.
        const where = JSON.stringify(args.where);
        expect(where).toContain('"reachable"');
        // `flip: { is: null }` is the clause the reconcile adds: the row must not be recorded yet.
        const unrecordedOnly = where.includes('"flip"');
        return findings.filter(
          (row) =>
            row.reachability === 'reachable' &&
            row.resolved_at === null &&
            (!unrecordedOnly || !flips.some((flip) => flip.finding_id === row.id)),
        );
      },
    },
    security_finding_flips: {
      createMany: async (args: { data: readonly FlipRow[]; skipDuplicates: boolean }) => {
        let count = 0;
        for (const row of args.data) {
          if (args.skipDuplicates && flips.some((held) => held.finding_id === row.finding_id)) continue;
          flips.push({ ...row });
          count += 1;
        }
        return { count };
      },
      updateMany: async (args: {
        where: { cleared_at: null; finding: { source: string } };
        data: { cleared_at: Date };
      }) => {
        let count = 0;
        for (const row of flips) {
          if (row.cleared_at !== null) continue;
          const source = findings.find((candidate) => candidate.id === row.finding_id);
          if (source === undefined || source.source !== args.where.finding.source) continue;
          if (source.reachability === 'reachable' && source.resolved_at === null) continue;
          row.cleared_at = args.data.cleared_at;
          count += 1;
        }
        return { count };
      },
    },
  };

  return {
    client: client as unknown as Prisma.TransactionClient,
    flips,
    reads: () => findingReads,
  };
}

describe('reconcileFlips', () => {
  it('opens the flips an ingest never saw, and leaves an uncovered row alone', async () => {
    const fake = store({
      findings: [findingRow(1, 'CVE-2026-1', 'reachable'), findingRow(2, 'CVE-2026-2', 'reachable')],
      waivers: [{ id: 9, source: 'rootfs', match: 'CVE-2026-1', ended_at: null }],
    });

    const result = await reconcileFlips(fake.client, 'rootfs', NOW);

    expect(result).toEqual({ opened: 1, cleared: 0 });
    expect(fake.flips).toEqual([
      {
        finding_id: 1,
        host: 'como-main',
        severity: 'HIGH',
        finding_key: 'CVE-2026-1',
        from_verdict: 'unknown',
        waiver_id: 9,
        flipped_at: NOW,
        cleared_at: null,
      },
    ]);
  });

  it('is idempotent: the second completed run opens nothing', async () => {
    const fake = store({
      findings: [findingRow(1, 'CVE-2026-1', 'reachable')],
      waivers: [{ id: 9, source: 'rootfs', match: 'CVE-2026-1', ended_at: null }],
    });

    await reconcileFlips(fake.client, 'rootfs', NOW);
    const second = await reconcileFlips(fake.client, 'rootfs', NOW);

    expect(second).toEqual({ opened: 0, cleared: 0 });
    expect(fake.flips).toHaveLength(1);
  });

  it('clears a flip whose row stopped being reachable', async () => {
    const fake = store({
      findings: [findingRow(1, 'CVE-2026-1', 'unreachable')],
      waivers: [{ id: 9, source: 'rootfs', match: 'CVE-2026-1', ended_at: null }],
      flips: [
        {
          finding_id: 1,
          host: 'como-main',
          severity: 'HIGH',
          finding_key: 'CVE-2026-1',
          from_verdict: 'unreachable',
          waiver_id: 9,
          flipped_at: new Date('2026-11-01T00:00:00.000Z'),
          cleared_at: null,
        },
      ],
    });

    const result = await reconcileFlips(fake.client, 'rootfs', NOW);

    expect(result).toEqual({ opened: 0, cleared: 1 });
    expect(fake.flips[0]?.cleared_at).toEqual(NOW);
  });

  it('reads no finding when the source has no live waiver', async () => {
    const fake = store({
      findings: [findingRow(1, 'CVE-2026-1', 'reachable')],
      waivers: [],
    });

    const result = await reconcileFlips(fake.client, 'rootfs', NOW);

    expect(result).toEqual({ opened: 0, cleared: 0 });
    expect(fake.reads()).toBe(0);
    expect(fake.flips).toHaveLength(0);
  });
});
