'use client';

import { useContext, useMemo, useState, type ReactElement } from 'react';
import { InlineAlert } from '@/components/core/InlineAlert';
import { Loading } from '@/components/core/Loading';
import { Button } from '@/components/core/Button';
import { Input } from '@/components/core/Input';
import { DictionaryContext } from '@/hooks/useDictionary';
import type { Dictionary } from '@/lib/dictionary';
import en from '@/dictionaries/en.json';
import { useEnvConfig } from './useEnvConfig';
import { CONFIG_TOML_FILE } from '@/lib/config-toml';
import { CONFIG_SECTIONS } from './envConfigSections';
import { EnvSectionCard } from './EnvSectionCard';
import { UnsavedRestartBanner } from './UnsavedRestartBanner';
import { ManualServiceControlCard, MaintenanceUpdatesCard, DeploymentModeNote } from './MaintenanceControls';

// Why no header here: the settings route already wraps this view in a
// PageSurface carrying the breadcrumbs, title, and description, so a second
// title inside the content was the same string rendered twice.
export function EnvConfigView(): ReactElement {
  const config = useEnvConfig();
  const dictionary = useContext(DictionaryContext) ?? (en as unknown as Dictionary);
  const [query, setQuery] = useState('');
  const dirtyFiles = useMemo(
    () => Object.keys(config.data).filter((file) => JSON.stringify(config.data[file]) !== JSON.stringify(config.originalData[file])),
    [config.data, config.originalData],
  );
  const sections = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (needle === '') return CONFIG_SECTIONS;
    return CONFIG_SECTIONS.map((section) => ({
      ...section,
      fields: section.fields.filter((field) => field.label.toLowerCase().includes(needle) || field.key.toLowerCase().includes(needle)),
    })).filter((section) => section.fields.length > 0);
  }, [query]);

  if (config.loading) {
    return <Loading text="Loading configuration..." />;
  }

  const copy = dictionary.settings.sectionNav;
  const saveAll = async (): Promise<void> => {
    for (const file of dirtyFiles) {
      await config.persistChanges(file, file === CONFIG_TOML_FILE);
    }
  };
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">{copy.title}</h2>
          {dirtyFiles.length > 0 && <span className="text-sm font-medium text-warning">{copy.dirty}</span>}
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" disabled={dirtyFiles.length === 0} onClick={config.resetToOriginal}>{copy.discard}</Button>
          <Button variant="positive" loading={config.saving} disabled={dirtyFiles.length === 0 || config.saving} onClick={() => { void saveAll(); }}>{copy.save}</Button>
        </div>
      </div>
      {/* Above the sections: every restart on this page ('Save & Restart' and the manual buttons
          below) runs the same command, so the mode is stated once for the page. */}
      <DeploymentModeNote />
      {config.error && <InlineAlert tone="destructive" title={config.error} className="mt-8">{null}</InlineAlert>}
      {config.requiredRestarts.length > 0 && <UnsavedRestartBanner services={config.requiredRestarts} />}
      <div className="grid gap-4 md:grid-cols-[192px_minmax(0,1fr)]">
        <aside className="md:sticky md:top-4 md:self-start">
          <label className="mb-2 block text-xs font-semibold text-muted-foreground" htmlFor="settings-section-filter">{copy.filter}</label>
          <Input id="settings-section-filter" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={copy.filter} />
          <nav className="mt-3 flex flex-col gap-1" aria-label={copy.title}>
            {sections.map((section, index) => (
              <a key={section.title} href={`#settings-section-${index}`} className="flex items-center gap-2 rounded-none px-2 py-1 text-sm text-foreground hover:bg-muted">
                <span className="min-w-0 flex-1 truncate">{section.title}</span>
                {section.fields.some((field) => (config.data[section.filename]?.[field.key] ?? '') !== (config.originalData[section.filename]?.[field.key] ?? '')) && (
                  <span className="size-2 rounded-none bg-warning" aria-hidden="true" />
                )}
              </a>
            ))}
          </nav>
        </aside>
        <div className="min-w-0 space-y-8">
          {sections.map((section, index) => (
            <div key={section.title} id={`settings-section-${index}`}>
              <EnvSectionCard
                section={section}
                data={config.data}
                originalData={config.originalData}
                saving={config.saving}
                hasPendingRestarts={config.requiredRestarts.length > 0}
                onPersist={(filename, shouldRestart) => config.persistChanges(filename, shouldRestart)}
                onChange={config.handleChange}
                databaseProfiles={config.databaseProfiles}
              />
            </div>
          ))}
        </div>
      </div>

      <ManualServiceControlCard />
      <MaintenanceUpdatesCard />
    </div>
  );
}
