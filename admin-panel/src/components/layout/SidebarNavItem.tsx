'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/core/Tooltip';
import type { ShellNavItem } from '@/components/navigation/shell-nav';
import { cn } from '@/lib/utils';

export function isActiveRoute(pathname: string, href: string, locale: string): boolean {
  return pathname === href || (href !== `/${locale}` && pathname.startsWith(href));
}

interface NavItemProps {
  item: ShellNavItem;
  collapsed: boolean;
  density?: 'compact' | 'touch';
  onClick?: () => void;
}

/**
 * A page link under its group bar.
 *
 * Topic 12a (2026-11-27) decided the page link is indented 17px under the group bar, carries a "›",
 * and states its selection with a 2px accent outline inset by 2px rather than a fill: the outline
 * says "this is the page you are on" without turning the row into a second kind of button.
 */
export function SidebarNavItem({ item, collapsed, density = 'compact', onClick }: NavItemProps): React.JSX.Element {
  const pathname = usePathname();
  const locale = pathname?.split('/')[1] || 'en';
  const isActive = isActiveRoute(pathname ?? '', item.href, locale);
  const link = (
    <Link href={item.href} onClick={onClick} aria-current={isActive ? 'page' : undefined} className={cn('flex items-center rounded-none text-sm transition-colors focus-visible:ring-2 focus-visible:ring-ring/50', density === 'touch' ? 'h-11' : 'h-9', collapsed ? 'w-9 justify-center px-0' : 'pl-[17px] pr-2', isActive ? 'outline-2 -outline-offset-2 outline-[var(--primary)] text-foreground' : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground')}>
      {!collapsed && (
        <span aria-hidden className={cn('mr-2 shrink-0 text-xs', isActive ? 'text-primary' : 'text-muted-foreground')}>›</span>
      )}
      <item.icon className="size-4 shrink-0" aria-hidden />
      {!collapsed && <span className="ml-2 truncate">{item.label}</span>}
      {collapsed && <span className="sr-only">{item.label}</span>}
    </Link>
  );
  if (!collapsed) return link;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{link}</TooltipTrigger>
      <TooltipContent side="right">{item.label}</TooltipContent>
    </Tooltip>
  );
}

/**
 * The bar that names a navigation group.
 *
 * Topic 12a (2026-11-27) decided a group is a non-routable secondary-filled bar: 1px edge, secondary
 * fill, a square marker, its name and the number of routes under it. A group is not a page, so it is
 * not a link and never takes the selected outline; the marker and the count are what say so.
 */
export function NavGroupBar({ label, count, collapsed }: { label: string; count: number; collapsed: boolean }): React.JSX.Element {
  if (collapsed) return <div className="mx-auto my-3 h-px w-6 bg-border" role="presentation" />;
  return (
    <div className="mt-4 mb-1 flex items-center gap-2 border border-border bg-secondary px-2 py-1">
      <span aria-hidden className="size-1.5 shrink-0 bg-foreground" />
      <span className="truncate text-xs font-bold uppercase tracking-wider text-foreground">{label}</span>
      <span className="ml-auto shrink-0 font-mono text-xs tabular-nums text-muted-foreground">{count}</span>
    </div>
  );
}
