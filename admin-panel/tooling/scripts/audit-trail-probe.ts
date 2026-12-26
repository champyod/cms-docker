#!/usr/bin/env bun
/**
 * Runtime probe for the audit-trail failure path.
 *
 * WHY a real database: the defect was a swallowed INSERT error, so only an actual refusal
 * proves the caller now reports failure. The probe drives the panel's own recordAudit inside
 * the actor scope the scheduler uses, and the refusal is produced by the audit_log append
 * policy — the row is filed under a different admin than the stamped actor — not by a mock.
 *
 * Usage, from admin-panel/ against a migrated database:
 *   DATABASE_URL=postgresql://... bun run scripts/audit-trail-probe.ts --expect-failure
 *   DATABASE_URL=postgresql://... bun run scripts/audit-trail-probe.ts --expect-success
 *
 * --expect-failure exits 0 only when the action reports failure and the cause is the policy's
 * row-level-security refusal. --expect-success is the negative control.
 *
 * --expect-refusal-row proves the other half of the trail: a refused administrative action files a
 * failure row, and the audit page's own query returns it first, timestamped today. F-802 found the
 * page six days stale on a day an administrator had acted, because every recordAudit call site sits
 * on a mutation's success path and a refusal wrote nothing.
 */
import { AuditTrailUnavailableError, recordAudit, recordRefusal } from '@/lib/audit';
import { withActor } from '@/lib/db-actor';

type ActionResult = { success: true } | { success: false; error: string; cause: unknown };

const STAMPED_ACTOR = Number.parseInt(process.env.AUDIT_PROBE_ACTOR ?? '1', 10);

/** The shape every panel call site uses: the audit write inside the mutation's try. */
async function actionWritingAudit(actorId: number): Promise<ActionResult> {
  try {
    await recordAudit({ actorId, verb: 'probe:audit-trail', entity: 'probe', result: 'success' });
    return { success: true };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : String(error),
      cause: error instanceof AuditTrailUnavailableError ? error.cause : error,
    };
  }
}

async function refusalRowProbe(actorId: number): Promise<void> {
  const { prisma } = await import('@/lib/prisma');
  await withActor({ kind: 'admin', id: actorId }, () =>
    recordRefusal({ verb: 'user:create', entity: 'user', reason: 'Username is required' }),
  );

  // The audit page's own query: newest first, page views hidden, the columns it renders.
  const rows = await withActor({ kind: 'admin', id: actorId }, () =>
    prisma.audit_log.findMany({
      where: { NOT: { verb: { endsWith: ':view' } } },
      orderBy: { id: 'desc' },
      take: 5,
      select: { id: true, verb: true, result: true, reason: true, timestamp: true },
    }),
  );

  const newest = rows[0];
  if (newest === undefined) throw new Error('the trail holds no row after the refusal');
  if (newest.verb !== 'user:create' || newest.result !== 'failure') {
    throw new Error('the page query returned ' + newest.verb + '/' + newest.result + ' first');
  }
  const today = new Date().toISOString().slice(0, 10);
  const written = newest.timestamp.toISOString().slice(0, 10);
  if (written !== today) throw new Error('the row is dated ' + written + ', not today (' + today + ')');
  console.log(
    'PASS a refused action is on the trail: #' + String(newest.id) + ' ' + newest.verb +
      ' ' + newest.result + ' · ' + newest.timestamp.toISOString() + ' · ' + String(newest.reason),
  );
}

async function main(): Promise<void> {
  if (!Number.isInteger(STAMPED_ACTOR) || STAMPED_ACTOR <= 0) {
    throw new Error('AUDIT_PROBE_ACTOR must be a positive integer, got ' + String(process.env.AUDIT_PROBE_ACTOR));
  }

  if (process.argv.includes('--expect-refusal-row')) {
    await refusalRowProbe(STAMPED_ACTOR);
    return;
  }

  const expectSuccess = process.argv.includes('--expect-success');
  const filedUnder = expectSuccess ? STAMPED_ACTOR : STAMPED_ACTOR + 1;
  const result = await withActor({ kind: 'admin', id: STAMPED_ACTOR }, () => actionWritingAudit(filedUnder));

  if (expectSuccess) {
    if (!result.success) throw new Error('the control write was refused: ' + result.error);
    console.log('PASS the action succeeds when the trail commits (actor ' + STAMPED_ACTOR + ')');
    return;
  }

  if (result.success) {
    throw new Error('the action reported success although the audit row was refused — the swallow is back');
  }
  if (!String(result.cause).toLowerCase().includes('row-level security')) {
    throw new Error('the refusal was not the audit_log policy (cause: ' + String(result.cause) + ')');
  }
  if (!result.error.includes('audit trail could not be written')) {
    throw new Error("the action's failure did not name the trail: " + result.error);
  }
  console.log('PASS the refused audit write fails the action: ' + result.error);
}

main().catch((error: unknown) => {
  console.error('FAIL ' + (error instanceof Error ? error.message : String(error)));
  process.exit(1);
});
