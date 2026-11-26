/**
 * The route-to-archetype registry.
 *
 * Every page under `src/app/[locale]/(authenticated)` names one of six content archetypes here, and
 * `__check_page_archetypes.mjs` fails when a page's declaration and its code disagree. The point is
 * not classification: it is that a page supplies facts to a layout instead of drawing its own
 * headings, cards and spacing, so two pages of the same kind cannot disagree about what a section
 * title is.
 *
 * `redirect` is the sixth: a legacy route that forwards and renders no surface of its own.
 */
export type PageArchetype = 'dashboard' | 'list' | 'detail' | 'settings' | 'board' | 'redirect';

/** Which component a page of each archetype must render. */
export const ARCHETYPE_COMPONENT: Record<PageArchetype, string> = {
  dashboard: 'DashboardPage',
  list: 'ListPage',
  detail: 'DetailPage',
  settings: 'SettingsPage',
  board: 'BoardPage',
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
  '/contests/:id/communications': 'board',
  '/contests/:id/countdown': 'detail',
  '/contests/:id/overview': 'detail',
  '/contests/:id/participants': 'detail',
  '/contests/:id/ranking': 'detail',
  '/contests/:id/settings': 'settings',
  '/contests/:id/tasks': 'detail',
  '/deployments': 'list',
  '/docs': 'board',
  '/evaluation/lanes': 'list',
  '/evaluation/submissions': 'list',
  '/evaluation/submissions/:id': 'detail',
  '/evaluation/submissions/:id/evaluation': 'detail',
  '/evaluation/submissions/:id/history': 'detail',
  '/evaluation/submissions/:id/logs': 'detail',
  '/evaluation/submissions/:id/results': 'detail',
  '/evaluation/submissions/:id/summary': 'detail',
  '/groups': 'redirect',
  '/infrastructure/containers': 'list',
  '/infrastructure/deployments': 'list',
  '/infrastructure/ranking': 'list',
  '/infrastructure/resources': 'list',
  '/infrastructure/services': 'list',
  '/maintenance': 'list',
  '/people/teams': 'list',
  '/people/teams/:id': 'detail',
  '/people/teams/:id/contests': 'detail',
  '/people/teams/:id/members': 'detail',
  '/people/teams/:id/overview': 'detail',
  '/people/users': 'list',
  '/people/users/:id': 'detail',
  '/people/users/:id/history': 'detail',
  '/people/users/:id/profile': 'detail',
  '/people/users/:id/teams': 'detail',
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
  '/tasks/:id/datasets': 'detail',
  '/tasks/:id/files': 'detail',
  '/tasks/:id/overview': 'detail',
  '/tasks/:id/settings': 'settings',
  '/teams': 'redirect',
  '/teams/:id': 'redirect',
  '/users': 'redirect',
};
