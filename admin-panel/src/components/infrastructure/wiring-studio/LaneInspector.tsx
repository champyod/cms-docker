'use client';

import { Button } from '@/components/core/Button';
import type { BackboneGraph, LaneRecord, LaneRule } from '@/lib/api/contracts';
import type { Dictionary } from '@/lib/dictionary';
import { laneScopeSchema } from '@/lib/api/contracts';
import { CommitCheckbox, CommitNumberField, CommitSelectField, CommitTextField } from './inspector-fields';
import { nextRule } from './mutations';

type StudioCopy = Dictionary['infrastructure']['services']['studio'];
type Scope = LaneRule['scope'];

interface ContestOption {
  readonly id: number;
  readonly name: string;
}

interface LaneInspectorProps {
  readonly graph: BackboneGraph;
  readonly lane: LaneRecord;
  readonly copy: StudioCopy;
  readonly contests: readonly ContestOption[];
  readonly canEdit: boolean;
  readonly onEdit: (mutate: (draft: BackboneGraph) => BackboneGraph) => void;
  readonly onRemoveLane: (laneId: number) => void;
}

interface RulePatch {
  readonly scope?: Scope;
  readonly submission_id?: number | null;
  readonly user_id?: number | null;
  readonly team_id?: number | null;
  readonly task_id?: number | null;
  readonly contest_id?: number | null;
  readonly priority?: number;
  readonly enabled?: boolean;
}

export function LaneInspector({
  graph,
  lane,
  copy,
  contests,
  canEdit,
  onEdit,
  onRemoveLane,
}: LaneInspectorProps): React.JSX.Element {
  const updateLane = (patch: Partial<LaneRecord>): void => {
    onEdit((draft) => ({
      ...draft,
      lanes: draft.lanes.map((row) => (row.id === lane.id ? { ...row, ...patch } : row)),
    }));
  };
  const updateRule = (ruleId: number, patch: RulePatch): void => {
    onEdit((draft) => ({
      ...draft,
      laneRules: draft.laneRules.map((rule) => (rule.id === ruleId ? { ...rule, ...patch } : rule)),
    }));
  };
  const removeRule = (ruleId: number): void => {
    onEdit((draft) => ({ ...draft, laneRules: draft.laneRules.filter((rule) => rule.id !== ruleId) }));
  };
  const toggleWorker = (workerId: number, assigned: boolean): void => {
    onEdit((draft) => ({
      ...draft,
      laneWorkers: assigned
        ? [...draft.laneWorkers, { lane_id: lane.id, worker_service_id: workerId }]
        : draft.laneWorkers.filter(
            (entry) => !(entry.lane_id === lane.id && entry.worker_service_id === workerId),
          ),
    }));
  };

  const laneRules = graph.laneRules.filter((rule) => rule.lane_id === lane.id);
  const workers = graph.services.filter((service) => service.role === 'Worker');

  return (
    <div className="flex flex-col gap-4">
      <CommitTextField label={copy.fields.name} value={lane.name} disabled={!canEdit} onCommit={(value): void => updateLane({ name: value })} />
      <CommitSelectField
        label={copy.lane.defaultFor}
        value={lane.default_for_contest_id === null ? '' : String(lane.default_for_contest_id)}
        disabled={!canEdit}
        options={[
          { value: '', label: '—' },
          ...contests.map((contest) => ({ value: String(contest.id), label: contest.name })),
        ]}
        onCommit={(value): void => updateLane({ default_for_contest_id: value === '' ? null : Number(value) })}
      />
      <CommitSelectField
        label={copy.lane.spillover}
        value={lane.spillover_lane_id === null ? '' : String(lane.spillover_lane_id)}
        disabled={!canEdit}
        options={[
          { value: '', label: '—' },
          ...graph.lanes
            .filter((other) => other.id !== lane.id)
            .map((other) => ({ value: String(other.id), label: other.name })),
        ]}
        onCommit={(value): void => updateLane({ spillover_lane_id: value === '' ? null : Number(value) })}
      />
      <CommitNumberField
        label={copy.lane.maxConcurrency}
        value={lane.max_concurrency}
        nullable
        disabled={!canEdit}
        onCommit={(value): void => updateLane({ max_concurrency: value })}
      />
      <CommitCheckbox
        label={copy.fields.enabled}
        checked={lane.enabled}
        disabled={!canEdit}
        onCommit={(checked): void => updateLane({ enabled: checked })}
      />

      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-medium text-foreground">{copy.lane.workers}</legend>
        {workers.length === 0 && <p className="text-sm text-muted-foreground">—</p>}
        {workers.map((worker) => {
          const assigned = graph.laneWorkers.some(
            (entry) => entry.lane_id === lane.id && entry.worker_service_id === worker.id,
          );
          return (
            <CommitCheckbox
              key={worker.id}
              label={`${worker.name} (${worker.host}:${worker.http_port ?? '?'})`}
              checked={assigned}
              disabled={!canEdit}
              onCommit={(checked): void => toggleWorker(worker.id, checked)}
            />
          );
        })}
      </fieldset>

      <fieldset className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <legend className="text-sm font-medium text-foreground">{copy.lane.rules}</legend>
          {canEdit && (
            <Button
              size="sm"
              variant="secondary"
              onClick={(): void => {
                onEdit((draft) => ({ ...draft, laneRules: [...draft.laneRules, nextRule(draft, lane.id)] }));
              }}
            >
              {copy.lane.addRule}
            </Button>
          )}
        </div>
        {laneRules.map((rule) => (
          <RuleEditor
            key={rule.id}
            rule={rule}
            copy={copy}
            canEdit={canEdit}
            onChange={(patch): void => updateRule(rule.id, patch)}
            onRemove={(): void => removeRule(rule.id)}
          />
        ))}
      </fieldset>

      {canEdit && (
        <Button variant="danger" size="sm" onClick={(): void => onRemoveLane(lane.id)}>
          {copy.remove}
        </Button>
      )}
    </div>
  );
}

interface RuleEditorProps {
  readonly rule: LaneRule;
  readonly copy: StudioCopy;
  readonly canEdit: boolean;
  readonly onChange: (patch: RulePatch) => void;
  readonly onRemove: () => void;
}

function selectorFields(rule: LaneRule, copy: StudioCopy, canEdit: boolean, onChange: (patch: RulePatch) => void): React.JSX.Element | null {
  const commitId = (key: keyof RulePatch) => (value: number | null): void => onChange({ [key]: value });
  if (rule.scope === 'submission') {
    return <CommitNumberField label={copy.rule.submission} value={rule.submission_id} nullable disabled={!canEdit} onCommit={commitId('submission_id')} />;
  }
  if (rule.scope === 'task') {
    return <CommitNumberField label={copy.rule.task} value={rule.task_id} nullable disabled={!canEdit} onCommit={commitId('task_id')} />;
  }
  if (rule.scope === 'contest') {
    return <CommitNumberField label={copy.rule.contest} value={rule.contest_id} nullable disabled={!canEdit} onCommit={commitId('contest_id')} />;
  }
  if (rule.scope === 'user_contest') {
    return (
      <>
        <CommitNumberField label={copy.rule.user} value={rule.user_id} nullable disabled={!canEdit} onCommit={commitId('user_id')} />
        <CommitNumberField label={copy.rule.contest} value={rule.contest_id} nullable disabled={!canEdit} onCommit={commitId('contest_id')} />
      </>
    );
  }
  if (rule.scope === 'team_contest') {
    return (
      <>
        <CommitNumberField label={copy.rule.team} value={rule.team_id} nullable disabled={!canEdit} onCommit={commitId('team_id')} />
        <CommitNumberField label={copy.rule.contest} value={rule.contest_id} nullable disabled={!canEdit} onCommit={commitId('contest_id')} />
      </>
    );
  }
  return null;
}

function RuleEditor({ rule, copy, canEdit, onChange, onRemove }: RuleEditorProps): React.JSX.Element {
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">#{rule.id}</span>
        {canEdit && (
          <Button size="sm" variant="ghost" onClick={onRemove}>{copy.remove}</Button>
        )}
      </div>
      <CommitSelectField
        label={copy.rule.scope}
        value={rule.scope}
        disabled={!canEdit}
        options={laneScopeSchema.options.map((scope) => ({
          value: scope,
          label: copy.rule.scopes[scope],
        }))}
        onCommit={(value): void => onChange({ scope: value as Scope })}
      />
      {selectorFields(rule, copy, canEdit, onChange)}
      <CommitNumberField
        label={copy.rule.priority}
        value={rule.priority}
        disabled={!canEdit}
        onCommit={(value): void => { if (value !== null) onChange({ priority: value }); }}
      />
      <CommitCheckbox
        label={copy.fields.enabled}
        checked={rule.enabled}
        disabled={!canEdit}
        onCommit={(checked): void => onChange({ enabled: checked })}
      />
    </div>
  );
}
