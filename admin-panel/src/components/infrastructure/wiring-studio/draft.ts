import type { BackboneGraph } from '@/lib/api/contracts';

export const DRAFT_HISTORY_LIMIT = 50;

export interface BackboneDraftState {
  readonly base: BackboneGraph;
  readonly draft: BackboneGraph;
  readonly past: readonly BackboneGraph[];
  readonly future: readonly BackboneGraph[];
}

export type BackboneDraftAction =
  | { readonly type: 'reset'; readonly graph: BackboneGraph }
  | { readonly type: 'discard' }
  | { readonly type: 'edit'; readonly mutate: (draft: BackboneGraph) => BackboneGraph }
  | { readonly type: 'undo' }
  | { readonly type: 'redo' };

export function createDraftState(graph: BackboneGraph): BackboneDraftState {
  return { base: graph, draft: graph, past: [], future: [] };
}

export function isDraftDirty(state: BackboneDraftState): boolean {
  return state.past.length > 0 || JSON.stringify(state.draft) !== JSON.stringify(state.base);
}

function withHistory(state: BackboneDraftState, next: BackboneGraph): BackboneDraftState {
  return {
    base: state.base,
    draft: next,
    past: [...state.past, state.draft].slice(-DRAFT_HISTORY_LIMIT),
    future: [],
  };
}

export function backboneDraftReducer(
  state: BackboneDraftState,
  action: BackboneDraftAction,
): BackboneDraftState {
  switch (action.type) {
    case 'reset':
      return createDraftState(action.graph);
    case 'discard':
      return createDraftState(state.base);
    case 'edit': {
      const next = action.mutate(state.draft);
      if (JSON.stringify(next) === JSON.stringify(state.draft)) return state;
      return withHistory(state, next);
    }
    case 'undo': {
      if (state.past.length === 0) return state;
      const previous = state.past[state.past.length - 1];
      return {
        base: state.base,
        draft: previous,
        past: state.past.slice(0, -1),
        future: [state.draft, ...state.future],
      };
    }
    case 'redo': {
      if (state.future.length === 0) return state;
      const [next, ...rest] = state.future;
      return {
        base: state.base,
        draft: next,
        past: [...state.past, state.draft].slice(-DRAFT_HISTORY_LIMIT),
        future: rest,
      };
    }
  }
}
