'use client';

import { useCallback, useState } from 'react';
import { readConfigTomlValues, readDatabaseProfiles } from '@/lib/api/configToml';
import { CONFIG_TOML_FILE } from '@/lib/config-toml';
import {
  configTomlKeys,
  updateFileValue,
  type EnvFilesData,
} from './envConfigSections';

export interface EnvConfigDocuments {
  data: EnvFilesData;
  originalData: EnvFilesData;
  /** The [db_<name>] profiles config.toml declares, for the active-database selector. */
  databaseProfiles: string[];
  loading: boolean;
  saving: boolean;
  error: string;
  loadData: () => Promise<void>;
  handleChange: (filename: string, key: string, value: string) => void;
  resetToOriginal: () => void;
  setSaving: (saving: boolean) => void;
  setOriginalData: (updater: (prev: EnvFilesData) => EnvFilesData) => void;
}

export function useEnvConfigDocuments(): EnvConfigDocuments {
  const [originalData, setOriginalData] = useState<EnvFilesData>({});
  const [data, setData] = useState<EnvFilesData>({});
  const [databaseProfiles, setDatabaseProfiles] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // Reads config.toml rather than the .env it generates: the generated file lags the
  // source until the next sync, so showing it would hide the value just saved here.
  const loadData = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError('');
    try {
      const [result, profiles] = await Promise.all([
        readConfigTomlValues(configTomlKeys()),
        readDatabaseProfiles(),
      ]);
      if (!result.success) {
        setError('Failed to load configuration');
        return;
      }
      const next: EnvFilesData = { [CONFIG_TOML_FILE]: result.values };
      setData(next);
      // Why shared, not cloned: every writer (updateFileValue, the save updater)
      // replaces objects instead of mutating them, so this snapshot can never be
      // changed behind the baseline that computeChangedKeys compares against.
      setOriginalData(() => next);
      // Why not a load failure: the profile list only populates the selector's options, so an
      // unreadable list still leaves the current value editable rather than blanking the page.
      if (profiles.success) setDatabaseProfiles(profiles.profiles);
    } catch {
      setError('Failed to load configuration');
    } finally {
      setLoading(false);
    }
  }, []);

  const handleChange = (filename: string, key: string, value: string): void =>
    setData(prev => updateFileValue(prev, filename, key, value));
  const resetToOriginal = (): void => setData(originalData);

  return { data, originalData, databaseProfiles, loading, saving, error, loadData, handleChange, resetToOriginal, setSaving, setOriginalData };
}
