'use client';

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from 'react';

/**
 * The page action slot: one place in a record header where the open tab puts its own action.
 *
 * WHY this exists: topic 16 B (2026-11-29) decided the save is the page action, while the form and its
 * state live inside the tab. The tab publishes the button; the header renders it where the page's
 * primary action belongs. One slot per record shell, so two tabs can never both claim the header.
 *
 * WHY it is modelled on ModuleActionSlot: the panel already moves a panel's action up to its shell
 * header this way. A second mechanism for the same idea would be two ways to place one button.
 *
 * The store is read with useSyncExternalStore so a published node reaches the outlet in the same
 * React tree. On the server nothing is published yet, so the outlet renders nothing and the button
 * appears when the tab mounts; that is the price of an action that owns form state, and it is the
 * same price the module shell already pays.
 */
interface PageActionStore {
  readonly publish: (action: ReactNode) => void;
  readonly subscribe: (listener: () => void) => () => void;
  readonly read: () => ReactNode;
}

function createPageActionStore(): PageActionStore {
  let current: ReactNode = null;
  const listeners = new Set<() => void>();
  return {
    publish: (action): void => {
      if (Object.is(current, action)) return;
      current = action;
      for (const listener of listeners) listener();
    },
    subscribe: (listener): (() => void) => {
      listeners.add(listener);
      return (): void => {
        listeners.delete(listener);
      };
    },
    read: (): ReactNode => current,
  };
}

const PageActionStoreContext = createContext<PageActionStore | null>(null);

export function PageActionScope({ children }: { readonly children: ReactNode }): React.JSX.Element {
  const store = useMemo(() => createPageActionStore(), []);
  return <PageActionStoreContext.Provider value={store}>{children}</PageActionStoreContext.Provider>;
}

const NOOP_SUBSCRIBE = (): (() => void) => (): void => {};
const NO_ACTION = (): ReactNode => null;

/** Where the page action renders: the surface header's action row, never a card body. */
export function PageActionOutlet(): React.JSX.Element | null {
  const store = useContext(PageActionStoreContext);
  const action = useSyncExternalStore(
    store === null ? NOOP_SUBSCRIBE : store.subscribe,
    store === null ? NO_ACTION : store.read,
    NO_ACTION,
  );
  return action === null ? null : <>{action}</>;
}

/** Called by a tab with the action it owns; a null/undefined action withdraws it. */
export function usePublishPageAction(action: ReactNode): void {
  const store = useContext(PageActionStoreContext);
  useEffect(() => {
    if (!store) return;
    store.publish(action);
    return (): void => {
      store.publish(null);
    };
  }, [store, action]);
}
