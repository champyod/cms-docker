// @vitest-environment happy-dom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '@/dictionaries/en.json';
import { DictionaryProvider } from '@/components/providers/DictionaryProvider';

type HubStatus = 'idle' | 'live' | 'reconnecting' | 'denied';

const hub = vi.hoisted(() => ({
  status: 'idle' as HubStatus,
  listeners: new Set<(status: HubStatus) => void>(),
  subscribeStatus: vi.fn(),
  getStatus: vi.fn(),
}));

vi.mock('@/lib/live/sseHub', () => ({
  sseHub: { getStatus: hub.getStatus, subscribeStatus: hub.subscribeStatus },
}));

import { ReconnectingBanner } from '@/components/core/ReconnectingBanner';

function renderBanner(): ReturnType<typeof render> {
  return render(
    <DictionaryProvider dict={en}>
      <ReconnectingBanner />
    </DictionaryProvider>,
  );
}

beforeEach(() => {
  hub.status = 'idle';
  hub.listeners.clear();
  hub.getStatus.mockImplementation(() => hub.status);
  hub.subscribeStatus.mockImplementation((listener: (status: HubStatus) => void) => {
    hub.listeners.add(listener);
    return () => hub.listeners.delete(listener);
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('the global reconnecting banner', () => {
  it('renders nothing while the hub is live', () => {
    hub.status = 'live';
    const { container } = renderBanner();
    expect(container.querySelector('[data-reconnecting-banner]')).toBeNull();
  });

  it('shows a status strip with the warning chip and the existing reconnecting copy', () => {
    hub.status = 'reconnecting';
    const { container } = renderBanner();
    const banner = container.querySelector('[data-reconnecting-banner]');
    expect(banner).not.toBeNull();
    expect(banner?.getAttribute('role')).toBe('status');
    expect(banner?.textContent).toContain(en.live.reconnecting);
    expect(banner?.querySelector('button')).toBeNull();
  });

  it('follows hub status changes and unsubscribes on unmount', () => {
    const { container, unmount } = renderBanner();
    expect(container.querySelector('[data-reconnecting-banner]')).toBeNull();

    act(() => {
      for (const listener of hub.listeners) listener('reconnecting');
    });
    expect(screen.getByRole('status').textContent).toContain(en.live.reconnecting);

    unmount();
    expect(hub.listeners.size).toBe(0);
  });
});
