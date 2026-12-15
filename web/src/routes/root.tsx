import { Outlet } from '@tanstack/react-router';

export function RootShell() {
  return (
    <div className="app">
      <header className="app-header">
        <h1>CMS Admin</h1>
        <nav aria-label="Primary">
          <a href="/users">Users</a>
        </nav>
      </header>
      <main className="app-main">
        <Outlet />
      </main>
    </div>
  );
}
