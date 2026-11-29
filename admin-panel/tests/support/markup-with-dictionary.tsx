import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { DictionaryProvider } from '@/components/providers/DictionaryProvider';
import en from '@/dictionaries/en.json';

/**
 * Static markup for a component that reads its copy from the dictionary provider.
 *
 * Why a helper: a component using useDictionary throws outside a provider, and a harness that mounts it
 * bare reports that as a component bug. One place supplies the English dictionary so a locale-aware
 * component can be checked for markup, not for its provider wiring.
 */
export function markupWithDictionary(ui: ReactElement): string {
  return renderToStaticMarkup(<DictionaryProvider dict={en}>{ui}</DictionaryProvider>);
}
