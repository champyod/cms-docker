import { prisma } from '@/lib/prisma';
import { openCountSeries } from '@/lib/count-trends';

/** The window every count trend covers, so two rows never disagree about what "recent" means. */
export const COUNT_TREND_DAYS = 14;

export interface SecurityCountTrends {
  /** Open findings per day, per producer family. */
  readonly openBySource: Readonly<Record<'diun' | 'rootfs' | 'osv' | 'dast', number[]>>;
  /** Open OS updates that carry a fixing version, per day. */
  readonly hostOsUpdates: number[];
  /** Waivers whose review date had passed, per day, until they were ended. */
  readonly expiredWaivers: number[];
}

const EMPTY = (): number[] => new Array<number>(COUNT_TREND_DAYS).fill(0);

/**
 * The per-day series the overview draws, counted from stored timestamps only.
 *
 * WHY a read of its own: the cards are aggregates of "now", and a trend cannot be recovered from an
 * aggregate. This read fetches the two columns that carry time and lets the pure helpers count the
 * window, so the picture is the stored history rather than an impression of it.
 */
export async function readSecurityCountTrends(now: Date = new Date()): Promise<SecurityCountTrends> {
  const windowStart = new Date(now);
  windowStart.setHours(0, 0, 0, 0);
  windowStart.setDate(windowStart.getDate() - (COUNT_TREND_DAYS - 1));

  const [findings, waivers] = await Promise.all([
    prisma.security_findings.findMany({
      where: {
        first_seen: { lte: now },
        OR: [{ resolved_at: null }, { resolved_at: { gt: windowStart } }],
      },
      select: { source: true, first_seen: true, resolved_at: true, available: true },
    }),
    prisma.security_waivers.findMany({
      where: { created_at: { lte: now } },
      select: { review_by: true, ended_at: true },
    }),
  ]);

  const bySource: Record<'diun' | 'rootfs' | 'osv' | 'dast', number[]> = {
    diun: EMPTY(),
    rootfs: EMPTY(),
    osv: EMPTY(),
    dast: EMPTY(),
  };
  for (const source of ['diun', 'rootfs', 'osv', 'dast'] as const) {
    bySource[source] = openCountSeries(
      findings.filter((row) => row.source === source).map((row) => ({ start: row.first_seen, end: row.resolved_at })),
      { days: COUNT_TREND_DAYS, now },
    );
  }

  return {
    openBySource: bySource,
    hostOsUpdates: openCountSeries(
      findings
        .filter((row) => row.source === 'rootfs' && row.available !== null)
        .map((row) => ({ start: row.first_seen, end: row.resolved_at })),
      { days: COUNT_TREND_DAYS, now },
    ),
    expiredWaivers: openCountSeries(
      waivers.map((row) => ({ start: row.review_by, end: row.ended_at })),
      { days: COUNT_TREND_DAYS, now },
    ),
  };
}