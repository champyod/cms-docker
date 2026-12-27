// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';

vi.mock('@/lib/api/security', () => ({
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
import type { BannedAddressView } from '@/lib/api/contracts';

afterEach(cleanup);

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
      labels={{}}
        {...overrides}
      />
    </DictionaryProvider>,
  );
}

describe('a security section the reader may not read', () => {
  it('keeps the frame, header and one stamp word without naming a permission', () => {
    const { container } = panel();
    const headings = [...container.querySelectorAll('h2')].map((heading) => heading.textContent);
    expect(headings).toEqual(
      expect.arrayContaining(['Banned addresses', 'Login exemptions', 'Login activity', 'CAPTCHA status', 'Login lockouts']),
    );
    const surfaces = container.querySelectorAll('[data-denied-surface]');
    expect(surfaces).toHaveLength(5);
    for (const surface of surfaces) {
      expect((surface.textContent ?? '').match(/Behind the rope/g)?.length).toBe(1);
    }
    expect(container.textContent).not.toMatch(/ban:read|lockout:read/);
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
    const { container } = panel({ banned });
    expect(document.body.textContent).toContain('10.0.0.5');
    expect(document.body.textContent).not.toMatch(/ban:read/);
    expect(container.querySelectorAll('[data-denied-surface]')).toHaveLength(4);
  });
});

describe('LockedSection', () => {
  it('keeps the header and three redacted rows under the keyhole mark, with one stamp word', () => {
    const { container } = render(
      <DictionaryProvider dict={en}>
        <LockedSection title="WAF" headers={['Rule', 'Action', 'Status']} />
      </DictionaryProvider>,
    );
    expect(container.textContent).toContain('Rule');
    expect(container.textContent).not.toMatch(/waf:read|waf:write/);
    expect((container.textContent ?? '').match(/Behind the rope/g)?.length).toBe(1);
    expect(container.querySelectorAll('.denied-row')).toHaveLength(4);
  });

  it('shows a single stamp word for every denied block', () => {
    const { container } = render(
      <DictionaryProvider dict={en}>
        <LockedSection title="WAF" headers={['Rule', 'Action']} />
      </DictionaryProvider>,
    );
    expect(container.querySelector('[data-denied-surface]')?.textContent).toContain('Behind the rope');
  });
});
