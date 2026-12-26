import {
  appearanceConfigResponseSchema,
  type AppearanceConfigResult,
} from '@/lib/api/contracts';
import { callApi } from '@/lib/api/endpoint';

export async function readConfigToml(): Promise<AppearanceConfigResult> {
  const outcome = await callApi('/api/appearance', { schema: appearanceConfigResponseSchema });
  if (!outcome.ok) return { success: false, error: outcome.error };
  const { success: _success, ...config } = outcome.value;
  return { success: true, ...config };
}
