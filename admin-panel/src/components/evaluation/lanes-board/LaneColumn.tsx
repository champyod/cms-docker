'use client';

import { useDroppable } from '@dnd-kit/react';
import { motion, useReducedMotion } from 'motion/react';

import type {
  LaneRecord,
  LaneRule,
  LanesBoardData,
  QueuedSubmission,
  WorkerNodeView,
} from '@/lib/api/contracts';
import { interpolate } from '@/lib/interpolate';
import { LaneSubmissionCard } from './draggables';
import { laneQueue, laneRulesFor, laneWorkersFor, ruleSelectors } from './lanes-model';
import type { LanesCopy } from './lanes-types';

interface LaneColumnProps {
  readonly board: LanesBoardData;
  readonly lane: LaneRecord;
  readonly copy: LanesCopy;
  readonly liveByServiceId: Record<number, WorkerNodeView>;
  readonly canEdit: boolean;
  readonly busy: boolean;
  readonly onRemoveWorker: (laneId: number, workerServiceId: number, label: string) => void;
  readonly onRemoveRule: (rule: LaneRule, label: string) => void;
  readonly onUnassignSubmission: (item: QueuedSubmission, label: string) => void;
}

export function LaneColumn({
  board,
  lane,
  copy,
  liveByServiceId,
  canEdit,
  busy,
  onRemoveWorker,
  onRemoveRule,
  onUnassignSubmission,
}: LaneColumnProps): React.JSX.Element {
  const { ref, isDropTarget } = useDroppable({
    id: `lane:${lane.id}`,
    data: { kind: 'lane', laneId: lane.id },
  });
  const reduceMotion = useReducedMotion();
  const queue = laneQueue(board, lane.id);
  const workers = laneWorkersFor(board, lane.id);
  const rules = laneRulesFor(board, lane.id);
  const spillover = lane.spillover_lane_id === null
    ? null
    : board.lanes.find((row) => row.id === lane.spillover_lane_id) ?? null;
  const used = queue.length;
  const capText = lane.max_concurrency === null
    ? interpolate(copy.noCap, { used })
    : interpolate(copy.concurrency, { used, max: lane.max_concurrency });

  return (
    <motion.section
      ref={ref}
      className="lanes-column"
      aria-label={lane.name}
      data-over={isDropTarget ? 'true' : 'false'}
      data-spillover={spillover !== null ? 'true' : 'false'}
      animate={reduceMotion === true
        ? { y: 0, scale: 1 }
        : { y: isDropTarget ? -3 : 0, scale: isDropTarget ? 1.01 : 1 }}
      transition={reduceMotion === true ? { duration: 0 } : { type: 'spring', stiffness: 320, damping: 28 }}
    >
      <header className="lanes-column-head">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-medium text-foreground">{lane.name}</h2>
          <span className="lanes-gauge" aria-label={capText}>{capText}</span>
        </div>
        <p className="lanes-column-meta">
          {spillover === null ? copy.noSpillover : interpolate(copy.spillover, { lane: spillover.name })}
        </p>
      </header>

      <section aria-label={copy.workers} className="flex flex-col gap-2">
        <h3 className="text-xs font-medium text-muted-foreground">{copy.workers} ({workers.length})</h3>
        {workers.length === 0 ? (
          <p className="text-sm text-muted-foreground">{copy.table.none}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {workers.map((worker) => {
              const live = liveByServiceId[worker.id];
              const reading = live === undefined
                ? copy.offline
                : `${live.connection}, ${interpolate(copy.tasks, { tasks: live.tasks })}, ${interpolate(copy.load, { load: live.load })}`;
              return (
                <li key={worker.id} className="lanes-worker">
                  <div className="min-w-0">
                    <span className="lanes-worker-name">{worker.name}</span>
                    <span className="lanes-worker-live" data-online={live?.reachable === true ? 'true' : 'false'}>
                      {reading}
                    </span>
                  </div>
                  {canEdit && (
                    <button
                      type="button"
                      className="lanes-remove"
                      aria-label={`${copy.table.remove} ${worker.name}`}
                      disabled={busy}
                      onClick={(): void => onRemoveWorker(
                        lane.id,
                        worker.id,
                        interpolate(copy.workerRemoved, { worker: worker.name, lane: lane.name }),
                      )}
                    >
                      x
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section aria-label={copy.rules} className="flex flex-col gap-2">
        <h3 className="text-xs font-medium text-muted-foreground">{copy.rules} ({rules.length})</h3>
        {rules.length === 0 ? (
          <p className="text-sm text-muted-foreground">{copy.table.none}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {rules.map((rule) => (
              <li key={rule.id} className="lanes-rule" data-scope={rule.scope}>
                <span className="lanes-rule-scope">{copy.ruleScopes[rule.scope]}</span>
                <span className="lanes-rule-selectors">{ruleSelectors(rule)}</span>
                {canEdit && (
                  <button
                    type="button"
                    className="lanes-remove"
                    aria-label={`${copy.table.remove} ${copy.ruleScopes[rule.scope]} ${ruleSelectors(rule)}`}
                    disabled={busy}
                    onClick={(): void => onRemoveRule(
                      rule,
                      interpolate(copy.ruleRemoved, { lane: lane.name }),
                    )}
                  >
                    x
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-label={copy.laneQueue} className="flex flex-col gap-2">
        <h3 className="text-xs font-medium text-muted-foreground">{copy.laneQueue} ({queue.length})</h3>
        {queue.length === 0 ? (
          <p className="text-sm text-muted-foreground">{copy.emptyLaneQueue}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {queue.map((item) => (
              <li key={item.submissionId} className="lanes-queue-item">
                <LaneSubmissionCard item={item} copy={copy} />
                {canEdit && (
                  <button
                    type="button"
                    className="lanes-remove"
                    aria-label={`${copy.table.unassign} ${item.submissionId}`}
                    disabled={busy}
                    onClick={(): void => onUnassignSubmission(
                      item,
                      interpolate(copy.submissionUnassigned, { id: item.submissionId }),
                    )}
                  >
                    x
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </motion.section>
  );
}
