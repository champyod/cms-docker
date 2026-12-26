import {
  patchingListResponseSchema,
  patchingSnapshotResponseSchema,
  securityBlocksResponseSchema,
  tlsStateResponseSchema,
  wafStateResponseSchema,
  type SecurityBlocksPayload,
} from '@/lib/api/contracts';
import { serverApiRequest } from '@/lib/api/serverApiRequest';

export async function loadSecurityBlocks(): Promise<SecurityBlocksPayload> {
  const body = await serverApiRequest('/api/security/blocks', {
    schema: securityBlocksResponseSchema,
  });
  const { success: _success, ...payload } = body;
  return payload;
}

export async function loadTlsState() {
  const body = await serverApiRequest('/api/security/tls', { schema: tlsStateResponseSchema });
  const { success: _success, ...state } = body;
  return state;
}

export interface PatchingFindingsQuery {
  readonly page?: string;
  readonly source?: string;
  readonly severity?: string;
  readonly reachability?: string;
  readonly flip?: string;
  readonly sort?: string;
  readonly dir?: string;
}

export async function loadPatchingFindingsPage(query: PatchingFindingsQuery = {}) {
  const body = await serverApiRequest('/api/security/patching/findings', {
    schema: patchingListResponseSchema,
    query: {
      page: query.page,
      source: query.source,
      severity: query.severity,
      reachability: query.reachability,
      flip: query.flip,
      sort: query.sort,
      dir: query.dir,
    },
  });
  const { success: _success, ...state } = body;
  return state;
}

export async function loadPatchingSnapshot() {
  const body = await serverApiRequest('/api/security/patching', {
    schema: patchingSnapshotResponseSchema,
  });
  const { success: _success, ...snapshot } = body;
  return snapshot;
}

export async function loadWafState() {
  const body = await serverApiRequest('/api/security/waf', { schema: wafStateResponseSchema });
  const { success: _success, ...state } = body;
  return state;
}
