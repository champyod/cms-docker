import { createRootRoute, createRoute, createRouter, redirect } from '@tanstack/react-router';
import { RootShell } from './routes/root';
import { UsersPage } from './routes/users';
import { GroupsPage } from './routes/groups';
import { ManagersPage } from './routes/managers';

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

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  beforeLoad: () => {
    throw redirect({ to: '/users' });
  },
});

export const router = createRouter({
  routeTree: rootRoute.addChildren([indexRoute, usersRoute, groupsRoute, managersRoute]),
});
