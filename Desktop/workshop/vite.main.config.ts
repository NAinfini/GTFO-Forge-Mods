import { defineConfig } from 'vite';
// The main process uses the website's page routes and contracts; zod, which they import, is this app's own declared copy.
export default defineConfig({ resolve: { dedupe: ['zod'] } });
