import {
  clearActivityRequestSchema,
  counterAttemptsResponseSchema,
  grantExemptionRequestSchema,
  queueUnbanRequestSchema,
  revokeExemptionRequestSchema,
  securityActionResponseSchema,
  unlockLockoutRequestSchema,
  type ExemptionScopeInput,
  type LoginAttempt,
  type SecurityActionResult,
} from '@/lib/api/contracts';
import { callApi, firstIssueMessage } from '@/lib/api/endpoint';

function result(outcome: { ok: boolean; error?: string; value?: { message?: string } }): SecurityActionResult {
  return outcome.ok
    ? { success: true, message: outcome.value?.message }
    : { success: false, error: outcome.error ?? 'The request was refused' };
}

export async function queueUnban(
  jail: string,
  ip: string,
  reason: string,
): Promise<SecurityActionResult> {
  const parsed = queueUnbanRequestSchema.safeParse({ jail, ip, reason });
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi('/api/security/blocks/unban', {
    method: 'POST',
    body: parsed.data,
    schema: securityActionResponseSchema,
  });
  return result(outcome);
}

export async function unlockLoginLockout(
  username: string,
  ip: string,
  reason: string,
): Promise<SecurityActionResult> {
  const parsed = unlockLockoutRequestSchema.safeParse({ username, ip, reason });
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi('/api/security/blocks/unlock', {
    method: 'POST',
    body: parsed.data,
    schema: securityActionResponseSchema,
  });
  return result(outcome);
}

export async function clearLoginActivity(
  key: string,
  reason: string,
): Promise<SecurityActionResult> {
  const parsed = clearActivityRequestSchema.safeParse({ key, reason });
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi('/api/security/blocks/activity/clear', {
    method: 'POST',
    body: parsed.data,
    schema: securityActionResponseSchema,
  });
  return result(outcome);
}

export async function readCounterAttempts(
  key: string,
): Promise<{ ok: true; attempts: readonly LoginAttempt[] } | { ok: false; error: string }> {
  const outcome = await callApi('/api/security/blocks/activity/attempts', {
    schema: counterAttemptsResponseSchema,
    query: { key },
  });
  return outcome.ok
    ? { ok: true, attempts: outcome.value.attempts }
    : { ok: false, error: outcome.error };
}

export async function grantLoginExemption(
  scope: ExemptionScopeInput,
  username: string,
  ip: string,
  reason: string,
): Promise<SecurityActionResult> {
  const parsed = grantExemptionRequestSchema.safeParse({ scope, username, ip, reason });
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi('/api/security/exemptions', {
    method: 'POST',
    body: parsed.data,
    schema: securityActionResponseSchema,
  });
  return result(outcome);
}

export async function revokeLoginExemption(
  subject: string,
  ip: string,
  reason: string,
): Promise<SecurityActionResult> {
  const parsed = revokeExemptionRequestSchema.safeParse({ subject, ip, reason });
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi('/api/security/exemptions/revoke', {
    method: 'POST',
    body: parsed.data,
    schema: securityActionResponseSchema,
  });
  return result(outcome);
}
