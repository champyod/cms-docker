'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';

import {
  assignLaneWorker,
  assignSubmissionToLane,
  createLaneRule,
  deleteLaneRule,
  updateLane,
} from '@/lib/api/lanes';
import type { LaneRule, LanesBoardData } from '@/lib/api/contracts';
import {
  applySubmission,
  applyWorker,
  type LaneUpdateVars,
  type RuleCreateVars,
  type RuleDeleteVars,
  type SubmissionVars,
  type WorkerVars,
} from './board-cache';
import { LANES_QUERY_KEY, messageOf, type BoardCacheBridge } from './lanes-types';

export function useLanesMutations(bridge: BoardCacheBridge) {
  const queryClient = useQueryClient();
  const { setBoard, resetBoard, setFeedback } = bridge;

  const workerMutation = useMutation({
    mutationFn: (vars: WorkerVars) => assignLaneWorker(vars.laneId, vars.workerServiceId, vars.assigned),
    onMutate: async (vars) => {
      await queryClient.cancelQueries({ queryKey: LANES_QUERY_KEY });
      const previous = queryClient.getQueryData<LanesBoardData>(LANES_QUERY_KEY);
      setBoard((current) => applyWorker(current, vars));
      return { previous };
    },
    onError: (error, _vars, context) => {
      resetBoard(context?.previous);
      setFeedback({ tone: 'error', message: messageOf(error) });
    },
  });

  const ruleCreateMutation = useMutation({
    mutationFn: (vars: RuleCreateVars) => createLaneRule(vars.laneId, vars.input),
    onMutate: async (vars) => {
      await queryClient.cancelQueries({ queryKey: LANES_QUERY_KEY });
      const previous = queryClient.getQueryData<LanesBoardData>(LANES_QUERY_KEY);
      const optimistic: LaneRule = {
        id: vars.tempId,
        lane_id: vars.laneId,
        scope: vars.input.scope,
        submission_id: vars.input.submission_id ?? null,
        user_id: vars.input.user_id ?? null,
        team_id: vars.input.team_id ?? null,
        task_id: vars.input.task_id ?? null,
        contest_id: vars.input.contest_id ?? null,
        priority: vars.input.priority ?? 1,
        enabled: vars.input.enabled ?? true,
      };
      setBoard((current) => ({ ...current, laneRules: [...current.laneRules, optimistic] }));
      return { previous };
    },
    onError: (error, _vars, context) => {
      resetBoard(context?.previous);
      setFeedback({ tone: 'error', message: messageOf(error) });
    },
    onSuccess: (rule, vars) => {
      setBoard((current) => ({
        ...current,
        laneRules: current.laneRules.map((row) => (row.id === vars.tempId ? rule : row)),
      }));
    },
  });

  const ruleDeleteMutation = useMutation({
    mutationFn: (vars: RuleDeleteVars) => deleteLaneRule(vars.ruleId),
    onMutate: async (vars) => {
      await queryClient.cancelQueries({ queryKey: LANES_QUERY_KEY });
      const previous = queryClient.getQueryData<LanesBoardData>(LANES_QUERY_KEY);
      setBoard((current) => ({
        ...current,
        laneRules: current.laneRules.filter((rule) => rule.id !== vars.ruleId),
      }));
      return { previous };
    },
    onError: (error, _vars, context) => {
      resetBoard(context?.previous);
      setFeedback({ tone: 'error', message: messageOf(error) });
    },
  });

  const laneUpdateMutation = useMutation({
    mutationFn: (vars: LaneUpdateVars) => updateLane(vars.laneId, vars.update),
    onMutate: async (vars) => {
      await queryClient.cancelQueries({ queryKey: LANES_QUERY_KEY });
      const previous = queryClient.getQueryData<LanesBoardData>(LANES_QUERY_KEY);
      setBoard((current) => ({
        ...current,
        lanes: current.lanes.map((lane) => (lane.id === vars.laneId ? { ...lane, ...vars.update } : lane)),
      }));
      return { previous };
    },
    onError: (error, _vars, context) => {
      resetBoard(context?.previous);
      setFeedback({ tone: 'error', message: messageOf(error) });
    },
    onSuccess: (lane) => {
      setBoard((current) => ({
        ...current,
        lanes: current.lanes.map((row) => (row.id === lane.id ? lane : row)),
      }));
    },
  });

  const submissionMutation = useMutation({
    mutationFn: (vars: SubmissionVars) => assignSubmissionToLane(vars.submissionId, vars.laneId),
    onMutate: async (vars) => {
      await queryClient.cancelQueries({ queryKey: LANES_QUERY_KEY });
      const previous = queryClient.getQueryData<LanesBoardData>(LANES_QUERY_KEY);
      setBoard((current) => applySubmission(current, vars));
      return { previous };
    },
    onError: (error, _vars, context) => {
      resetBoard(context?.previous);
      setFeedback({ tone: 'error', message: messageOf(error) });
    },
  });

  const busy = workerMutation.isPending || ruleCreateMutation.isPending ||
    ruleDeleteMutation.isPending || laneUpdateMutation.isPending || submissionMutation.isPending;

  return { workerMutation, ruleCreateMutation, ruleDeleteMutation, laneUpdateMutation, submissionMutation, busy };
}
