// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';

vi.mock('@/app/actions/securityBlocks', () => ({
  clearLoginActivity: vi.fn(),
  queueUnban: vi.fn(),
  unlockLoginLockout: vi.fn(),
}));
// These children own their own data reads; this test is about the panel's branch
// between a rendered section and a locked one, and their module graphs pull
// server-only, which this unit environment does not resolve.
vi.mock('@/components/security/CaptchaStatusCard', () => ({ CaptchaStatusCard: () => null }));
vi.mock('@/components/security/ExemptionsPanel', () => ({ ExemptionsPanel: () => null }));
vi.mock('@/components/security/LoginActivityCard', () => ({ LoginActivityCard: () => null }));

import en from '@/dictionaries/en.json';
import { DictionaryProvider } from '@/components/providers/DictionaryProvider';
import { LockedSection } from '@/components/core/LockedSection';
import { BlocksPanel } from '@/components/security/BlocksPanel';
import type { BannedAddressView } from '@/app/actions/securityBlocks';

afterEach(cleanup);

const CONCEALED = en.security.concealed.body;
const CAPTCHA_COPY = en.security.blocks;

function panel(overrides: Partial<React.ComponentProps<typeof BlocksPanel>> = {}): ReturnType<typeof render> {
  return render(
    <DictionaryProvider dict={en}>
      <BlocksPanel
      banned={null}
      lockouts={null}
      exemptions={null}
      activity={null}
      captcha={null}
      captchaCopy={CAPTCHA_COPY}
      concealedBody={CONCEALED}
      labels={{}}
        {...overrides}
      />
    </DictionaryProvider>,
  );
}

describe('a security section the reader may not read', () => {
  it('names the missing permission instead of vanishing', () => {
    const { container } = panel();
    const headings = [...container.querySelectorAll('h2')].map((heading) => heading.textContent);
    expect(headings).toEqual(
      expect.arrayContaining(['Banned addresses', 'Login exemptions', 'Login activity', 'CAPTCHA status', 'Login lockouts']),
    );
    expect(container.textContent).toContain('You need ban:read permission to read this section.');
    expect((container.textContent ?? '').match(/You need lockout:read permission/g)?.length).toBe(4);
    // The lock is decorative: the heading and the paragraph already carry the meaning.
    expect(container.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('does not mount the controls of a section the reader cannot read', () => {
    panel();
    expect(document.querySelectorAll('button')).toHaveLength(0);
  });

  it('renders the real section when the read was permitted', () => {
    const banned: BannedAddressView = {
      bans: [{ jail: 'sshd', ip: '10.0.0.5', bannedAt: null, expiresAt: null }],
      jailNames: ['sshd'],
      agentStateUpdatedAt: null,
      agentReported: true,
    };
    panel({ banned });
    expect(document.body.textContent).toContain('10.0.0.5');
    expect(document.body.textContent).not.toContain('You need ban:read');
  });
});

describe('LockedSection', () => {
  it('interpolates every missing key', () => {
    const { container } = render(
      <DictionaryProvider dict={en}>
        <LockedSection title="WAF" body={CONCEALED} missing={['waf:read', 'waf:write']} />
      </DictionaryProvider>,
    );
    expect(container.textContent).toContain('waf:read, waf:write');
  });
});
