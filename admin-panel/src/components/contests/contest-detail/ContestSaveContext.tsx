'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/core/Button';
import { useDictionary } from '@/hooks/useDictionary';

export interface ContestSaveTab {
  readonly dirty: boolean;
  readonly saving: boolean;
  readonly save: () => Promise<void>;
  readonly discard: () => void;
}

interface ContestSaveStore {
  readonly tab: ContestSaveTab | null;
  readonly register: (tab: ContestSaveTab | null) => void;
}

const ContestSaveContext = createContext<ContestSaveStore | null>(null);

export function ContestSaveProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  const [tab, setTab] = useState<ContestSaveTab | null>(null);
  const register = useCallback((next: ContestSaveTab | null): void => {
    setTab(next);
  }, []);

  const value = useMemo(() => ({ tab, register }), [tab, register]);
  return (
    <ContestSaveContext.Provider value={value}>
      {children}
    </ContestSaveContext.Provider>
  );
}

export function useRegisterContestSave(tab: ContestSaveTab | null): void {
  const store = useContext(ContestSaveContext);
  const register = store?.register;
  const ref = useRef(tab);
  useEffect(() => {
    ref.current = tab;
  });
  const dirty = tab?.dirty ?? false;
  const saving = tab?.saving ?? false;
  const enabled = tab !== null;

  useEffect(() => {
    if (!register) return;
    if (!enabled) {
      register(null);
      return;
    }
    register({
      dirty,
      saving,
      save: async () => { await ref.current?.save(); },
      discard: () => { ref.current?.discard(); },
    });
    return () => { register(null); };
  }, [register, enabled, dirty, saving]);
}

function useSaveStore(): ContestSaveStore | null {
  return useContext(ContestSaveContext);
}

export function ContestTitleWithSaveState({ name }: { name: string }): React.JSX.Element {
  const store = useSaveStore();
  const dict = useDictionary();
  return (
    <span className="inline-flex flex-wrap items-baseline gap-2">
      {name}
      {store?.tab?.dirty === true && (
        <span className="text-sm font-medium text-warning">{dict.contests.recordSave.unsaved}</span>
      )}
    </span>
  );
}

export function ContestSaveActions(): React.JSX.Element | null {
  const store = useSaveStore();
  const dict = useDictionary();
  const tab = store?.tab;
  if (!tab) return null;
  return (
    <div className="flex items-center gap-2">
      <Button variant="secondary" disabled={!tab.dirty || tab.saving} onClick={tab.discard}>
        {dict.contests.recordSave.discard}
      </Button>
      <Button
        variant="positive"
        loading={tab.saving}
        disabled={!tab.dirty || tab.saving}
        onClick={() => { void tab.save(); }}
      >
        {dict.contests.recordSave.save}
      </Button>
    </div>
  );
}
