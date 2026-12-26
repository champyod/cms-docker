'use client';

import { useDroppable } from '@dnd-kit/react';

import { Button } from '@/components/core/Button';
import { Card } from '@/components/core/Card';
import type { LanesBoardData } from '@/lib/api/contracts';
import { DockSubmissionCard, DockWorkerCard, RuleChipCard } from './draggables';
import { incomingQueue, unassignedWorkers, type RuleChip } from './lanes-model';
import type { LanesCopy } from './lanes-types';

interface SourceDockProps {
  readonly board: LanesBoardData;
  readonly copy: LanesCopy;
  readonly chips: readonly RuleChip[];
  readonly onAddChip: (scope: RuleChip['scope']) => void;
  readonly onChangeChip: (chipId: number, patch: Partial<RuleChip>) => void;
  readonly onRemoveChip: (chipId: number) => void;
}

export function SourceDock({
  board,
  copy,
  chips,
  onAddChip,
  onChangeChip,
  onRemoveChip,
}: SourceDockProps): React.JSX.Element {
  const { ref, isDropTarget } = useDroppable({ id: 'incoming', data: { kind: 'incoming' } });
  const workers = unassignedWorkers(board);
  const incoming = incomingQueue(board);

  return (
    <Card className="lanes-dock flex flex-col gap-4">
      <h2 className="text-sm font-medium text-foreground">{copy.sourceDock}</h2>

      <section aria-label={copy.unassignedWorkers} className="flex flex-col gap-2">
        <h3 className="text-xs font-medium text-muted-foreground">{copy.unassignedWorkers}</h3>
        {workers.length === 0 ? (
          <p className="text-sm text-muted-foreground">{copy.emptyWorkers}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {workers.map((service) => (
              <li key={service.id}><DockWorkerCard service={service} copy={copy} /></li>
            ))}
          </ul>
        )}
      </section>

      <section aria-label={copy.ruleChips} className="flex flex-col gap-2">
        <h3 className="text-xs font-medium text-muted-foreground">{copy.ruleChips}</h3>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={(): void => onAddChip('user_contest')}>
            {copy.addUserContest}
          </Button>
          <Button size="sm" variant="secondary" onClick={(): void => onAddChip('team_contest')}>
            {copy.addTeamContest}
          </Button>
          <Button size="sm" variant="secondary" onClick={(): void => onAddChip('task')}>
            {copy.addTask}
          </Button>
        </div>
        {chips.length === 0 ? (
          <p className="text-sm text-muted-foreground">{copy.emptyChips}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {chips.map((chip) => (
              <li key={chip.chipId}>
                <RuleChipCard
                  chip={chip}
                  copy={copy}
                  onChange={(patch): void => onChangeChip(chip.chipId, patch)}
                  onRemove={(): void => onRemoveChip(chip.chipId)}
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section
        ref={ref}
        aria-label={copy.incomingQueue}
        data-over={isDropTarget ? 'true' : 'false'}
        className="lanes-dock-incoming flex flex-col gap-2"
      >
        <h3 className="text-xs font-medium text-muted-foreground">{copy.incomingQueue}</h3>
        {incoming.length === 0 ? (
          <p className="text-sm text-muted-foreground">{copy.emptyIncoming}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {incoming.map((item) => (
              <li key={item.submissionId}><DockSubmissionCard item={item} copy={copy} /></li>
            ))}
          </ul>
        )}
      </section>
    </Card>
  );
}
