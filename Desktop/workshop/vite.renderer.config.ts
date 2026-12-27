import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import { extractUiTokens } from '../../Tools/Web/ui-tokens.ts';

// The website's design tokens (Web/src/shared/ui/ui.css, dark and light), cut down to the ones the settings window's CSS reads and put
// in front of it: the window looks like the site without loading the site's Tailwind bundle.
const uiCss = fileURLToPath(new URL('../../Web/src/shared/ui/ui.css', import.meta.url));
const siteTokens: Plugin = {
  name: 'forge-site-tokens',
  enforce: 'pre',
  transform(code, id) {
    if (!id.split('?')[0]!.endsWith('/settings/settings.css')) return;
    this.addWatchFile(uiCss);
    return extractUiTokens(readFileSync(uiCss, 'utf8'), code) + code;
  },
};

// The settings window. A development run keeps its data in WorkshopData inside this folder, which the dev server does not watch.
export default defineConfig({
  plugins: [siteTokens],
  server: { port: Number(process.env.FORGE_WORKSHOP_DEV_PORT) || 5191, watch: { ignored: ['**/WorkshopData/**'] } },
});
