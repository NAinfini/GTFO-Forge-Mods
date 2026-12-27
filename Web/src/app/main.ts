import '../forge/lib/zod-jitless.ts';
import {showStartupFailure, startForgeRouter} from './bootstrap.ts';
import {installErrorCount} from './error-count.ts';
import {installDesktopHostPorts} from '../shared/desktop-ports.ts';
import {recordUncaught} from '../shared/lib/recent-errors.ts';
const container = document.getElementById('forge-app');
if (!container) throw new Error('Application root is missing');
document.body.classList.add('site-page');
installErrorCount();
// The page's own memory of its uncaught errors, for a problem report the author confirms; never sent by itself.
recordUncaught();
// Inside the local map workshop its host ports replace the browser ones before anything reads them; on the website this does nothing.
installDesktopHostPorts();
export const app = (() => {
    try {
        return startForgeRouter(container);
    } catch (error) {
        showStartupFailure();
        console.error('Application initialization failed', error);
        throw error;
    }
})();
if (import.meta.hot) import.meta.hot.dispose(() => app.dispose());
