import type { ForgeConfig } from '@electron-forge/shared-types';
import { MakerSquirrel } from '@electron-forge/maker-squirrel';
import { VitePlugin } from '@electron-forge/plugin-vite';
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

// scripts/build-release.ps1 stages everything the package carries in one folder and sets FORGE_WORKSHOP_STAGE: site/ (the website build
// of this commit, dist/site), publish/ (the self-contained backend exe and plugin/<package>/ for ForgeCore, ForgeEngine and
// ForgeDevelopment, unpacked from the release set's zips) and backend-manifest.json. FORGE_WORKSHOP_VERSION is the one version of
// this build (the deployment uses a number that only goes up); FORGE_WORKSHOP_PREVIOUS is the folder or feed URL holding the last
// release, from which Squirrel makes the delta package.
const stage = process.env.FORGE_WORKSHOP_STAGE ?? '';
const version = process.env.FORGE_WORKSHOP_VERSION;
const previous = process.env.FORGE_WORKSHOP_PREVIOUS;
const icon = (ext: string) => join(__dirname, 'assets', 'icon.' + ext);

const config: ForgeConfig = {
  outDir: process.env.FORGE_WORKSHOP_OUT ?? resolve(__dirname, '..', '..', 'artifacts', 'desktop', 'workshop', 'out'),
  packagerConfig: {
    asar: true,
    name: 'ForgeWorkshop',
    executableName: 'ForgeWorkshop',
    // The exe's icon, which its windows, title bars and the installer's shortcuts show (rendered from the brand mark: Tools/Brand/make-logo.ts --app-icons).
    icon: icon('ico'),
    ...(version ? { appVersion: version } : {}),
    extraResource: stage ? [join(stage, 'site'), join(stage, 'publish'), join(stage, 'backend-manifest.json')] : [],
  },
  hooks: {
    prePackage: async () => {
      const staged = ['site/app.html', 'publish/ForgeDesktop.Backend.exe', 'publish/plugin/ForgeEngine/ForgeEngine.dll', 'backend-manifest.json'];
      if (!stage || staged.some((file) => !existsSync(join(stage, file))))
        throw new Error('Run Desktop/workshop/scripts/build-release.ps1: it stages the site, the backend and the bundled packages and sets FORGE_WORKSHOP_STAGE.');
    },
    // Chromium's own texts (menus, dialogs) in the program's two languages; the other 50-odd make the installer 12 MB larger.
    packageAfterExtract: async (_config, buildPath) => {
      const locales = join(buildPath, 'locales');
      for (const file of readdirSync(locales)) if (!['zh-CN.pak', 'en-US.pak'].includes(file)) rmSync(join(locales, file));
    },
  },
  makers: [
    new MakerSquirrel({
      name: 'ForgeWorkshop',
      authors: 'NAinfini',
      description: 'GTFO Forge local map workshop',
      // One name for every version: the feed release's Setup.exe is replaced in place, so its download link never changes.
      setupExe: 'ForgeWorkshop-Setup.exe',
      setupIcon: icon('ico'),
      ...(version ? { version } : {}),
      ...(previous ? { remoteReleases: previous } : {}),
    }),
  ],
  plugins: [
    new VitePlugin({
      build: [
        { entry: 'src/main/main.ts', config: 'vite.main.config.ts', target: 'main' },
        { entry: 'src/preload/preload.ts', config: 'vite.preload.config.ts', target: 'preload' },
        // The command line's client: the main process writes it beside the launchers (Desktop/shell/cli).
        { entry: '../shell/cli/client.ts', config: 'vite.main.config.ts', target: 'main' },
      ],
      // The window shows the website's own build (forge-app://site); the program has no page of its own.
      renderer: [],
    }),
  ],
};

export default config;
