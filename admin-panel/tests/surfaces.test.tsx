import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({
  usePathname: () => '/th/contests/42/overview',
}));

import { DetailSurface, type DetailSurfaceProps } from '@/components/core/DetailSurface';
import { PageSurface, type PageSurfaceProps } from '@/components/core/PageSurface';
import type { SurfaceStatus } from '@/components/core/SurfaceState';
import { buildRoute } from '@/lib/navigation/routes';
import type { BreadcrumbItem, RouteTab } from '@/lib/navigation/types';

const breadcrumbs: readonly BreadcrumbItem[] = [
  { label: 'Contests', href: buildRoute('th', 'contests.list') },
  { label: 'Contest 42', href: buildRoute('th', 'contests.record', { id: 42 }) },
  { label: 'Overview' },
];

const tabs: readonly RouteTab[] = [
  {
    id: 'contests.tabs.overview',
    label: 'Overview',
    href: buildRoute('th', 'contests.tabs.overview', { id: 42 }),
    icon: <span data-testid="overview-icon">O</span>,
  },
  {
    id: 'contests.tabs.settings',
    label: 'Settings',
    href: buildRoute('th', 'contests.tabs.settings', { id: 42 }),
  },
];

function renderPage(status?: SurfaceStatus): string {
  const props = {
    breadcrumbs,
    title: 'Contests',
    actions: <button type="button">Create contest</button>,
    status,
    children: <div data-testid="page-content">Page content</div>,
    className: 'fixture-page',
  } satisfies PageSurfaceProps;
  return renderToStaticMarkup(<PageSurface {...props} />);
}

function renderDetail(status?: SurfaceStatus): string {
  const props = {
    breadcrumbs,
    title: 'Contest 42',
    status,
    tabs,
    actions: <button type="button">Edit contest</button>,
    children: <div data-testid="detail-content">Detail content</div>,
    className: 'fixture-detail',
  } satisfies DetailSurfaceProps;
  return renderToStaticMarkup(<DetailSurface {...props} />);
}

describe('PageSurface', () => {
  it('renders breadcrumbs, title, actions, and children', () => {
    const html = renderPage();
    expect(html).toContain('aria-label="Breadcrumb"');
    expect(html).toContain('href="/th/contests"');
    expect(html).toContain('href="/th/contests/42"');
    expect(html).toContain('Contests');
    expect(html).toContain('Create contest');
    expect(html).toContain('Page content');
  });

  it('carries the decided frame: full width, no subtitle, 20px to the first block', () => {
    const html = renderPage();
    // Topic 13: content full width, one title, no subtitle, first block 20px below the header.
    expect(html).toContain('w-full');
    expect(html).not.toContain('max-w-');
    expect(html).toContain('space-y-5');
    expect(html.match(/<h1/g)).toHaveLength(1);
    expect(html).not.toContain('text-muted-foreground">Manage');
  });

  it('keeps responsive and safe-area spacing without nesting a main element', () => {
    const html = renderPage();
    expect(html).toContain('pb-[env(safe-area-inset-bottom)]');
    expect(html).toContain('md:pb-0');
    expect(html).not.toContain('<main');
  });

  it('places the actions after the title, never between a title and a subtitle', () => {
    const html = renderPage();
    expect(html.indexOf('Contests')).toBeLessThan(html.indexOf('Create contest'));
  });

  it('uses the exact public prop set', () => {
    const props = {
      breadcrumbs,
      title: 'Contests',
      actions: <button type="button">Create</button>,
      status: { kind: 'idle' },
      children: <div>Content</div>,
      className: 'fixture-page',
    } satisfies PageSurfaceProps;
    expect(Object.keys(props)).toEqual([
      'breadcrumbs',
      'title',
      'actions',
      'status',
      'children',
      'className',
    ]);
  });
});

describe('DetailSurface', () => {
  it('renders route tabs, the active tab, icons, actions, and content', () => {
    const html = renderDetail();
    expect(html).toContain('href="/th/contests/42/overview"');
    expect(html).toContain('href="/th/contests/42/settings"');
    expect(html).toContain('aria-current="page"');
    expect(html).toContain('data-testid="overview-icon"');
    expect(html).toContain('Edit contest');
    expect(html).toContain('Detail content');
  });

  it('carries the same frame as the page surface', () => {
    const html = renderDetail();
    expect(html).toContain('w-full');
    expect(html).not.toContain('max-w-');
    expect(html).toContain('space-y-5');
    expect(html.match(/<h1/g)).toHaveLength(1);
  });

  it('uses the exact public prop set', () => {
    const props = {
      breadcrumbs,
      title: 'Contest 42',
      status: { kind: 'idle' },
      tabs,
      actions: <button type="button">Edit</button>,
      children: <div>Content</div>,
      className: 'fixture-detail',
    } satisfies DetailSurfaceProps;
    expect(Object.keys(props)).toEqual([
      'breadcrumbs',
      'title',
      'status',
      'tabs',
      'actions',
      'children',
      'className',
    ]);
  });
});

describe('surface state precedence', () => {
  it.each([
    [{ kind: 'loading', title: 'Loading contests' } satisfies SurfaceStatus, 'Loading contests'],
    [{ kind: 'error', title: 'Could not load contests' } satisfies SurfaceStatus, 'Could not load contests'],
    [{ kind: 'empty', title: 'No contests' } satisfies SurfaceStatus, 'No contests'],
    [{ kind: 'not-found', title: 'Not found' } satisfies SurfaceStatus, 'Not found'],
  ])('renders %s and suppresses feature children', (status, expectedText) => {
    const pageHtml = renderPage(status);
    const detailHtml = renderDetail(status);
    expect(pageHtml).toContain(expectedText);
    expect(detailHtml).toContain(expectedText);
    expect(pageHtml).not.toContain('Page content');
    expect(detailHtml).not.toContain('Detail content');
  });
});
