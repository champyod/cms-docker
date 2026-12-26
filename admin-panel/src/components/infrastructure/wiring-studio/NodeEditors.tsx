'use client';

import { Button } from '@/components/core/Button';
import { serviceRoleSchema } from '@/lib/api/contracts';
import type { BackboneGraph, ExposureRecord, ServiceRecord } from '@/lib/api/contracts';
import type { Dictionary } from '@/lib/dictionary';
import {
  CommitCheckbox,
  CommitNumberField,
  CommitSelectField,
  CommitTextField,
} from './inspector-fields';

type StudioCopy = Dictionary['infrastructure']['services']['studio'];

interface ContestOption {
  readonly id: number;
  readonly name: string;
}

interface ServiceEditorProps {
  readonly service: ServiceRecord;
  readonly nodeId: string;
  readonly copy: StudioCopy;
  readonly contests: readonly ContestOption[];
  readonly canEdit: boolean;
  readonly onEdit: (mutate: (draft: BackboneGraph) => BackboneGraph) => void;
  readonly onSelectNode: (id: string | null) => void;
  readonly onRemoveNode: (id: string) => void;
}

const PULL_POLICIES = ['always', 'missing', 'never'] as const;

export function ServiceEditor({
  service,
  nodeId,
  copy,
  contests,
  canEdit,
  onEdit,
  onSelectNode,
  onRemoveNode,
}: ServiceEditorProps): React.JSX.Element {
  const update = (patch: Partial<ServiceRecord>): void => {
    onEdit((draft) => ({
      ...draft,
      services: draft.services.map((row) => (row.id === service.id ? { ...row, ...patch } : row)),
    }));
  };
  return (
    <div className="flex flex-col gap-4">
      <CommitTextField label={copy.fields.name} value={service.name} disabled={!canEdit} onCommit={(value): void => update({ name: value })} />
      <CommitSelectField
        label={copy.fields.role}
        value={service.role}
        disabled={!canEdit}
        options={serviceRoleSchema.options.map((role) => ({ value: role, label: role }))}
        onCommit={(value): void => {
          update({ role: value as ServiceRecord['role'] });
          onSelectNode(value === 'Worker' ? `worker:${service.id}` : `service:${service.id}`);
        }}
      />
      <div className="grid grid-cols-2 gap-3">
        <CommitNumberField label={copy.fields.shard} value={service.shard} disabled={!canEdit} onCommit={(value): void => { if (value !== null) update({ shard: value }); }} />
        <CommitSelectField
          label={copy.fields.contest}
          value={service.contest_id === null ? '' : String(service.contest_id)}
          disabled={!canEdit}
          options={[
            { value: '', label: '—' },
            ...contests.map((contest) => ({ value: String(contest.id), label: contest.name })),
          ]}
          onCommit={(value): void => update({ contest_id: value === '' ? null : Number(value) })}
        />
        <CommitNumberField label={copy.fields.httpPort} value={service.http_port} nullable disabled={!canEdit} onCommit={(value): void => update({ http_port: value })} />
        <CommitNumberField label={copy.fields.rpcPort} value={service.rpc_port} nullable disabled={!canEdit} onCommit={(value): void => update({ rpc_port: value })} />
      </div>
      <CommitTextField label={copy.fields.host} value={service.host} disabled={!canEdit} onCommit={(value): void => update({ host: value })} />
      <CommitTextField label={copy.fields.dbProfile} value={service.db_profile} disabled={!canEdit} onCommit={(value): void => update({ db_profile: value })} />
      <CommitTextField label={copy.fields.image} value={service.image} disabled={!canEdit} onCommit={(value): void => update({ image: value })} />
      <CommitSelectField
        label={copy.fields.pullPolicy}
        value={service.pull_policy}
        disabled={!canEdit}
        options={PULL_POLICIES.map((policy) => ({ value: policy, label: policy }))}
        onCommit={(value): void => update({ pull_policy: value })}
      />
      <CommitCheckbox label={copy.fields.enabled} checked={service.enabled} disabled={!canEdit} onCommit={(checked): void => update({ enabled: checked })} />
      {canEdit && (
        <Button variant="danger" size="sm" onClick={(): void => onRemoveNode(nodeId)}>
          {copy.remove}
        </Button>
      )}
    </div>
  );
}

interface ExposureEditorProps {
  readonly graph: BackboneGraph;
  readonly exposure: ExposureRecord;
  readonly nodeId: string;
  readonly copy: StudioCopy;
  readonly canEdit: boolean;
  readonly onEdit: (mutate: (draft: BackboneGraph) => BackboneGraph) => void;
  readonly onRemoveNode: (id: string) => void;
}

export function ExposureEditor({
  graph,
  exposure,
  nodeId,
  copy,
  canEdit,
  onEdit,
  onRemoveNode,
}: ExposureEditorProps): React.JSX.Element {
  const update = (patch: Partial<ExposureRecord>): void => {
    onEdit((draft) => ({
      ...draft,
      exposures: draft.exposures.map((row) => (row.id === exposure.id ? { ...row, ...patch } : row)),
    }));
  };
  const candidates = graph.services.filter(
    (service) => service.role !== 'Worker' || service.id === exposure.service_id,
  );
  return (
    <div className="flex flex-col gap-4">
      <CommitSelectField
        label={copy.fields.service}
        value={String(exposure.service_id)}
        disabled={!canEdit}
        options={candidates.map((service) => ({ value: String(service.id), label: service.name }))}
        onCommit={(value): void => update({ service_id: Number(value) })}
      />
      <CommitTextField label={copy.fields.hostname} value={exposure.hostname} disabled={!canEdit} onCommit={(value): void => update({ hostname: value })} />
      <CommitTextField label={copy.fields.path} value={exposure.path} disabled={!canEdit} onCommit={(value): void => update({ path: value })} />
      <CommitTextField
        label={copy.fields.tailnet}
        value={exposure.tailnet ?? ''}
        disabled={!canEdit}
        onCommit={(value): void => update({ tailnet: value.trim() === '' ? null : value })}
      />
      <CommitCheckbox label={copy.fields.tls} checked={exposure.tls} disabled={!canEdit} onCommit={(checked): void => update({ tls: checked })} />
      {canEdit && (
        <Button variant="danger" size="sm" onClick={(): void => onRemoveNode(nodeId)}>
          {copy.remove}
        </Button>
      )}
    </div>
  );
}
