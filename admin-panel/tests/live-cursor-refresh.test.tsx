// @vitest-environment happy-dom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LiveRefresh } from '@/lib/live/live-refresh';
import { DictionaryProvider } from '@/components/providers/DictionaryProvider';
import en from '@/dictionaries/en.json';
import { fakeSseHub } from './fake-sse-hub';

const mockRefresh = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: mockRefresh, prefetch: vi.fn(), back: vi.fn(), forward: vi.fn() }),
}));
vi.mock('@/lib/live/sseHub', async () => {
  const helper = await import('./fake-sse-hub');
  return { sseHub: helper.fakeSseHub };
});

function surface(url: string): React.JSX.Element {
  return (
    <DictionaryProvider dict={en}>
      <LiveRefresh url={url} />
    </DictionaryProvider>
  );
}

function deliver(cursor: string | null): Promise<void> {
  return act(async () => {
    fakeSseHub.emitFrame({ cursor });
  });
}

beforeEach(() => {
  fakeSseHub.reset();
  mockRefresh.mockClear();
  Object.defineProperty(document, 'hidden', { configurable: true, value: false });
});

afterEach(() => {
  cleanup();
});

/**
 * The page-level live path: a server-rendered surface re-renders itself through the router when its
 * cursor moves, and never for a frame the page was just rendered from.
 */
describe('page-level live refresh', () => {
  it('opens the surface route it was given', () => {
    render(surface('/api/teams/stream'));
    expect(fakeSseHub.subscriptions).toHaveLength(1);
    expect(fakeSseHub.subscriptions[0].url).toBe('/api/teams/stream');
  });

  it('re-renders only on a cursor the page has not already read', async () => {
    render(surface('/api/teams/stream'));

    // The opening frame is the data the page was rendered from; re-reading here would repeat it.
    await deliver('10');
    expect(mockRefresh).not.toHaveBeenCalled();

    // The heartbeat restates that same cursor, which is no change either.
    await deliver('10');
    expect(mockRefresh).not.toHaveBeenCalled();

    await deliver('11');
    expect(mockRefresh).toHaveBeenCalledTimes(1);

    await deliver('11');
    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });

  it('renders no connection state beside the surface it refreshes', () => {
    const { container } = render(surface('/api/ranking/stream'));
    act(() => fakeSseHub.emitStatus('live'));
    // Why this is pinned: the live badge was the only place the channel's own state reached the
    // screen, and the operator retired it — the surface staying current is the signal, so a status
    // blob reappearing here is a regression rather than a nicety.
    expect(container.textContent).toBe('');
    expect(screen.queryByText(en.live.connected)).toBeNull();
  });
});
