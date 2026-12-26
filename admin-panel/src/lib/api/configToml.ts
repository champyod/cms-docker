import {
  activeContestIdResponseSchema,
  configTomlKeySchema,
  configTomlUpdateResponseSchema,
  configTomlUpdateSchema,
  configTomlValuesResponseSchema,
  databaseProfilesResponseSchema,
  type ActiveContestIdResult,
  type ConfigUpdateResult,
  type ConfigValuesResult,
  type DatabaseProfilesResult,
} from '@/lib/api/contracts';
import { callApi, firstIssueMessage } from '@/lib/api/endpoint';

export async function readConfigTomlValues(
  keys: readonly { readonly section: string; readonly key: string }[],
): Promise<ConfigValuesResult> {
  const parsed = configTomlKeySchema.array().safeParse(keys);
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const requested = parsed.data.map((entry) => `${entry.section}.${entry.key}`).join(',');
  const outcome = await callApi('/api/config/values', {
    schema: configTomlValuesResponseSchema,
    query: { keys: requested },
  });
  return outcome.ok
    ? { success: true, values: outcome.value.values }
    : { success: false, error: outcome.error };
}

export async function updateConfigTomlValues(
  updates: readonly { readonly section: string; readonly key: string; readonly value: string }[],
): Promise<ConfigUpdateResult> {
  const parsed = configTomlUpdateSchema.array().safeParse(updates);
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi('/api/config/values', {
    method: 'PUT',
    body: { updates: parsed.data },
    schema: configTomlUpdateResponseSchema,
  });
  return outcome.ok ? { success: true } : { success: false, error: outcome.error };
}

export async function readDatabaseProfiles(): Promise<DatabaseProfilesResult> {
  const outcome = await callApi('/api/config/database-profiles', {
    schema: databaseProfilesResponseSchema,
  });
  return outcome.ok
    ? { success: true, profiles: outcome.value.profiles }
    : { success: false, error: outcome.error };
}

export async function readActiveContestId(): Promise<ActiveContestIdResult> {
  const outcome = await callApi('/api/config/active-contest', {
    schema: activeContestIdResponseSchema,
  });
  return outcome.ok
    ? { success: true, contestId: outcome.value.contestId }
    : { success: false, error: outcome.error };
}
