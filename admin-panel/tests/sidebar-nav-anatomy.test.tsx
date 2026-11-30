// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

import { Home } from 'lucide-react';

vi.mock('next/navigation', () => ({ usePathname: () => '/en/contests' }));

import { NavGroupBar, SidebarNavItem } from '@/components/layout/SidebarNavItem';

afterEach(cleanup);

const ITEM = { id: 'contests.list' as const, href: '/en/contests', label: 'Contests', icon: Home, groupId: null };

describe('topic 12a navigation anatomy', () => {
  it('states the current page with a 2px accent outline inset by 2px, not a fill', () => {
    render(<SidebarNavItem item={ITEM} collapsed={false} />);
    const link = screen.getByRole('link', { name: /Contests/ });
    expect(link.getAttribute('aria-current')).toBe('page');
    expect(link.className).toContain('outline-2');
    expect(link.className).toContain('-outline-offset-2');
    expect(link.className).toContain('outline-[var(--primary)]');
    expect(link.className).not.toContain('bg-primary/10');
  });

  it('leaves an unselected page without the outline', () => {
    render(<SidebarNavItem item={{ ...ITEM, id: 'tasks.list', href: '/en/tasks', label: 'Tasks' }} collapsed={false} />);
    const link = screen.getByRole('link', { name: /Tasks/ });
    expect(link.getAttribute('aria-current')).toBeNull();
    expect(link.className).not.toContain('outline-2');
  });

  it('indents the page link 17px under its group bar and carries the chevron', () => {
    render(<SidebarNavItem item={{ ...ITEM, id: 'tasks.list', href: '/en/tasks', label: 'Tasks' }} collapsed={false} />);
    const link = screen.getByRole('link', { name: /Tasks/ });
    expect(link.className).toContain('pl-[17px]');
    expect(link.textContent).toContain('›');
  });

  it('renders the group as a secondary-filled bar with a square marker and its route count', () => {
    const { container } = render(<NavGroupBar label="Administration" count={7} collapsed={false} />);
    const bar = container.firstElementChild;
    expect(bar?.className).toContain('border');
    expect(bar?.className).toContain('bg-secondary');
    expect(bar?.querySelector('span')?.className).toContain('size-1.5');
    expect(bar?.textContent).toContain('Administration');
    expect(bar?.textContent).toContain('7');
    // A group is not a page: no link, so it cannot be reached.
    expect(container.querySelector('a')).toBeNull();
  });
});
