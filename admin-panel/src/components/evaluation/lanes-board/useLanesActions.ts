'use client';

import { useCallback } from 'react';

import type {
  LaneRule,
  LaneRuleCreateRequest,
  LaneUpdateRequest,
  LanesBoardData,
} from '@/lib/api/contracts';
import { nextTempRuleId, ruleToInput } from './board-cache';
import type { BoardCacheBridge } from './lanes-types';
import { useLanesMutations } from './useLanesMutations';

export function useLanesActions(board: LanesBoardData, bridge: BoardCacheBridge) {
  const { setFeedback, setUndo } = bridge;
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
    try {
      await submissionMutation.mutateAsync({ submissionId, laneId });
      setFeedback(null);
      setUndo({
        label,
        run: async () => {
          await submissionMutation.mutateAsync({ submissionId, laneId: fromLaneId });
        },
      });
    } catch {
      setUndo(null);
    }
  }, [submissionMutation, setFeedback, setUndo]);

  const unassignSubmission = useCallback(async (
    submissionId: number,
    fromLaneId: number,
    label: string,
  ): Promise<void> => {
    try {
      await submissionMutation.mutateAsync({ submissionId, laneId: null });
      setFeedback(null);
      setUndo({
        label,
        run: async () => {
          await submissionMutation.mutateAsync({ submissionId, laneId: fromLaneId });
        },
      });
    } catch {
      setUndo(null);
    }
  }, [submissionMutation, setFeedback, setUndo]);

  return {
    busy,
    assignWorker,
    removeWorker,
    createRule,
    removeRule,
    updateLaneFields,
    assignSubmission,
    unassignSubmission,
  };
}
