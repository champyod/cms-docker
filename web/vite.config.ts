import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// The Rust web server listens on 28992 by default. Dev and preview forward /api to it, and a
// deployment serves dist/ beside that server, so the client always calls same-origin paths.
const DEFAULT_API = 'http://127.0.0.1:28992';

export default defineConfig(({ mode }) => {
  const api = loadEnv(mode, '.', 'CMS_').CMS_WEB_API || DEFAULT_API;
  return {
    plugins: [react()],
    server: { proxy: { '/api': api } },
    preview: { proxy: { '/api': api } },
  };
});
