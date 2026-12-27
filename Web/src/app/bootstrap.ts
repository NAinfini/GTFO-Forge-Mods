import {createElement} from 'react';
import {createRoot, type Root} from 'react-dom/client';
import {RouterProvider, createBrowserHistory} from '@tanstack/react-router';
import {QueryClientProvider} from '@tanstack/react-query';
import {queryClient} from '../shared/lib/query-client.ts';
import {createAppRouter} from './router.tsx';
import {bindApplicationLinks} from './navigation.ts';
import {readyLanguageForPage} from '../shared/i18n/i18n.ts';
import {installReactComponentTimingCleanup} from './react-component-timing.ts';
import {setContentIdIssuer} from '../forge/content-ids.ts';
import {serverContentIdIssuer} from '../shared/api/content-id-issuer.ts';
import '@fontsource-variable/jetbrains-mono';
import '../shared/ui/ui.css';

/** Switches the boot screen app.html draws to its startup-failure slip. The switch itself lives in app.html,
 *  because it must also work when this bundle never arrives; a recovery document has no boot screen, so its slip stays. */
export function showStartupFailure() {
    (window as Window & {forgeStartupFailed?: () => void}).forgeStartupFailed?.();
}

export function startForgeRouter(container: HTMLElement) {
    setContentIdIssuer(serverContentIdIssuer);
    const focusEvents = new AbortController(),
        focusRoot = document.documentElement;
    focusRoot.dataset.focusMode = 'pointer';
    document.addEventListener(
        'pointerdown',
        () => {
            focusRoot.dataset.focusMode = 'pointer';
        },
        {capture: true, signal: focusEvents.signal}
    );
    document.addEventListener(
        'keydown',
        event => {
            const editing = event.target instanceof Element && event.target.closest('input,textarea,[contenteditable=true]');
            if (event.key === 'Tab' || (!editing && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'Enter', ' '].includes(event.key)))
                focusRoot.dataset.focusMode = 'keyboard';
        },
        {capture: true, signal: focusEvents.signal}
    );
    const disposeComponentTimings = installReactComponentTimingCleanup();
    const history = createBrowserHistory(),
        router = createAppRouter(history);
    const unbind = bindApplicationLinks(router);
    let disposed = false,
        root: Root | undefined;
    // Prepare only the current route alongside its copy. RouterProvider owns the
    // navigation and its pending UI; waiting for the route here would combine the
    // shell and the page into one large first commit. Copy is required before UI.
    const copyReady = readyLanguageForPage(router.state.location.pathname);
    void router.preloadRoute({to: '.', search: true, hash: router.state.location.hash}).catch(error => {
        if (!disposed) console.error('Initial page preload failed', error);
    });
    copyReady.then(
        () => {
            if (disposed) return;
            root = createRoot(container);
            const app = createElement(QueryClientProvider, {client: queryClient}, createElement(RouterProvider, {router}));
            root.render(app);
        },
        error => {
            if (disposed) return;
            showStartupFailure();
            console.error('Application copy failed to load', error);
        }
    );
    return {
        router,
        dispose() {
            if (disposed) return;
            disposed = true;
            disposeComponentTimings();
            focusEvents.abort();
            delete focusRoot.dataset.focusMode;
            unbind();
            root?.unmount();
            queryClient.clear();
            history.destroy();
        }
    };
}
