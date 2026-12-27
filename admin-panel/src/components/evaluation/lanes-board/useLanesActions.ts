'use client';

import { useCallback } from 'react';

import type {
  LaneRule,
  LaneRuleCreateRequest,
  LaneUpdateRequest,
  LanesBoardData,
} from '@/lib/api/contracts';
import { authCoordinator } from '@/lib/auth/authCoordinator';
import { usePendingAction } from '@/lib/auth/usePendingAction';
import { nextTempRuleId, ruleToInput } from './board-cache';
import type { BoardCacheBridge } from './lanes-types';
import { useLanesMutations } from './useLanesMutations';

export const LANES_PENDING_MOVE_KEY = 'lanes-board-move';

interface LanesPendingMove {
  readonly submissionId: number;
  readonly laneId: number | null;
  readonly fromLaneId: number | null;
  readonly label: string;
}

function isInterrupted(error: unknown): boolean {
  if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'session_expired') {
    return true;
  }
  const message = error instanceof Error ? error.message : '';
  return /session|unauthori[sz]ed|sign.?in|login|401/i.test(message);
}

export function useLanesActions(board: LanesBoardData, bridge: BoardCacheBridge) {
  const { setFeedback, setUndo } = bridge;
  const { pending: pendingMove, clear: clearPendingMove } = usePendingAction<LanesPendingMove>(LANES_PENDING_MOVE_KEY);
  const {
    workerMutation,
    ruleCreateMutation,
    ruleDeleteMutation,
    laneUpdateMutation,
    submissionMutation,
    busy,
  } = useLanesMutations(bridge);

  const assignWorker = useCallback(async (
    laneId: number,
    workerServiceId: number,
    assigned: boolean,
    label: string,
  ): Promise<void> => {
    try {
      const vars = { laneId, workerServiceId, assigned };
      await workerMutation.mutateAsync(vars);
      setFeedback(null);
      setUndo({
        label,
        run: async () => {
          await workerMutation.mutateAsync({ ...vars, assigned: !assigned });
        },
      });
    } catch {
      setUndo(null);
    }
  }, [workerMutation, setFeedback, setUndo]);

  const removeWorker = useCallback((laneId: number, workerServiceId: number, label: string): Promise<void> =>
    assignWorker(laneId, workerServiceId, false, label), [assignWorker]);

  const createRule = useCallback(async (
    laneId: number,
    input: LaneRuleCreateRequest,
    label: string,
  ): Promise<LaneRule | null> => {
    const tempId = nextTempRuleId(board);
    try {
      const rule = await ruleCreateMutation.mutateAsync({ laneId, input, tempId });
      setFeedback(null);
      setUndo({
        label,
        run: async () => {
          await ruleDeleteMutation.mutateAsync({ ruleId: rule.id });
        },
      });
      return rule;
    } catch {
      setUndo(null);
      return null;
    }
  }, [board, ruleCreateMutation, ruleDeleteMutation, setFeedback, setUndo]);

  const removeRule = useCallback(async (rule: LaneRule, label: string): Promise<void> => {
    try {
      await ruleDeleteMutation.mutateAsync({ ruleId: rule.id });
      setFeedback(null);
      setUndo({
        label,
        run: async () => {
          await ruleCreateMutation.mutateAsync({
            laneId: rule.lane_id,
            input: ruleToInput(rule),
            tempId: nextTempRuleId(board),
          });
        },
      });
    } catch {
      setUndo(null);
    }
  }, [board, ruleDeleteMutation, ruleCreateMutation, setFeedback, setUndo]);

  const updateLaneFields = useCallback(async (
    laneId: number,
    update: LaneUpdateRequest,
    label: string,
  ): Promise<void> => {
    const previous = board.lanes.find((lane) => lane.id === laneId);
    try {
      await laneUpdateMutation.mutateAsync({ laneId, update });
      setFeedback(null);
      if (previous !== undefined) {
        setUndo({
          label,
          run: async () => {
            await laneUpdateMutation.mutateAsync({
              laneId,
              update: {
                name: previous.name,
                default_for_contest_id: previous.default_for_contest_id,
                spillover_lane_id: previous.spillover_lane_id,
                max_concurrency: previous.max_concurrency,
                enabled: previous.enabled,
              },
            });
          },
        });
      }
    } catch {
      setUndo(null);
    }
  }, [board, laneUpdateMutation, setFeedback, setUndo]);

  const assignSubmission = useCallback(async (
    submissionId: number,
    laneId: number,
    fromLaneId: number | null,
    label: string,
  ): Promise<void> => {
    authCoordinator.savePendingAction(
      LANES_PENDING_MOVE_KEY,
      { label, data: { submissionId, laneId, fromLaneId, label } as LanesPendingMove },
    );
    try {
      await submissionMutation.mutateAsync({ submissionId, laneId });
      clearPendingMove();
      setFeedback(null);
      setUndo({
        label,
        run: async () => {
          await submissionMutation.mutateAsync({ submissionId, laneId: fromLaneId });
        },
      });
    } catch (error) {
      if (!isInterrupted(error)) clearPendingMove();
      setUndo(null);
    }
  }, [submissionMutation, clearPendingMove, setFeedback, setUndo]);

  const unassignSubmission = useCallback(async (
    submissionId: number,
    fromLaneId: number,
    label: string,
  ): Promise<void> => {
    authCoordinator.savePendingAction(
      LANES_PENDING_MOVE_KEY,
      { label, data: { submissionId, laneId: null, fromLaneId, label } as LanesPendingMove },
    );
    try {
      await submissionMutation.mutateAsync({ submissionId, laneId: null });
      clearPendingMove();
      setFeedback(null);
      setUndo({
        label,
        run: async () => {
          await submissionMutation.mutateAsync({ submissionId, laneId: fromLaneId });
        },
      });
    } catch (error) {
      if (!isInterrupted(error)) clearPendingMove();
      setUndo(null);
    }
  }, [submissionMutation, clearPendingMove, setFeedback, setUndo]);

  const resumeMove = useCallback(async (): Promise<void> => {
    if (pendingMove === null) return;
    const move = pendingMove.data.data;
    try {
      await submissionMutation.mutateAsync({ submissionId: move.submissionId, laneId: move.laneId });
      clearPendingMove();
      setFeedback(null);
      setUndo({
        label: move.label,
        run: async () => {
          await submissionMutation.mutateAsync({ submissionId: move.submissionId, laneId: move.fromLaneId });
        },
      });
    } catch {
      // The bar stays until the admin confirms again or discards it.
    }
  }, [pendingMove, submissionMutation, clearPendingMove, setFeedback, setUndo]);

  const discardMove = useCallback((): void => {
    clearPendingMove();
    setFeedback(null);
  }, [clearPendingMove, setFeedback]);

  return {
    busy,
    assignWorker,
    removeWorker,
    createRule,
    removeRule,
    updateLaneFields,
    assignSubmission,
    unassignSubmission,
    pendingMove,
    resumeMove,
    discardMove,
  };
}
