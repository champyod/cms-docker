// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LoginClient } from '@/app/[locale]/auth/login/LoginClient';
import en from '@/dictionaries/en.json';
import { createFakeCmsAdminApi, type FakeCmsApi } from './fakes/cmsAdminApi';

const navigation = vi.hoisted(() => ({ push: vi.fn(), search: '' }));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: navigation.push, refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(navigation.search),
}));

let api: FakeCmsApi;

beforeEach(() => {
  navigation.search = '';
  navigation.push.mockReset();
  api = createFakeCmsAdminApi();
  vi.stubGlobal('fetch', api.fetch);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function fillCredentials(username: string, password: string): void {
  fireEvent.change(screen.getByLabelText(/Username/), { target: { value: username } });
  fireEvent.change(screen.getByLabelText(/Password/), { target: { value: password } });
}

async function submit(): Promise<void> {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }));
  });
}

describe('the login page over the auth API', () => {
  it('posts the credentials and returns to the validated next path', async () => {
    navigation.search = 'next=%2Fen%2Fadministration%2Fadmins';
    render(<LoginClient copy={en.login} />);
    await screen.findByLabelText(/Username/);

    fillCredentials('root', 'secret');
    await submit();

    await waitFor(() => expect(navigation.push).toHaveBeenCalledWith('/en/administration/admins'));
    const loginCall = api.calls.find((call) => call.path === '/api/auth/login');
    expect(loginCall?.method).toBe('POST');
    expect(loginCall?.body).toEqual({ username: 'root', password: 'secret' });
  });

  it('shows the server refusal and never calls refresh for a wrong password', async () => {
    render(<LoginClient copy={en.login} />);
    await screen.findByLabelText(/Username/);

    fillCredentials('root', 'wrong');
    await submit();

    expect(await screen.findByText('Invalid credentials')).toBeTruthy();
    expect(navigation.push).not.toHaveBeenCalled();
    expect(api.calls.some((call) => call.path === '/api/auth/refresh')).toBe(false);
  });

  it('sends the captcha token and provider once the challenge is required', async () => {
    api = createFakeCmsAdminApi({
      captcha: {
        enabled: true,
        required: true,
        provider: 'turnstile',
        siteKey: 'site-key-123',
        threshold: 3,
        banThreshold: 5,
      },
    });
    vi.stubGlobal('fetch', api.fetch);
    render(<LoginClient copy={en.login} />);

    expect(await screen.findByText(/A challenge is required after 3 failed attempts/)).toBeTruthy();
    await act(async () => {
      window.onCaptchaSuccess?.('token-abc');
    });
    fillCredentials('root', 'secret');
    await submit();

    await waitFor(() => expect(navigation.push).toHaveBeenCalledWith('/'));
    const loginCall = api.calls.find((call) => call.path === '/api/auth/login');
    expect(loginCall?.body).toMatchObject({
      username: 'root',
      password: 'secret',
      captchaToken: 'token-abc',
      captchaProvider: 'turnstile',
    });
  });
});
