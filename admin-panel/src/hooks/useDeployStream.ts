'use client';

import { useCallback, useMemo, useRef, useEffect } from 'react';
import { toast } from 'sonner';
import { parseDeployPercent, type DeployStatus } from '@/lib/deploy-percent.shared';
import { withBasePath } from '@/lib/base-path';
import { DEPLOY_IDLE_TIMEOUT_MS, DEPLOY_POLL_MS } from '@/lib/constants/deploy';
import { createDeployToast, showDeployResult } from '@/lib/deployToast';
import { sseHub, type SseSubscription } from '@/lib/live/sseHub';
import { useDictionary } from '@/hooks/useDictionary';
import type { DeployState } from '@/hooks/useDeployContest';

interface StreamPayload {
  status: DeployStatus;
  contestId?: number;
  startedAt?: string;
  log: string;
  percent: number | null;
  error?: string;
  warning?: string;
  success: boolean;
}

export function useDeployStream(
  setState: React.Dispatch<React.SetStateAction<DeployState>>,
  toastIdRef: React.MutableRefObject<string | number | null>,
  mountedRef: React.MutableRefObject<boolean>,
): {
  startStreaming: (operationId: string, contestId: number) => void;
  stopStreaming: () => void;
} {
  const subscriptionRef = useRef<SseSubscription | null>(null);
  const lastFrameAtRef = useRef<number>(0);
  const idleTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const runRef = useRef(0);
  const toasts = useDictionary().toasts.deploy;
  const toastHelper = useMemo(() => createDeployToast(toasts), [toasts]);

  const stopStreaming = useCallback((): void => {
    runRef.current += 1;
    subscriptionRef.current?.close();
    subscriptionRef.current = null;
    if (idleTimerRef.current !== null) {
      clearInterval(idleTimerRef.current);
      idleTimerRef.current = null;
    }
  }, []);

  const dismissProgressToast = useCallback(() => {
    toastHelper.dismiss(toastIdRef);
  }, [toastHelper, toastIdRef]);

  const updateProgressToast = useCallback(
    (percent: number | null, contestId: number, status: string) => {
      toastHelper.showProgress(percent, contestId, status, toastIdRef);
    },
    [toastHelper, toastIdRef],
  );

  // The authenticated provider owns this hook, so page navigation never runs this cleanup.
  useEffect(() => stopStreaming, [stopStreaming]);

  const startStreaming = useCallback(
    (operationId: string, contestId: number) => {
      stopStreaming();
      const runId = runRef.current;
      lastFrameAtRef.current = Date.now();

      const handleFrame = (data: StreamPayload): void => {
        if (!mountedRef.current || runRef.current !== runId) return;
        lastFrameAtRef.current = Date.now();
        const percent = data.percent ?? parseDeployPercent(data.log);
        if (data.status === 'running') {
          setState((previous) => ({ ...previous, phase: 'polling', status: 'running', log: data.log || previous.log, percent }));
          updateProgressToast(percent, contestId, 'running');
          return;
        }
        stopStreaming();
        dismissProgressToast();
        // A 'timeout' is this watch ending, not the deploy failing: it carries no error, and the
        // panel says, in the operator's language, that the deploy continues in the background.
        const released = data.status === 'timeout';
        const phaseMap: Record<string, DeployState['phase']> = { completed: 'completed', failed: 'failed', timeout: 'timeout', not_found: 'failed' };
        setState({
          phase: phaseMap[data.status] ?? 'failed',
          contestId,
          operationId,
          status: data.status,
          error: released ? null : data.error || null,
          warning: released ? toasts.watchingStoppedDescription : data.warning || null,
          log: data.log || '',
          percent: percent ?? (data.status === 'completed' ? 100 : null),
          startedAt: data.startedAt || null,
        });
        showDeployResult(toasts, data.status, contestId, data.error);
      };

      // Why this clock measures frames and not build output: the stream sends a status frame at least
      // every DEPLOY_HEARTBEAT_MS while the deploy runs, so reaching this timeout means the connection
      // is gone — never that a build step went quiet. What the panel reports then is that it stopped
      // watching, which is all that stopped: the operation keeps its process and its guard, and the
      // server settles it when that process exits.
      idleTimerRef.current = setInterval(() => {
        if (Date.now() - lastFrameAtRef.current > DEPLOY_IDLE_TIMEOUT_MS) {
          stopStreaming();
          dismissProgressToast();
          if (!mountedRef.current) return;
          // Functional update: the last log line and progress are still the truth about the deploy.
          setState((previous) => ({
            ...previous,
            phase: 'timeout',
            status: 'timeout',
            error: null,
            warning: toasts.watchingStoppedDescription,
          }));
          toast.warning(toasts.watchingStoppedTitle, { description: toasts.watchingStoppedDescription });
        }
      }, DEPLOY_POLL_MS);

      // The shared hub owns the connection: one stream per tab, backoff, Last-Event-ID replay and the
      // single session refresh, so a deploy watch no longer opens a second EventSource of its own.
      subscriptionRef.current = sseHub.subscribe<StreamPayload>(withBasePath(`/api/deploy/status/${operationId}`), {
        onFrame: (frame) => handleFrame(frame),
        onStatus: (status) => {
          if ((status === 'denied' || status === 'expired') && runRef.current === runId) stopStreaming();
        },
      });
    },
    [stopStreaming, dismissProgressToast, updateProgressToast, setState, mountedRef, toasts],
  );

  return { startStreaming, stopStreaming };
}
