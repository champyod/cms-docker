import { createRootRoute, createRoute, createRouter, redirect } from '@tanstack/react-router';
import { RootShell } from './routes/root';
import { UsersPage } from './routes/users';

const rootRoute = createRootRoute({ component: RootShell });

const usersRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/users',
  component: UsersPage,
});

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  beforeLoad: () => {
    throw redirect({ to: '/users' });
  },
});

export const router = createRouter({
  routeTree: rootRoute.addChildren([indexRoute, usersRoute]),
});
