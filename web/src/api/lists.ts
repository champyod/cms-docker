import type { ContestantGroupsPage, ManagersPage } from '../types';

/** The panel answers a failure with a JSON body; a non-2xx status is the contract we act on. */
async function readJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(path, { signal, headers: { accept: 'application/json' } });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return (await response.json()) as T;
}

export function fetchGroups(signal?: AbortSignal): Promise<ContestantGroupsPage> {
  return readJson<ContestantGroupsPage>('/api/contestant-groups', signal);
}

export function fetchManagers(datasetId: string, signal?: AbortSignal): Promise<ManagersPage> {
  return readJson<ManagersPage>(`/api/datasets/${encodeURIComponent(datasetId)}/managers`, signal);
}
