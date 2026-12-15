import { createRootRoute, createRoute, createRouter, redirect } from '@tanstack/react-router';
import { RootShell } from './routes/root';
import { UsersPage } from './routes/users';
import { GroupsPage } from './routes/groups';
import { ManagersPage } from './routes/managers';
import { ContestUsernamesPage } from './routes/contest-usernames';
import { LogoPage } from './routes/logo';
import { ContestEditPage } from './routes/contest-edit';

const rootRoute = createRootRoute({ component: RootShell });

const usersRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/users',
  component: UsersPage,
});

const groupsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/groups',
  component: GroupsPage,
});

const managersRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/datasets/$id/managers',
  component: ManagersPage,
});

const contestUsernamesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/contest-usernames',
  component: ContestUsernamesPage,
});

const logoRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/ranking/logo',
  component: LogoPage,
});

const contestEditRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/contests/edit',
  component: ContestEditPage,
});

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  beforeLoad: () => {
    throw redirect({ to: '/users' });
  },
});

export const router = createRouter({
  routeTree: rootRoute.addChildren([indexRoute, usersRoute, groupsRoute, managersRoute, contestUsernamesRoute, logoRoute, contestEditRoute]),
});
