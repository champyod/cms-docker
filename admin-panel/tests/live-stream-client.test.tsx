// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useLiveStream } from '@/hooks/useLiveStream';

interface FakeSubscription {
  url: string;
  onStatus?: (status: string) => void;
  onFrame?: (frame: unknown, readAt: string, reads?: unknown) => void;
  onError?: (error: { kind: string }) => void;
  close: ReturnType<typeof vi.fn>;
  refresh: ReturnType<typeof vi.fn>;
}

const hub = vi.hoisted(() => ({ subscriptions: [] as FakeSubscription[] }));

vi.mock('@/lib/live/sseHub', () => ({
  sseHub: {
    subscribe: (url: string, handlers: Pick<FakeSubscription, 'onStatus' | 'onFrame' | 'onError'>) => {
      const close = vi.fn();
      const refresh = vi.fn();
      hub.subscriptions.push({ url, ...handlers, close, refresh });
      return { close, refresh, getStatus: () => 'connecting' };
    },
  },
}));

function Harness(): React.JSX.Element {
  const { status, readAt, refresh } = useLiveStream<{ ok: true }>({
    url: '/api/resources/stream',
    onFrame: () => undefined,
  });
  return (
    <div>
      <span>{status}</span>
      <span>{readAt ?? 'none'}</span>
      <button onClick={refresh}>refresh</button>
    </div>
  );
}

function DisabledHarness(): React.JSX.Element {
  const { status } = useLiveStream<{ ok: true }>({
    url: '/api/questions/stream',
    onFrame: () => undefined,
    enabled: false,
  });
  return <span>{status}</span>;
}

/** A channel that exists to reach an operator who is not looking at the panel. */
function FollowHiddenHarness(): React.JSX.Element {
  const { status } = useLiveStream<{ ok: true }>({
    url: '/api/notifications/stream',
    onFrame: () => undefined,
    followHidden: true,
  });
  return <span>{status}</span>;
}

beforeEach(() => {
  hub.subscriptions = [];
  Object.defineProperty(document, 'hidden', { configurable: true, value: false });
});

afterEach(() => {
  cleanup();
});

describe('the live stream hook over the shared SSE hub', () => {
  it('subscribes once through the hub and follows its status', () => {
    render(<Harness />);
    expect(hub.subscriptions).toHaveLength(1);
    expect(hub.subscriptions[0].url).toBe('/api/resources/stream');
    expect(screen.getByText('connecting')).toBeTruthy();

    act(() => hub.subscriptions[0].onStatus?.('live'));
    expect(screen.getByText('live')).toBeTruthy();
    act(() => hub.subscriptions[0].onStatus?.('reconnecting'));
    expect(screen.getByText('reconnecting')).toBeTruthy();
    act(() => hub.subscriptions[0].onStatus?.('denied'));
    expect(screen.getByText('paused')).toBeTruthy();
    act(() => hub.subscriptions[0].onStatus?.('expired'));
    expect(screen.getByText('paused')).toBeTruthy();
    expect(hub.subscriptions).toHaveLength(1);
  });

  it('delivers frames with their read instant and refreshes through the subscription', () => {
    render(<Harness />);
    expect(screen.getByText('none')).toBeTruthy();

    act(() => hub.subscriptions[0].onFrame?.({ ok: true }, '2026-12-25T00:00:00.000Z'));
    expect(screen.getByText('2026-12-25T00:00:00.000Z')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'refresh' }));
    expect(hub.subscriptions[0].refresh).toHaveBeenCalledTimes(1);
  });

  it('opens no subscription while the channel is not enabled, and reports the pause', () => {
    render(<DisabledHarness />);
    expect(screen.getByText('paused')).toBeTruthy();
    expect(hub.subscriptions).toHaveLength(0);
  });

  it('releases the subscription when the tab is hidden and reopens it on return', () => {
    let hidden = false;
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
    render(<Harness />);
    expect(hub.subscriptions).toHaveLength(1);

    hidden = true;
    act(() => document.dispatchEvent(new Event('visibilitychange')));
    expect(screen.getByText('paused')).toBeTruthy();
    expect(hub.subscriptions[0].close).toHaveBeenCalledTimes(1);

    hidden = false;
    act(() => document.dispatchEvent(new Event('visibilitychange')));
    expect(hub.subscriptions).toHaveLength(2);
    expect(screen.getByText('connecting')).toBeTruthy();
  });

  it('keeps a follow-hidden channel subscribed while the tab is hidden, and reopens nothing on return', () => {
    let hidden = true;
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
    render(<FollowHiddenHarness />);

    expect(hub.subscriptions).toHaveLength(1);
    act(() => document.dispatchEvent(new Event('visibilitychange')));
    expect(hub.subscriptions[0].close).not.toHaveBeenCalled();

    hidden = false;
    act(() => document.dispatchEvent(new Event('visibilitychange')));
    expect(hub.subscriptions).toHaveLength(1);
    expect(hub.subscriptions[0].close).not.toHaveBeenCalled();
  });
});
