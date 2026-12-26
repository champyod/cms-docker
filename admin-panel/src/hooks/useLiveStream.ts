'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import type { LiveSectionReads } from '@/lib/live/frames';
import { sseHub, type SseStatus } from '@/lib/live/sseHub';

export type LiveStatus = 'connecting' | 'live' | 'reconnecting' | 'paused';

interface UseLiveStreamOptions<TFrame> {
  /** The stream to watch. Changing it reopens the connection, which is how a query parameter is re-read. */
  url: string;
  /**
   * Called with each frame's payload and the instant the server's read produced it. The instant is
   * what says how old the value is; a surface that shows rows stamps them with it.
   *
   * `sectionReads`, when the frame states any, dates the sections the frame carried forward from a
   * read other than the one that produced the frame. A surface whose frame accumulates several poll
   * tracks resolves each section as `sectionReads?.[section] ?? readAt`; a single-section surface
   * has none and stamps every row with `readAt`, exactly as before.
   */
  onFrame: (frame: TFrame, readAt: string, sectionReads?: LiveSectionReads) => void;
  /**
   * Called when a connection fails; the reconnect still runs. A surface whose first frame is its
   * load uses this to tell "not yet" apart from "never" — the status alone only says reconnecting.
   */
  onError?: () => void;
  /**
   * When false the channel stays closed. A surface turns this on from the state that asks for live
   * data — a viewer who may not read the stream, or a table whose auto-refresh is off.
   */
  enabled?: boolean;
  /**
   * Keeps the connection while the tab is hidden, instead of releasing it.
   *
   * Why a surface would ask for this: the pause exists so a poller does not sample for nobody, which
   * is right for everything drawn on the page — but a channel whose whole purpose is to reach an
   * operator who is not looking at the page cannot reach them by closing. The default stays off.
   */
  followHidden?: boolean;
}

export interface LiveStream {
  status: LiveStatus;
  /**
   * The instant of the newest payload the server has stated on this connection, or null while it has
   * stated none. Why it survives a drop: the data on screen is still from that read, so clearing it
   * would report the surface as dating from nowhere rather than from that instant.
   */
  readAt: string | null;
  /** Reopens the stream so the server sends a fresh snapshot now — used after the user changes something. */
  refresh: () => void;
}

function toLiveStatus(status: SseStatus): LiveStatus {
  if (status === 'live') return 'live';
  if (status === 'reconnecting') return 'reconnecting';
  if (status === 'denied' || status === 'expired') return 'paused';
  return 'connecting';
}

/**
 * Watches one server-push channel for as long as the component is mounted.
 *
 * Why the shared hub and not one EventSource per hook: HTTP/1.1 allows six connections per origin,
 * so a tab that opens several live surfaces starves its own requests. The hub keeps one connection per
 * stream, elects one leader tab per stream, fans frames out to every tab, reconnects with backoff and
 * Last-Event-ID, and refreshes an expired session once before reporting the channel as stopped.
 */
export function useLiveStream<TFrame>({ url, onFrame, onError, enabled = true, followHidden = false }: UseLiveStreamOptions<TFrame>): LiveStream {
  // Why the initial state is read from the document: a tab that mounted in the background must not
  // open a connection at all, and a status set from inside the effect would be a cascading render.
  const initiallyHidden = typeof document !== 'undefined' && document.hidden;
  const [hidden, setHidden] = useState(initiallyHidden);
  const [status, setStatus] = useState<LiveStatus>(() =>
    !enabled || (initiallyHidden && !followHidden) ? 'paused' : 'connecting',
  );
  const [readAt, setReadAt] = useState<string | null>(null);
  const onFrameRef = useRef(onFrame);
  const onErrorRef = useRef(onError);
  const refreshRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    onFrameRef.current = onFrame;
    onErrorRef.current = onError;
  });

  useEffect(() => {
    const onVisibilityChange = (): void => setHidden(document.hidden);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, []);

  const active = enabled && (!hidden || followHidden);

  useEffect(() => {
    if (!active) {
      refreshRef.current = () => undefined;
      return;
    }
    const subscription = sseHub.subscribe<TFrame>(url, {
      onFrame: (frame, frameReadAt, reads) => {
        setReadAt(frameReadAt);
        onFrameRef.current(frame, frameReadAt, reads);
      },
      onStatus: (next) => {
        const mapped = toLiveStatus(next);
        setStatus(mapped);
        if (mapped === 'reconnecting' || mapped === 'paused') onErrorRef.current?.();
      },
    });
    refreshRef.current = () => subscription.refresh();
    return () => {
      subscription.close();
      refreshRef.current = () => undefined;
    };
  }, [url, active]);

  const refresh = useCallback((): void => refreshRef.current(), []);

  // Why the status is derived here: a disabled channel has no connection state of its own, and the
  // pause is the surface's own choice, not something the stream discovered. The read instant is
  // dropped with it: a channel the surface turned off has stated nothing about the data on screen.
  const effectiveStatus: LiveStatus = !enabled || !active ? 'paused' : status;
  return { status: effectiveStatus, readAt: enabled ? readAt : null, refresh };
}
