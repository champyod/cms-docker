import { describe, expect, it } from 'vitest';

import { buildPatchingCards, type PatchingFindingCounts } from '@/lib/security/patching';
import {
  renderTrivyIgnore,
  waiverGateFailure,
  type WaiverExport,
  type WaiverRecord,
} from '@/lib/security/waiver-gate';

const NOW = new Date('2026-11-29T00:00:00.000Z');
const LAPSED = '2026-10-01T00:00:00.000Z';
const LIVE = '2027-01-31T00:00:00.000Z';

const NOTHING_UNRESOLVED: PatchingFindingCounts = {
  bySource: { rootfs: 0, osv: 0, diun: 0, dast: 0 },
  rootfsWithAvailable: 0,
};

function waiver(overrides: Partial<WaiverRecord> = {}): WaiverRecord {
  return {
    id: 1,
    source: 'rootfs',
    match: 'CVE-2026-1',
    reason: 'vendor backport pending',
    reviewBy: LIVE,
    createdAt: '2026-10-01T00:00:00.000Z',
    createdBy: 7,
    createdByName: 'root',
    endedAt: null,
    ...overrides,
  };
}

function exportOf(waivers: readonly WaiverRecord[]): WaiverExport {
  return { version: 1, generatedAt: '2026-11-28T00:00:00.000Z', waivers };
}

/**
 * C2 was filed as "the card counts a waiver whose finding already resolved". That is only a
 * defect if a lapsed waiver still suppresses something; it does not. This suite ties the two
 * sides together so neither can drift: the number counts decisions past review, and a decision
 * past review is absent from the ignore file and named by the gate.
 */
describe('the expired-waiver number means lapsed decisions, not suppressed findings', () => {
  it('counts a past-review waiver although no finding input exists to be suppressed', () => {
    const cards = buildPatchingCards(
      NOTHING_UNRESOLVED,
      [{ ended_at: null, review_by: new Date(LAPSED) }],
      NOW,
    );
    expect(cards.expiredWaivers).toBe(1);
    // Not written to the ignore file: nothing is suppressed once the review date has passed.
    expect(renderTrivyIgnore([waiver({ reviewBy: LAPSED })], NOW)).not.toContain('CVE-2026-1');
    // The gate fails on exactly that decision, which is the set the card counts.
    const failure = waiverGateFailure(exportOf([waiver({ reviewBy: LAPSED })]), NOW);
    expect(failure).toContain('CVE-2026-1');
    expect(failure).toContain('Nothing is suppressed');
  });

  it('counts nothing while the waiver is live, and the ignore file names it', () => {
    const cards = buildPatchingCards(
      NOTHING_UNRESOLVED,
      [{ ended_at: null, review_by: new Date(LIVE) }],
      NOW,
    );
    expect(cards.expiredWaivers).toBe(0);
    expect(renderTrivyIgnore([waiver()], NOW)).toContain('CVE-2026-1');
    expect(waiverGateFailure(exportOf([waiver()]), NOW)).toBeNull();
  });

  it('does not count an ended waiver, which is no longer a decision', () => {
    const cards = buildPatchingCards(
      NOTHING_UNRESOLVED,
      [{ ended_at: new Date('2026-10-20T00:00:00.000Z'), review_by: new Date(LAPSED) }],
      NOW,
    );
    expect(cards.expiredWaivers).toBe(0);
  });
});
