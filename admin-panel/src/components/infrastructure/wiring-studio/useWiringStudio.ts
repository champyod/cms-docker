'use client';

import { useCallback, useEffect, useMemo, useReducer, useState } from 'react';

import { useAppRouter } from '@/hooks/useAppRouter';
import { applyBackbone, dryRunBackbone } from '@/lib/api/backbone';
import type { BackboneGraph, DryRunResult } from '@/lib/api/contracts';
import { authCoordinator } from '@/lib/auth/authCoordinator';
import { usePendingAction } from '@/lib/auth/usePendingAction';
import { useDraftSnapshot } from '@/lib/auth/useDraftSnapshot';
import {
  backboneDraftReducer,
  createDraftState,
  isDraftDirty,
} from './draft';
import { matchWorkerLive } from './flow-elements';
import { resolveStudioLayout } from './layout';
import {
  addEntity,
  connectNodes,
  removeEdge,
  removeNode,
  type AddKind,
} from './mutations';
import { useStudioShortcuts } from './useStudioShortcuts';
import { useWorkerLive } from './useWorkerLive';

export const WIRING_STUDIO_SNAPSHOT_KEY = 'wiring-studio-draft';
export const WIRING_STUDIO_APPLY_KEY = 'wiring-studio-apply';

export interface StudioDraftSnapshot {
  readonly baseFingerprint: string;
  readonly draft: BackboneGraph;
}

export interface StudioFeedback {
  readonly tone: 'info' | 'error';
  readonly message: string;
}

interface DraftInit {
  readonly graph: BackboneGraph;
  readonly restored: BackboneGraph | null;
}

function initDraft({ graph, restored }: DraftInit): ReturnType<typeof createDraftState> {
  const base = createDraftState(graph);
  return restored === null
    ? base
    : backboneDraftReducer(base, { type: 'edit', mutate: () => restored });
}

function fingerprint(graph: BackboneGraph): string {
  return JSON.stringify(graph);
}

function isInterrupted(error: string, code?: string): boolean {
  if (code === 'session_expired') return true;
  return /session|unauthori[sz]ed|sign.?in|login|401/i.test(error);
}

export function useWiringStudio(initialGraph: BackboneGraph, route: string, allowRestore: boolean) {
  const baseFingerprint = useMemo(() => fingerprint(initialGraph), [initialGraph]);
  const { draft: savedDraft, save: saveSnapshot, clear: clearSnapshot } =
    useDraftSnapshot<StudioDraftSnapshot>(WIRING_STUDIO_SNAPSHOT_KEY, route);
  const restoredDraft = allowRestore && savedDraft !== null &&
    savedDraft.data.baseFingerprint === baseFingerprint &&
    fingerprint(savedDraft.data.draft) !== baseFingerprint
    ? savedDraft.data.draft
    : null;
  const [state, dispatch] = useReducer(backboneDraftReducer, {
    graph: initialGraph,
    restored: restoredDraft,
  }, initDraft);
  const [restoredNotice, setRestoredNotice] = useState(restoredDraft !== null);
  const [view, setView] = useState<'canvas' | 'table'>(() =>
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(max-width: 1279px)').matches
      ? 'table'
      : 'canvas',
  );
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [dryRun, setDryRun] = useState<DryRunResult | null>(null);
  const [dryRunError, setDryRunError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'dry-run' | 'apply' | null>(null);
  const [feedback, setFeedback] = useState<StudioFeedback | null>(null);
  const router = useAppRouter();
  const liveWorkers = useWorkerLive();
  const { pending: pendingApply, clear: clearPendingApply } = usePendingAction<{ graph: BackboneGraph }>(
    WIRING_STUDIO_APPLY_KEY,
  );

  const dirty = isDraftDirty(state);
  useEffect(() => {
    if (!allowRestore) return;
    if (dirty) saveSnapshot({ baseFingerprint, draft: state.draft });
    else clearSnapshot();
  }, [allowRestore, dirty, baseFingerprint, state.draft, saveSnapshot, clearSnapshot]);

  const liveByServiceId = useMemo(
    () => matchWorkerLive(state.draft, liveWorkers),
    [state.draft, liveWorkers],
  );
  const positions = useMemo(() => resolveStudioLayout(state.draft), [state.draft]);

  const clearDryRun = useCallback((): void => {
    setDryRun(null);
    setDryRunError(null);
  }, []);

  const edit = useCallback((mutate: (draft: BackboneGraph) => BackboneGraph): void => {
    dispatch({ type: 'edit', mutate });
    clearDryRun();
    setFeedback(null);
  }, [clearDryRun]);

  const selectNode = useCallback((id: string | null): void => {
    setSelectedNodeId(id);
    setSelectedEdgeId(null);
  }, []);

  const selectEdge = useCallback((id: string | null): void => {
    setSelectedEdgeId(id);
    setSelectedNodeId(null);
  }, []);

  const clearSelection = useCallback((): void => {
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
  }, []);

  const add = useCallback((kind: AddKind): void => {
    const result = addEntity(state.draft, kind);
    if (result.graph === state.draft) return;
    edit(() => result.graph);
    if (result.nodeId !== undefined) selectNode(result.nodeId);
    if (result.edgeId !== undefined) selectEdge(result.edgeId);
  }, [state.draft, edit, selectNode, selectEdge]);

  const moveNode = useCallback((nodeId: string, position: { x: number; y: number }): void => {
    edit((draft) => ({ ...draft, positions: { ...draft.positions, [nodeId]: position } }));
  }, [edit]);

  const connect = useCallback((sourceId: string, targetId: string): void => {
    const next = connectNodes(state.draft, sourceId, targetId);
    if (next !== state.draft) edit(() => next);
  }, [state.draft, edit]);

  const removeSelectedNode = useCallback((nodeId: string): void => {
    edit((draft) => removeNode(draft, nodeId));
    selectNode(null);
  }, [edit, selectNode]);

  const removeSelectedEdge = useCallback((edgeId: string): void => {
    edit((draft) => removeEdge(draft, edgeId));
    selectEdge(null);
  }, [edit, selectEdge]);

  const undo = useCallback((): void => {
    dispatch({ type: 'undo' });
    clearDryRun();
    setFeedback(null);
  }, [clearDryRun]);

  const redo = useCallback((): void => {
    dispatch({ type: 'redo' });
    clearDryRun();
    setFeedback(null);
  }, [clearDryRun]);

  const discard = useCallback((): void => {
    dispatch({ type: 'discard' });
    clearDryRun();
    setFeedback(null);
    setRestoredNotice(false);
    clearSelection();
  }, [clearDryRun, clearSelection]);

  const dismissRestored = useCallback((): void => setRestoredNotice(false), []);
  useStudioShortcuts(undo, redo);

  const runDryRun = useCallback(async (): Promise<void> => {
    setBusy('dry-run');
    setDryRunError(null);
    setFeedback(null);
    try {
      const outcome = await dryRunBackbone(state.draft);
      if (outcome.success) {
        setDryRun(outcome.result);
        setDryRunError(null);
      } else {
        setDryRun(null);
        setDryRunError(outcome.error);
      }
    } finally {
      setBusy(null);
    }
  }, [state.draft]);

  const applyGraph = useCallback(async (graph: BackboneGraph): Promise<void> => {
    setBusy('apply');
    setFeedback(null);
    authCoordinator.savePendingAction(
      WIRING_STUDIO_APPLY_KEY,
      { label: 'Wiring Studio apply', description: 'Apply the edited wiring topology', data: { graph } },
      route,
    );
    try {
      const outcome = await applyBackbone(graph);
      if (outcome.success) {
        clearPendingApply();
        dispatch({ type: 'reset', graph: outcome.graph });
        clearDryRun();
        setSelectedNodeId(null);
        setSelectedEdgeId(null);
        setRestoredNotice(false);
        setFeedback({ tone: 'info', message: '' });
        router.refresh();
      } else {
        if (!isInterrupted(outcome.error, outcome.code)) clearPendingApply();
        setFeedback({ tone: 'error', message: outcome.error });
      }
    } finally {
      setBusy(null);
    }
  }, [clearDryRun, clearPendingApply, route, router]);

  const apply = useCallback(async (): Promise<void> => {
    if (dryRun === null || !dryRun.ok) return;
    await applyGraph(state.draft);
  }, [dryRun, state.draft, applyGraph]);

  const resumeApply = useCallback(async (): Promise<void> => {
    if (pendingApply === null) return;
    await applyGraph(pendingApply.data.data.graph);
  }, [pendingApply, applyGraph]);

  const discardPending = useCallback((): void => {
    clearPendingApply();
    setFeedback(null);
  }, [clearPendingApply]);

  return {
    state,
    dirty,
    view,
    setView,
    selectedNodeId,
    selectedEdgeId,
    selectNode,
    selectEdge,
    clearSelection,
    liveByServiceId,
    positions,
    dryRun,
    dryRunError,
    busy,
    feedback,
    restoredNotice,
    dismissRestored,
    edit,
    add,
    moveNode,
    connect,
    removeSelectedNode,
    removeSelectedEdge,
    undo,
    redo,
    discard,
    runDryRun,
    apply,
    pendingApply,
    resumeApply,
    discardPending,
  };
}
