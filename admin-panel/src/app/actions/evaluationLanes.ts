'use server';

import { revalidatePath } from 'next/cache';

import { prisma } from '@/lib/prisma';
import { ensurePermission } from '@/lib/permissions';
import { recordAudit } from '@/lib/audit';

const MAX_LANE_NAME_LENGTH = 64;
const MAX_REASON_LENGTH = 500;
const LANES_PATH = '/[locale]/evaluation/lanes';

/**
 * Permission split, using the two existing lane keys rather than adding new ones (the
 * permission registry pins their count at 205):
 * - `evaluation:lane_move` administers the lane set — create, reorder, bind a worker — and
 *   moves a submission that already sits in a lane.
 * - `evaluation:lane_assign` places a submission that currently has no lane.
 *
 * WHY the keys appear as string literals at each call site rather than as constants: the
 * permission coverage gate (scripts/coverage/scan.ts) reads keys textually out of each
 * function body, so a key held in a constant is invisible to it and the action is reported
 * as ungated.
 */

export interface ActionResult {
  success: boolean;
  error?: string;
  field?: 'reason' | 'lane' | 'submissionId' | 'workerId';
}

export interface LaneSummary {
  id: number;
  name: string;
  workerId: number | null;
}

function validateReason(reason: string): string | null {
  const trimmed = reason.trim();
  if (trimmed.length === 0) return 'Reason must not be empty';
  if (trimmed.length > MAX_REASON_LENGTH) return `Reason must be at most ${MAX_REASON_LENGTH} characters`;
  return null;
}

function validateLaneName(name: string): string | null {
  const trimmed = name.trim();
  if (trimmed.length === 0) return 'Lane name must not be empty';
  if (trimmed.length > MAX_LANE_NAME_LENGTH) return `Lane name must be at most ${MAX_LANE_NAME_LENGTH} characters`;
  return null;
}

/** Prisma's unique-constraint violation, so a duplicate name reads as a conflict, not a crash. */
function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'P2002';
}

/**
 * Log the real cause server-side and return a generic message.
 *
 * WHY not `error.message`: a driver or Prisma failure carries connection strings, table
 * names and query fragments, none of which belong in a response the browser can read.
 */
function writeFailure(action: string, error: unknown, field?: ActionResult['field']): ActionResult {
  console.error(`Failed to ${action}`, error);
  return { success: false, error: `Could not ${action}`, field };
}

export async function listEvaluationLanes(): Promise<LaneSummary[]> {
  await ensurePermission('evaluation:list');
  const lanes = await prisma.evaluation_lanes.findMany({
    orderBy: [{ sort_order: 'asc' }, { name: 'asc' }],
    select: { id: true, name: true, worker_id: true },
  });
  return lanes.map((lane) => ({ id: lane.id, name: lane.name, workerId: lane.worker_id }));
}

export async function createEvaluationLane(
  name: string,
  workerId: number | null,
  reason: string,
): Promise<ActionResult> {
  await ensurePermission('evaluation:lane_move');

  const reasonError = validateReason(reason);
  if (reasonError !== null) return { success: false, error: reasonError, field: 'reason' };

  const nameError = validateLaneName(name);
  if (nameError !== null) return { success: false, error: nameError, field: 'lane' };

  if (workerId !== null) {
    const worker = await prisma.evaluation_workers.findUnique({ where: { id: workerId }, select: { id: true } });
    if (worker === null) return { success: false, error: 'Worker not found', field: 'workerId' };
  }

  try {
    const highest = await prisma.evaluation_lanes.aggregate({ _max: { sort_order: true } });
    const lane = await prisma.evaluation_lanes.create({
      data: { name: name.trim(), worker_id: workerId, sort_order: (highest._max.sort_order ?? -1) + 1 },
      select: { id: true },
    });
    await recordAudit({
      verb: 'evaluation:lane_create',
      entity: 'evaluation_lane',
      entityId: String(lane.id),
      afterValues: { name: name.trim(), worker_id: workerId, reason: reason.trim() },
      result: 'success',
    });
    revalidatePath(LANES_PATH, 'page');
    return { success: true };
  } catch (error) {
    if (isUniqueViolation(error)) {
      return { success: false, error: 'A lane with that name already exists', field: 'lane' };
    }
    return writeFailure('create lane', error);
  }
}

export async function setEvaluationLaneWorker(
  laneId: number,
  workerId: number | null,
  reason: string,
): Promise<ActionResult> {
  await ensurePermission('evaluation:lane_move');

  const reasonError = validateReason(reason);
  if (reasonError !== null) return { success: false, error: reasonError, field: 'reason' };

  try {
    const lane = await prisma.evaluation_lanes.findUnique({
      where: { id: laneId },
      select: { id: true, worker_id: true },
    });
    if (lane === null) return { success: false, error: 'Lane not found', field: 'lane' };

    if (workerId !== null) {
      const worker = await prisma.evaluation_workers.findUnique({ where: { id: workerId }, select: { id: true } });
      if (worker === null) return { success: false, error: 'Worker not found', field: 'workerId' };
    }

    await prisma.evaluation_lanes.update({ where: { id: laneId }, data: { worker_id: workerId } });
    await recordAudit({
      verb: 'evaluation:lane_worker',
      entity: 'evaluation_lane',
      entityId: String(laneId),
      beforeValues: { worker_id: lane.worker_id },
      afterValues: { worker_id: workerId, reason: reason.trim() },
      result: 'success',
    });
    revalidatePath(LANES_PATH, 'page');
    return { success: true };
  } catch (error) {
    return writeFailure('bind lane worker', error);
  }
}

/**
 * Place a submission in a lane, or clear it back to the unassigned bucket.
 *
 * The permission depends on where the submission is now: taking a submission off the
 * unassigned pile is `lane_assign`, changing an established placement is `lane_move`.
 */
export async function moveEvaluationLane(
  submissionId: number,
  laneId: number | null,
  reason: string,
): Promise<ActionResult> {
  const reasonError = validateReason(reason);
  if (reasonError !== null) return { success: false, error: reasonError, field: 'reason' };

  if (!Number.isInteger(submissionId) || submissionId <= 0) {
    return { success: false, error: 'Invalid submission id', field: 'submissionId' };
  }

  try {
    const submission = await prisma.submissions.findUnique({
      where: { id: submissionId },
      select: { id: true, lane_id: true },
    });
    if (submission === null) return { success: false, error: 'Submission not found', field: 'submissionId' };

    const isFirstPlacement = submission.lane_id === null && laneId !== null;
    // Why two branches rather than one ternary over constants: the coverage gate reads these
    // keys textually, so both must appear literally for the action to count as gated.
    if (isFirstPlacement) {
      await ensurePermission('evaluation:lane_assign');
    } else {
      await ensurePermission('evaluation:lane_move');
    }

    if (laneId !== null) {
      const lane = await prisma.evaluation_lanes.findUnique({ where: { id: laneId }, select: { id: true } });
      if (lane === null) return { success: false, error: 'Lane not found', field: 'lane' };
    }

    await prisma.submissions.update({ where: { id: submissionId }, data: { lane_id: laneId } });
    await recordAudit({
      verb: isFirstPlacement ? 'evaluation:lane_assign' : 'evaluation:lane_move',
      entity: 'submission',
      entityId: String(submissionId),
      beforeValues: { lane_id: submission.lane_id },
      afterValues: { lane_id: laneId, reason: reason.trim() },
      result: 'success',
    });
    revalidatePath(LANES_PATH, 'page');
    return { success: true };
  } catch (error) {
    return writeFailure('move submission between lanes', error);
  }
}
