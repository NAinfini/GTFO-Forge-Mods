# Desktop Shell

Shared Electron main-process and preload shell used by `ForgeSkin/Editor` (and future desktop tools). Contains no app-specific business logic; each app supplies its own names, paths, backend arguments, and IPC handlers.

## Main Process (`index.ts`)

`createShell(options)` initializes paths and update config before Electron's `ready` event and returns `{ edition, dataDir, log, aiControlOn, aiControlPort, checkUpdate, send, call, loadCheck, appLogTail, window, openWindow, run }`:

- **`dataDir`**: Resolves dev, Squirrel-installed, or portable storage locations and handles safe folder migration (`beforeDataMove`).
- **`backend`**: Launches the companion `.NET` CLI backend over newline-delimited JSON and restarts it on crash.
- **`aiControl`**: Opens Chromium DevTools on `127.0.0.1` when launched with `--ai-control` or the configured environment variable.
- **`updateFeed`**: Squirrel update feed URL (`RELEASES` check only; downloads start on user action).
- **`protocol`**: Registers a safe local file scheme constrained to allowed roots.
- **`loadCheck`**: Surfaces game load/skip errors from `LogOutput.log` cleanly once per game run.

`run({ registerIpc, window })` creates the frameless main browser window with the shared title bar (`mountWindowChrome()` / `TITLEBAR_SLOT` in `titlebar-ids.ts`).

## Preload (`preload.ts`)

`shellBridge()` returns common IPC helpers (`call`, `onEvent`, `onLog`, `onStatus`, `dataDir`, `edition`, dialogs, `openPath`, update calls, `loadCheck`). Register it on a non-conflicting global via `exposeHostBridge(name, api)`.
