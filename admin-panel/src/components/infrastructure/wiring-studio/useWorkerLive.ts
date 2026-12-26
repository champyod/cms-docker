'use client';

import { useCallback, useEffect, useState } from 'react';

import { useLiveStream } from '@/hooks/useLiveStream';
import type { WorkerNodeView } from '@/lib/api/contracts';
import { getWorkersLiveStatus } from '@/lib/api/workers';
import type { WorkersFrame } from '@/lib/live/frames';

export function useWorkerLive(): WorkerNodeView[] {
  const [workers, setWorkers] = useState<WorkerNodeView[]>([]);

  useEffect(() => {
    let cancelled = false;
    void getWorkersLiveStatus()
      .then((status) => {
        if (!cancelled && !status.forbidden) setWorkers(status.workers);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const onFrame = useCallback((frame: WorkersFrame): void => {
    setWorkers(frame.workers);
  }, []);
  useLiveStream<WorkersFrame>({ url: '/api/workers/stream', onFrame });
  return workers;
}
