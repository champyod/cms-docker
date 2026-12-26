import type { LanesBoardData } from '@/lib/api/contracts';
import type { Dictionary } from '@/lib/dictionary';

export type LanesCopy = Dictionary['submissions']['lanesBoard'];

export const LANES_QUERY_KEY = ['evaluation-lanes-board'] as const;

export interface LanesUndo {
  readonly label: string;
  readonly run: () => Promise<void>;
}

export interface LanesFeedback {
  readonly tone: 'error' | 'info';
  readonly message: string;
}

export interface BoardCacheBridge {
  readonly setBoard: (updater: (current: LanesBoardData) => LanesBoardData) => void;
  readonly resetBoard: (previous: LanesBoardData | undefined) => void;
  readonly setFeedback: (feedback: LanesFeedback | null) => void;
  readonly setUndo: (undo: LanesUndo | null) => void;
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : 'Action failed';
}
