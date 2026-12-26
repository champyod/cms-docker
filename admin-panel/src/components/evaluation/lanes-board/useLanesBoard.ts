'use client';

import { useCallback, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import { useWorkerLive } from '@/components/infrastructure/wiring-studio/useWorkerLive';
import type { LanesBoardData } from '@/lib/api/contracts';
import { getLanesBoard } from '@/lib/api/lanes';
import { useLiveCursor } from '@/lib/live/use-live-cursor';
import { workerLiveMap } from './lanes-model';
import { LANES_QUERY_KEY, type LanesFeedback, type LanesUndo } from './lanes-types';
import { useLanesActions } from './useLanesActions';

export function useLanesBoard(initialBoard: LanesBoardData) {
  const queryClient = useQueryClient();
  const { data } = useQuery({
    queryKey: LANES_QUERY_KEY,
    queryFn: getLanesBoard,
    initialData: initialBoard,
    staleTime: 30_000,
  });
  const board = data ?? initialBoard;
  const [feedback, setFeedback] = useState<LanesFeedback | null>(null);
  const [undo, setUndo] = useState<LanesUndo | null>(null);
  const liveWorkers = useWorkerLive();
  const liveByServiceId = useMemo(() => workerLiveMap(board, liveWorkers), [board, liveWorkers]);

  const setBoard = useCallback((updater: (current: LanesBoardData) => LanesBoardData): void => {
    queryClient.setQueryData<LanesBoardData>(LANES_QUERY_KEY, (current) =>
      current === undefined ? current : updater(current),
    );
  }, [queryClient]);

  const resetBoard = useCallback((previous: LanesBoardData | undefined): void => {
    if (previous !== undefined) queryClient.setQueryData(LANES_QUERY_KEY, previous);
  }, [queryClient]);

  useLiveCursor('/api/evaluation/lanes/stream', () => {
    void queryClient.invalidateQueries({ queryKey: LANES_QUERY_KEY });
  });

  const actions = useLanesActions(board, { setBoard, resetBoard, setFeedback, setUndo });

  const undoLast = useCallback(async (): Promise<void> => {
    if (undo === null) return;
    const entry = undo;
    try {
      await entry.run();
      setUndo(null);
      setFeedback({ tone: 'info', message: entry.label });
    } catch {
      setUndo(null);
    }
  }, [undo]);

  return {
    board,
    liveByServiceId,
    feedback,
    undo,
    dismissFeedback: (): void => setFeedback(null),
    dismissUndo: (): void => setUndo(null),
    undoLast,
    ...actions,
  };
}

export { LANES_QUERY_KEY } from './lanes-types';
export type { LanesFeedback, LanesUndo } from './lanes-types';
