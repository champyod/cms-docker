import type { ReactElement, ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined }),
}));
vi.mock('next/navigation', () => ({
  redirect: (target: string) => {
    throw new Error(`unexpected redirect: ${target}`);
  },
}));
vi.mock('@/i18n', () => ({ getDictionary: async () => ({}) }));
vi.mock('@/lib/api/server/auth', () => ({
  loadSessionBootstrap: async () => ({
    success: true,
    admin: { id: 7, username: 'ada' },
    permissions: ['admin:read', 'task:list'],
  }),
}));
vi.mock('@/components/providers/PanelProviders', () => ({
  PanelProviders: () => null,
}));
vi.mock('@/components/layout/Header', () => ({
  Header: () => null,
}));
vi.mock('@/components/layout/Sidebar', () => ({
  SIDEBAR_STORAGE_KEY: 'sidebar',
  Sidebar: () => null,
}));
vi.mock('@/components/layout/MobileNav', () => ({ MobileNav: () => null }));
vi.mock('@/components/core/PageBackground', () => ({ PageBackground: () => null }));
vi.mock('@/components/core/Layout', () => ({ Stack: () => null }));
vi.mock('@/components/layout/ShortcutOverlay', () => ({ ShortcutLayer: () => null }));
vi.mock('@/components/layout/ScrollReset', () => ({
  MAIN_SCROLL_CONTAINER_ID: 'main',
  ScrollReset: () => null,
}));
vi.mock('@/components/providers/DeployContestProvider', () => ({
  DeployContestProvider: () => null,
}));
vi.mock('@/components/providers/DictionaryProvider', () => ({
  DictionaryProvider: () => null,
}));
vi.mock('@/components/providers/ConfirmProvider', () => ({ ConfirmProvider: () => null }));
vi.mock('@/lib/live/notifications', () => ({ LiveNotificationProvider: () => null }));

import AuthenticatedLayout from '@/app/[locale]/(authenticated)/layout';
import { Header } from '@/components/layout/Header';
import { Sidebar } from '@/components/layout/Sidebar';
import { PanelProviders } from '@/components/providers/PanelProviders';

function findElement(node: ReactNode, type: unknown): ReactElement<Record<string, unknown>> | null {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findElement(child, type);
      if (found !== null) return found;
    }
    return null;
  }
  if (typeof node !== 'object' || node === null || !('type' in node)) return null;
  const element = node as ReactElement<Record<string, unknown>>;
  if (element.type === type) return element;
  return findElement(element.props.children as ReactNode, type);
}

describe('the authenticated layout session bootstrap', () => {
  it('passes the API session admin and permission keys into the shell', async () => {
    const tree = await AuthenticatedLayout({ children: null, params: Promise.resolve({ locale: 'en' }) });
    const panel = findElement(tree, PanelProviders);
    const header = findElement(tree, Header);
    const sidebar = findElement(tree, Sidebar);

    expect(panel?.props.adminId).toBe('7');
    expect(header?.props.username).toBe('ada');
    expect(header?.props.permissionKeys).toEqual(['admin:read', 'task:list']);
    expect(sidebar?.props.permissionKeys).toEqual(['admin:read', 'task:list']);
  });
});
