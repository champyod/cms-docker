'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { LogoMark } from '@/components/brand/Logo';
import { Card } from '@/components/core/Card';
import { Input } from '@/components/core/Input';
import { Button } from '@/components/core/Button';
import { CaptchaWidget } from '@/components/core/CaptchaWidget';
import { Lock, User, AlertCircle, Eye, EyeOff } from 'lucide-react';
import { fetchCaptchaState as loadCaptchaState, submitLogin } from '@/lib/api/auth';
import type { CaptchaProvider, LoginFailure } from '@/lib/api/contracts';
import { AuthBackground } from '@/components/core/PageBackground';
import { Stack } from '@/components/core/Layout';
import { Text } from '@/components/core/Typography';
import { sanitizeNextPath } from '@/lib/auth/authCoordinator';
import type { Dictionary } from '@/lib/dictionary';
import { interpolate } from '@/lib/interpolate';

export type LoginCopy = Dictionary['login'];

interface LoginClientProps {
  readonly copy: LoginCopy;
}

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

export function LoginClient({ copy }: LoginClientProps): React.JSX.Element {
  const router = useRouter();
  const searchParams = useSearchParams();
  const next = sanitizeNextPath(searchParams.get('next')) ?? '';
  const [failure, setFailure] = useState<LoginFailure | null>(null);
  const [pending, setPending] = useState(false);
  const [captchaToken, setCaptchaToken] = useState('');
  const [captchaUi, setCaptchaUi] = useState<CaptchaUiState | null>(null);
  const [isPasswordVisible, setIsPasswordVisible] = useState(false);
  const usernameRef = useRef<HTMLInputElement>(null);

  const refreshCaptchaState = useCallback(async (username?: string) => {
    try {
      const result = await loadCaptchaState(username);
      if (!result.enabled || result.siteKey === '') {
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
    queueMicrotask(() => void refreshCaptchaState());
  }, [refreshCaptchaState]);

  useEffect(() => {
    window.onCaptchaSuccess = (token: string) => setCaptchaToken(token);
    window.onCaptchaExpired = () => setCaptchaToken('');
    return () => {
      window.onCaptchaSuccess = undefined;
      window.onCaptchaExpired = undefined;
    };
  }, []);

  const needsCaptcha =
    Boolean(captchaUi?.required && captchaUi.siteKey) ||
    Boolean(failure?.captchaRequired && failure.captchaSiteKey);
  const activeProvider: CaptchaProvider =
    failure?.captchaProvider ?? captchaUi?.provider ?? 'turnstile';
  const activeSiteKey = failure?.captchaSiteKey ?? captchaUi?.siteKey ?? '';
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
    if (username.length > 0) void refreshCaptchaState(username);
  }, [refreshCaptchaState]);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    const formData = new FormData(event.currentTarget);
    const username = String(formData.get('username') ?? '');
    const result = await submitLogin({
      username,
      password: String(formData.get('password') ?? ''),
      captchaToken: captchaToken === '' ? undefined : captchaToken,
      captchaProvider: showCaptcha ? activeProvider : undefined,
    });
    setPending(false);
    if (result.success) {
      router.push(next === '' ? '/' : next);
      return;
    }
    setFailure(result);
    if (result.captchaRequired === true) {
      setCaptchaUi((previous) => ({
        required: true,
        enabled: true,
        provider: result.captchaProvider ?? previous?.provider ?? 'turnstile',
        siteKey: result.captchaSiteKey ?? previous?.siteKey ?? '',
        threshold: previous?.threshold ?? 0,
        banThreshold: previous?.banThreshold ?? 0,
      }));
    }
    void refreshCaptchaState(username === '' ? undefined : username);
  };

  return (
    <AuthBackground>
      <Card className="w-full max-w-md p-8">
        <Stack align="center" gap={8} className="mb-8">
          <LogoMark className="size-12" />
          <Stack align="center" gap={2}>
            <Text variant="h2">{copy.title}</Text>
            <Text variant="muted">{copy.subtitle}</Text>
          </Stack>
        </Stack>

        <form onSubmit={(event) => void handleSubmit(event)}>
          <Stack gap={6}>
            {failure?.error && (
              <Stack direction="row" align="center" gap={3} className="p-3 bg-destructive/10 border border-destructive/20 text-destructive text-sm">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <p>{failure.error}</p>
              </Stack>
            )}

            <Input
              ref={usernameRef}
              name="username"
              label={copy.username}
              placeholder={copy.usernamePlaceholder}
              icon={<User className="w-4 h-4" />}
              required
              onBlur={handleUsernameBlur}
            />
            <div className="relative">
              <Input
                name="password"
                label={copy.password}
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
                  tooltip={isPasswordVisible ? copy.hidePassword : copy.showPassword}
                  onClick={() => setIsPasswordVisible((previous) => !previous)}
                />
              </div>
            </div>

            {showCaptcha && (
              <>
                {captchaUi && captchaUi.banThreshold > 0 && (
                  <Text variant="muted" className="text-xs">
                    {interpolate(copy.captchaThreshold, {
                      threshold: captchaUi.threshold,
                      ban: captchaUi.banThreshold,
                    })}
                  </Text>
                )}
                <CaptchaWidget provider={activeProvider} siteKey={activeSiteKey} onToken={setCaptchaToken} />
              </>
            )}

            <Button type="submit" variant="primary" className="w-full" size="lg" loading={pending}>
              {pending ? copy.signingIn : copy.signIn}
            </Button>
          </Stack>
        </form>
      </Card>
    </AuthBackground>
  );
}
