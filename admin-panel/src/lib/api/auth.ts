import {
  captchaStateSchema,
  loginFailureSchema,
  loginRequestSchema,
  loginResponseSchema,
  logoutResponseSchema,
  type CaptchaState,
  type LoginFailure,
  type LoginRequest,
  type LoginResponse,
} from '@/lib/api/contracts';
import { callApi, firstIssueMessage, type EndpointSimpleResult } from '@/lib/api/endpoint';

export async function fetchCaptchaState(username?: string): Promise<CaptchaState> {
  const outcome = await callApi('/api/auth/captcha-state', {
    schema: captchaStateSchema,
    query: { username },
  });
  if (!outcome.ok) throw new Error(outcome.error);
  return outcome.value;
}

export async function submitLogin(data: LoginRequest): Promise<LoginResponse | LoginFailure> {
  const parsed = loginRequestSchema.safeParse(data);
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi('/api/auth/login', {
    method: 'POST',
    body: parsed.data,
    schema: loginResponseSchema,
    skipAuthHandling: true,
  });
  if (outcome.ok) return { success: true, admin: outcome.value.admin };
  const failure = loginFailureSchema.safeParse(outcome.payload);
  if (failure.success) return failure.data;
  return { success: false, error: outcome.error };
}

export async function logout(): Promise<EndpointSimpleResult> {
  const outcome = await callApi('/api/auth/logout', {
    method: 'POST',
    schema: logoutResponseSchema,
  });
  return outcome.ok ? { success: true } : { success: false, error: outcome.error };
}
