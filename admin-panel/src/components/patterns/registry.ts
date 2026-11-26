/**
 * The route-to-archetype registry.
 *
 * Every page under `src/app/[locale]/(authenticated)` names one of six content archetypes here, and
 * `__check_page_archetypes.mjs` fails when a page's declaration and its code disagree. The point is
 * not classification: it is that a page supplies facts to a layout instead of drawing its own
 * headings, cards and spacing, so two pages of the same kind cannot disagree about what a section
 * title is.
 *
 * `tab` is the sixth: a sub-surface of a record. It renders inside the record's own detail shell,
 * so it must not draw a header, a tab strip or a card frame — the shell already did, and a second
 * one is the duplication this registry exists to prevent. It also makes the classification honest:
 * `/contests/1/overview` is not a page in its own right, it is a tab of contest 1.
 *
 * `redirect` is the seventh: a legacy route that forwards and renders no surface of its own.
 */
export type PageArchetype = 'dashboard' | 'list' | 'detail' | 'settings' | 'board' | 'tab' | 'redirect';

/** Which component a page of each archetype must render. */
export const ARCHETYPE_COMPONENT: Record<PageArchetype, string> = {
  dashboard: 'DashboardPage',
  list: 'ListPage',
  detail: 'DetailPage',
  settings: 'SettingsPage',
  board: 'BoardPage',
  tab: 'RecordTab',
  redirect: 'RedirectPage',
};

/** The archetype each route declares. */
export const PAGE_ARCHETYPE_BY_ROUTE: Record<string, PageArchetype> = {
  '/': 'dashboard',
  '/administration/admins': 'list',
  '/administration/audit': 'list',
  '/administration/groups': 'list',
  '/admins': 'redirect',
  '/appearance': 'settings',
  '/audit': 'redirect',
  '/containers': 'list',
  '/contests': 'list',
  '/contests/:id': 'detail',
  '/contests/:id/communications': 'tab',
  '/contests/:id/countdown': 'tab',
  '/contests/:id/overview': 'tab',
  '/contests/:id/participants': 'tab',
  '/contests/:id/ranking': 'tab',
  '/contests/:id/settings': 'tab',
  '/contests/:id/tasks': 'tab',
  '/deployments': 'list',
  '/docs': 'board',
  '/evaluation/lanes': 'list',
  '/evaluation/submissions': 'list',
  '/evaluation/submissions/:id': 'detail',
  '/evaluation/submissions/:id/evaluation': 'tab',
  '/evaluation/submissions/:id/history': 'tab',
  '/evaluation/submissions/:id/logs': 'tab',
  '/evaluation/submissions/:id/results': 'tab',
  '/evaluation/submissions/:id/summary': 'tab',
  '/groups': 'redirect',
  '/infrastructure/containers': 'list',
  '/infrastructure/deployments': 'list',
  '/infrastructure/ranking': 'list',
  '/infrastructure/resources': 'list',
  '/infrastructure/services': 'list',
  '/maintenance': 'list',
  '/people/teams': 'list',
  '/people/teams/:id': 'detail',
  '/people/teams/:id/contests': 'tab',
  '/people/teams/:id/members': 'tab',
  '/people/teams/:id/overview': 'tab',
  '/people/users': 'list',
  '/people/users/:id': 'detail',
  '/people/users/:id/history': 'tab',
  '/people/users/:id/profile': 'tab',
  '/people/users/:id/teams': 'tab',
  '/permissions': 'list',
  '/ranking': 'list',
  '/ranking/appearance': 'list',
  '/ranking/credits': 'list',
  '/ranking/settings': 'settings',
  '/ranking/users': 'board',
  '/ranking/users/:key': 'detail',
  '/resources': 'list',
  '/search': 'list',
  '/security/blocks': 'list',
  '/security/overview': 'board',
  '/security/patching': 'list',
  '/security/tls': 'list',
  '/security/waf': 'list',
  '/settings': 'settings',
  '/submissions': 'list',
  '/submissions/lanes': 'list',
  '/system/about': 'board',
  '/system/appearance': 'settings',
  '/system/backup-restore': 'list',
  '/system/docs': 'list',
  '/system/maintenance': 'list',
  '/system/settings': 'settings',
  '/tasks': 'list',
  '/tasks/:id': 'detail',
  '/tasks/:id/datasets': 'tab',
  '/tasks/:id/files': 'tab',
  '/tasks/:id/overview': 'tab',
  '/tasks/:id/settings': 'tab',
  '/teams': 'redirect',
  '/teams/:id': 'redirect',
  '/users': 'redirect',
};
