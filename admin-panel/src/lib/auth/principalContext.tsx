'use client';

import { createContext, useContext } from 'react';

/**
 * The signed-in admin's id, available to client components before their first draft read.
 *
 * Why a context instead of reading the coordinator's principal: the coordinator learns the
 * principal in an effect, and a child's first render would race it and refuse a draft the admin
 * legitimately wrote.
 */
const PrincipalContext = createContext<string | null>(null);

export const PrincipalProvider = PrincipalContext.Provider;

export function usePrincipal(): string | null {
  return useContext(PrincipalContext);
}
