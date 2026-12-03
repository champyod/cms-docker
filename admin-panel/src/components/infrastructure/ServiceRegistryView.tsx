'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

import { Tabs } from '@/components/core/Tabs';
import { useConfirm } from '@/hooks/useConfirm';
import { useDictionary } from '@/hooks/useDictionary';
import { useToast } from '@/components/providers/ToastProvider';
import { collectWiringProblems } from '@/lib/service-wiring-problems';
import { exposureOwnerships, type ExposureOwnership } from '@/lib/service-wiring-ownership';
import { hasEffectivePermission } from '@/lib/permission-engine';
import { interpolate } from '@/lib/interpolate';
import type { ExposureApplyOutcome } from '@/app/actions/exposureApply';
import {
  removeExposureAction,
  removeServiceAction,
  removeWiringAction,
} from '@/app/actions/serviceWiring';
import {
  type ExposureRecord,
  type ServiceRecord,
  type WiringRecord,
  type WriteResult,
} from '@/lib/service-wiring-contract';
import { RegistryEntryDialog } from './RegistryEntryDialog';
import { RegistrySection } from './RegistrySection';

import { RegistryProblems } from './RegistryProblems';
import { PreviewPanel } from './PreviewPanel';
import { exposureColumns, registryRowActions, serviceColumns, wiringColumns } from './registry-columns';
import { persist, type RegistryWriteResult } from './registry-mutations';
import {
  BLANK,
  KIND_LABEL_KEY,
  copyText,
  draftOfExposure,
  draftOfService,
  draftOfWiring,
  exposureDraftLabel,
  type ContestOption,
  type Draft,
  type Kind,
} from './registry-spec';

interface ServiceRegistryViewProps {
  services: ServiceRecord[];
  wirings: WiringRecord[];
  exposures: ExposureRecord[];
  contests: ContestOption[];
  permissionKeys: readonly string[];
  /** The hostnames the deployment's own front declares: an exposure must not claim one. */
  frontVhosts?: readonly string[];
}

type TabId = Kind | 'preview';

const TAB_IDS: readonly TabId[] = ['service', 'wiring', 'exposure', 'preview'];

type ApplyCopy = ReturnType<typeof useDictionary>['infrastructure']['services']['apply'];

const APPLY_TITLE_KEY: Readonly<Record<ExposureApplyOutcome, keyof ApplyCopy>> = {
  applied: 'applied',
  'refused-validation': 'refusedValidation',
  'refused-nginx': 'refusedNginx',
  refused: 'refused',
};

/** The snackbar an exposure save raises: the front's answer, and the row it was about. */
export function exposureAnswerToast(
  copy: { apply: ApplyCopy; toast: { errorTitle: string; errorFallback: string } },
  report: { readonly label: string; readonly outcome: ExposureApplyOutcome; readonly error?: string },
): { readonly type: 'success' | 'error'; readonly title: string; readonly message: string } {
  const applied = report.outcome === 'applied';
  const message = applied
    ? interpolate(copy.apply.appliedMessage, { label: report.label })
    : interpolate(copy.apply.refusedMessage, { label: report.label, message: report.error ?? '' });
  return { type: applied ? 'success' : 'error', title: copy.apply[APPLY_TITLE_KEY[report.outcome]] as string, message };
}

export function ServiceRegistryView({
  services,
  wirings,
  frontVhosts = [],
  exposures,
  contests,
  permissionKeys,
}: ServiceRegistryViewProps): React.JSX.Element {
  const dictionary = useDictionary();
  const copy = dictionary.infrastructure.services;
  const router = useRouter();
  const { addToast } = useToast();
  const [activeTab, setActiveTab] = useState<TabId>('service');
  const [kind, setKind] = useState<Kind | null>(null);
  const [draft, setDraft] = useState<Draft>({});
  const [pending, setPending] = useState(false);
  const confirm = useConfirm();
  const problems = collectWiringProblems(services, wirings, exposures, frontVhosts);
  // The ownership comes from the renderer's own refusal rule, so the screen and the sync cannot
  // disagree about which route `config.toml` owns.
  const owners = exposureOwnerships(exposures, services, frontVhosts);
  const ownerById = new Map<number, ExposureOwnership | null>(exposures.map((exposure, index) => [exposure.id, owners[index]]));
  const ownershipOf = (id: number): ExposureOwnership | null => ownerById.get(id) ?? null;
  // Why the same key on both: the screen offers only what its server actions already demand.
  const canControl = hasEffectivePermission(new Set(permissionKeys), 'container:control');

  const open = (next: Kind, seed: Draft): void => {
    setDraft(seed);
    setKind(next);
  };

  /**
   * The front's verdict arrives as a snackbar that names the row it was about.
   *
   * WHY the row's label in the snackbar: several exposures share one table, and an answer that said only
   * "refused by nginx" would leave the operator guessing which save it answered. Topic 21: the outcome
   * belongs to the moment, not to a strip the surface grows.
   */
  const finish = (result: RegistryWriteResult, done: string, rowLabel?: string): void => {
    if (result.outcome !== undefined) {
      addToast(exposureAnswerToast(copy, { label: rowLabel ?? done, outcome: result.outcome, error: result.error }));
      if (result.success) {
        setKind(null);
        router.refresh();
      }
      return;
    }
    if (result.success) {
      addToast({ type: 'success', title: done });
      setKind(null);
      router.refresh();
      return;
    }
    addToast({ type: 'error', title: copy.toast.errorTitle, message: result.error ?? copy.toast.errorFallback });
  };

  /** A removal is destructive, so it is confirmed before the row is touched. */
  const remove = async (label: string, action: () => Promise<WriteResult>): Promise<void> => {
    const agreed = await confirm({
      kind: 'destructive',
      title: interpolate(copy.confirm.title, { label }),
      description: interpolate(copy.confirm.description, { label }),
      confirmLabel: copy.confirm.confirmLabel,
    });
    if (!agreed) return;
    finish(await action(), interpolate(copy.toast.removedTitle, { label }));
  };

  const submit = async (): Promise<void> => {
    if (kind === null) return;
    setPending(true);
    try {
      const label = copyText(copy, KIND_LABEL_KEY[kind]);
      const rowLabel = kind === 'exposure' ? exposureDraftLabel(draft) : label;
      finish(await persist(kind, draft, copy), interpolate(copy.toast.savedTitle, { kind: label }), rowLabel);
    } catch (error) {
      addToast({
        type: 'error',
        title: copy.toast.errorTitle,
        message: error instanceof Error ? error.message : copy.toast.unexpected,
      });
    } finally {
      setPending(false);
    }
  };

  const nameOf = (id: number): string => services.find((service) => service.id === id)?.name ?? `#${id}`;

  const tabLabels: Record<TabId, string> = {
    service: copy.tabs.services,
    wiring: copy.tabs.wirings,
    exposure: copy.tabs.exposures,
    preview: copy.tabs.preview,
  };

  return (
    <div className="space-y-6">
      <RegistryProblems problems={problems} copy={copy} />

      <Tabs
        items={TAB_IDS.map((id) => ({ id, label: tabLabels[id] }))}
        activeId={activeTab}
        ariaLabel={copy.tabs.ariaLabel}
        onSelect={(id): void => setActiveTab(id as TabId)}
      />

      {activeTab === 'service' && (
        <RegistrySection
          caption={dictionary.tables.registryServices}
          title={copy.kinds.service}
          count={services.length}
          empty={copy.empty.service}
          addLabel={copy.actions.addService}
          onAdd={(): void => open('service', { ...BLANK.service })}
          canAdd={canControl}
          columns={serviceColumns(copy)}
          rows={services}
          getRowKey={(service) => service.id}
          actionsHeader={copy.columns.actions}
          renderRowActions={(service) => registryRowActions(copy, permissionKeys, {
            onEdit: (): void => open('service', draftOfService(service)),
            onRemove: (): void => { void remove(service.name, () => removeServiceAction(service.id)); },
          })}
        />
      )}

      {activeTab === 'wiring' && (
        <RegistrySection
          caption={dictionary.tables.registryWirings}
          title={copy.kinds.wiring}
          count={wirings.length}
          empty={copy.empty.wiring}
          addLabel={copy.actions.addWiring}
          onAdd={(): void => open('wiring', { ...BLANK.wiring })}
          canAdd={canControl}
          columns={wiringColumns(copy, nameOf)}
          rows={wirings}
          getRowKey={(wiring) => wiring.id}
          actionsHeader={copy.columns.actions}
          renderRowActions={(wiring) => registryRowActions(copy, permissionKeys, {
            onEdit: (): void => open('wiring', draftOfWiring(wiring)),
            onRemove: (): void => {
              void remove(
                `${nameOf(wiring.from_service_id)} -> ${nameOf(wiring.to_service_id)}`,
                () => removeWiringAction(wiring.id),
              );
            },
          })}
        />
      )}

      {activeTab === 'exposure' && (
        <div className="space-y-4">
          <RegistrySection
            caption={dictionary.tables.registryExposures}
            title={copy.kinds.exposure}
            count={exposures.length}
            empty={copy.empty.exposure}
            addLabel={copy.actions.addExposure}
            onAdd={(): void => open('exposure', { ...BLANK.exposure })}
            canAdd={canControl}
            columns={exposureColumns(copy, nameOf, ownershipOf)}
            rows={exposures}
            getRowKey={(exposure) => exposure.id}
            actionsHeader={copy.columns.actions}
            renderRowActions={(exposure) => registryRowActions(copy, permissionKeys, {
              // A curated route is moved in `config.toml`; offering an editor here would promise a
              // change the next sync refuses.
              onEdit: ownershipOf(exposure.id)?.kind === 'curated'
                ? undefined
                : (): void => open('exposure', draftOfExposure(exposure)),
              onRemove: (): void => {
                void remove(`${exposure.hostname}${exposure.path}`, () => removeExposureAction(exposure.id));
              },
            })}
          />
        </div>
      )}

      {activeTab === 'preview' && <PreviewPanel />}

      <RegistryEntryDialog
        kind={kind}
        draft={draft}
        pending={pending}
        contests={contests}
        services={services}
        onChange={(key, value): void => setDraft((current) => ({ ...current, [key]: value }))}
        onClose={(): void => setKind(null)}
        onSubmit={(): void => { void submit(); }}
      />
    </div>
  );
}
