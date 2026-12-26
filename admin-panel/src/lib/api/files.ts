import { fileDigestResponseSchema } from '@/lib/api/contracts';
import { callApi } from '@/lib/api/endpoint';

export async function getFileByDigest(digest: string): Promise<{ data: string } | null> {
  const outcome = await callApi(`/api/files/${encodeURIComponent(digest)}`, {
    schema: fileDigestResponseSchema,
  });
  if (outcome.ok) return { data: outcome.value.data };
  if (outcome.status === 404) return null;
  throw new Error(outcome.error);
}
