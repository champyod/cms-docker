import type { CaptchaProvider } from '@/lib/captcha';

export interface LoginActionState {
  error?: string;
  success?: boolean;
  captchaRequired?: boolean;
  captchaProvider?: CaptchaProvider;
  captchaSiteKey?: string;
}
