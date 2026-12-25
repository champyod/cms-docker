'use client';

import React, { Suspense, useActionState, useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { LogoMark } from '@/components/brand/Logo';
import { Card } from '@/components/core/Card';
import { Input } from '@/components/core/Input';
import { Button } from '@/components/core/Button';
import { CaptchaWidget } from '@/components/core/CaptchaWidget';
import { Lock, User, AlertCircle, Eye, EyeOff } from 'lucide-react';
import { getCaptchaState, login } from '@/app/actions/auth';
import { AuthBackground } from '@/components/core/PageBackground';
import { Stack } from '@/components/core/Layout';
import { Text } from '@/components/core/Typography';
import type { CaptchaProvider } from '@/lib/captcha';
import { sanitizeNextPath } from '@/lib/auth/authCoordinator';

const CAPTCHA_SCRIPTS: Record<CaptchaProvider, string> = {
  turnstile: 'https://challenges.cloudflare.com/turnstile/v0/api.js',
  hcaptcha: 'https://hcaptcha.com/1/api.js',
  recaptcha: 'https://www.google.com/recaptcha/api.js',
};

interface CaptchaUiState {
  required: boolean;
  enabled: boolean;
  provider: CaptchaProvider;
  siteKey: string;
  // The two thresholds, so the form can say when the challenge appears and when
  // the account locks out — the host-level bans are a different layer and are
  // not counted here.
  threshold: number;
  banThreshold: number;
}

function LoginForm() {
  const [state, loginAction, pending] = useActionState(login, null);
  const searchParams = useSearchParams();
  const next = sanitizeNextPath(searchParams.get('next')) ?? '';
  const [captchaToken, setCaptchaToken] = useState('');
  const [captchaUi, setCaptchaUi] = useState<CaptchaUiState | null>(null);
  const [isPasswordVisible, setIsPasswordVisible] = useState(false);
  const usernameRef = useRef<HTMLInputElement>(null);

  const fetchCaptchaState = useCallback(async (username?: string) => {
    try {
      const result = await getCaptchaState(username);
      if (!result.enabled) {
        setCaptchaUi(null);
        return;
      }
      setCaptchaUi({
        required: result.required,
        enabled: result.enabled,
        provider: result.provider,
        siteKey: result.siteKey,
        threshold: result.threshold,
        banThreshold: result.banThreshold,
      });
    } catch {
      setCaptchaUi(null);
    }
  }, []);

  useEffect(() => {
    queueMicrotask(() => void fetchCaptchaState());
  }, [fetchCaptchaState]);

  useEffect(() => {
    if (state?.captchaRequired) {
      queueMicrotask(() => {
        setCaptchaUi({
          required: true,
          enabled: true,
          provider: (state.captchaProvider as CaptchaProvider) ?? 'turnstile',
          siteKey: state.captchaSiteKey ?? captchaUi?.siteKey ?? '',
          threshold: captchaUi?.threshold ?? 0,
          banThreshold: captchaUi?.banThreshold ?? 0,
        });
        const username = usernameRef.current?.value ?? '';
        if (username) void fetchCaptchaState(username);
      });
    } else if (state?.error) {
      queueMicrotask(() => {
        const username = usernameRef.current?.value ?? '';
        void fetchCaptchaState(username || undefined);
      });
    }
  }, [state, captchaUi?.siteKey, fetchCaptchaState]);

  useEffect(() => {
    window.onCaptchaSuccess = (token: string) => setCaptchaToken(token);
    window.onCaptchaExpired = () => setCaptchaToken('');
    return () => {
      window.onCaptchaSuccess = undefined;
      window.onCaptchaExpired = undefined;
    };
  }, []);

  const needsCaptcha = Boolean(captchaUi?.required && captchaUi.siteKey) || Boolean(state?.captchaRequired && state.captchaSiteKey);
  const activeProvider: CaptchaProvider = (state?.captchaProvider as CaptchaProvider) ?? captchaUi?.provider ?? 'turnstile';
  const activeSiteKey = state?.captchaSiteKey ?? captchaUi?.siteKey ?? '';
  const showCaptcha = needsCaptcha && activeSiteKey.length > 0;

  useEffect(() => {
    if (!showCaptcha || !activeSiteKey) return;
    const existing = document.querySelector<HTMLScriptElement>(
      `script[data-captcha="${activeProvider}"]`
    );
    if (existing) return;
    const script = document.createElement('script');
    script.async = true;
    script.defer = true;
    script.dataset.captcha = activeProvider;
    script.src = CAPTCHA_SCRIPTS[activeProvider];
    document.head.appendChild(script);
  }, [showCaptcha, activeProvider, activeSiteKey]);

  const handleUsernameBlur = useCallback(() => {
    const username = usernameRef.current?.value?.trim() ?? '';
    if (username.length > 0) void fetchCaptchaState(username);
  }, [fetchCaptchaState]);

  return (
    <AuthBackground>
      <Card className="w-full max-w-md p-8">
        <Stack align="center" gap={8} className="mb-8">
          <LogoMark className="size-12" />
          <Stack align="center" gap={2}>
            <Text variant="h2">Welcome Back</Text>
            <Text variant="muted">Sign in to access the admin panel</Text>
          </Stack>
        </Stack>

        <form action={loginAction}>
          {next !== '' && <input type="hidden" name="next" value={next} />}
          <Stack gap={6}>
            {state?.error && (
              <Stack direction="row" align="center" gap={3} className="p-3 rounded-lg bg-destructive/10 border border-destructive/20 text-destructive text-sm animate-in fade-in slide-in-from-top-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <p>{state.error}</p>
              </Stack>
            )}

            <Input
              ref={usernameRef}
              name="username"
              label="Username"
              placeholder="admin"
              icon={<User className="w-4 h-4" />}
              required
              onBlur={handleUsernameBlur}
            />
            <div className="relative">
              <Input
                name="password"
                label="Password"
                type={isPasswordVisible ? 'text' : 'password'}
                placeholder="••••••••"
                icon={<Lock className="w-4 h-4" />}
                className="pr-28"
                required
              />
              {/* Why anchored to the bottom row: Input stacks its label above the
                  field, so the last 44px of this wrapper is the field itself and a
                  44px icon button centres on it without depending on label height. */}
              <div className="absolute right-2 bottom-0 flex h-11 items-center">
                <Button
                  variant="ghost"
                  size="sm"
                  icon={isPasswordVisible ? EyeOff : Eye}
                  iconOnly
                  tooltip={isPasswordVisible ? 'Hide' : 'Reveal'}
                  onClick={() => setIsPasswordVisible((previous) => !previous)}
                />
              </div>
            </div>

            {showCaptcha && (
              <>
                {captchaUi && captchaUi.banThreshold > 0 && (
                  <Text variant="muted" className="text-xs">
                    A challenge is required after {captchaUi.threshold} failed attempts; the
                    account and address lock out at {captchaUi.banThreshold}.
                  </Text>
                )}
                <CaptchaWidget provider={activeProvider} siteKey={activeSiteKey} onToken={setCaptchaToken} />
                <input type="hidden" name="captchaToken" value={captchaToken} />
                <input type="hidden" name="cf-turnstile-response" value={captchaToken} />
                <input type="hidden" name="h-captcha-response" value={captchaToken} />
                <input type="hidden" name="g-recaptcha-response" value={captchaToken} />
                <input type="hidden" name="captchaProvider" value={activeProvider} />
              </>
            )}

            <Button type="submit" variant="primary" className="w-full" size="lg" loading={pending}>
              {pending ? "Signing In..." : "Sign In"}
            </Button>
          </Stack>
        </form>
      </Card>
    </AuthBackground>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}
