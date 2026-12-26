import { lanesBoardResponseSchema, type LanesBoardData } from '@/lib/api/contracts';
import { ServerApiError } from '@/lib/api/serverApiFetch';
import { serverApiRequest } from '@/lib/api/serverApiRequest';
import { loadEvaluationLaneBoard } from './evaluation';

export async function loadLanesBoard(): Promise<LanesBoardData> {
  try {
    const body = await serverApiRequest('/api/lanes/board', { schema: lanesBoardResponseSchema });
    return body.board;
  } catch (error) {
    if (!(error instanceof ServerApiError) || (error.status !== 404 && error.status !== 501)) {
      throw error;
    }
    const legacy = await loadEvaluationLaneBoard();
    const lanes = legacy.lanes.map((entry, index) => ({
      id: index + 1,
      name: entry.lane,
      default_for_contest_id: null,
      spillover_lane_id: null,
      max_concurrency: null,
      enabled: true,
    }));
    const laneByName = new Map(lanes.map((lane) => [lane.name, lane.id]));
    const queue = legacy.lanes.flatMap((entry) =>
      entry.items.map((item) => ({
        submissionId: item.submissionId,
        username: item.username,
        taskName: item.taskName,
        contestId: 0,
        submittedAt: item.timestamp,
        laneId: laneByName.get(entry.lane) ?? null,
      })),
    );
    return { lanes, laneWorkers: [], laneRules: [], workerServices: [], queue };
  }
}
