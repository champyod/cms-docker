# CMS web panel (React)

React 19 + Vite + TanStack Router front end, served as static files beside the Rust API
(`backend/crates/cms-web`). One view is ported: the read-only users list at `/users`. It calls
`/api/users` with the panel's own query parameters (`page`, `perPage`, `search`, `sort`, `dir`)
and reads the same `{success, users, total, totalPages, ...}` body the Next.js route handler
answers with.

## Commands

- `npm ci` — install the locked dependencies; writes `node_modules/` only.
- `npm run <script>` — the package scripts: `dev`, `build` (type-check then bundle to `dist/`),
  `preview` (serve `dist/`). Where `npm run` does not execute scripts, call the same tools directly:
  `./node_modules/.bin/vite`, `./node_modules/.bin/tsc --noEmit && ./node_modules/.bin/vite build`,
  `./node_modules/.bin/vite preview`.
- `dev` and `preview` forward `/api` to the Rust API; `CMS_WEB_API` overrides the default
  `http://127.0.0.1:28992`.
- `bash verify/web/react.sh` — build, serve on `127.0.0.1:28990`, and diff `/users` against the
  tracked capture `web/verify/users.html`; any single-byte difference fails. `--capture` refreshes
  the capture after an intended change.

A deployment serves `dist/` beside the Rust API, so the client's `/api/...` calls stay same-origin.
