import {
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

export async function loadWafState() {
  const body = await serverApiRequest('/api/security/waf', { schema: wafStateResponseSchema });
  const { success: _success, ...state } = body;
  return state;
}
