import {createRootRoute, redirect} from '@tanstack/react-router';
import {AppShell, ShellLoading} from '../app/app-shell.tsx';
import {RecoveryPage} from '../app/recovery-page.tsx';
import {preloadPageCode} from '../app/page-code.ts';
import {preloadDataResources} from '../forge/lib/data-resource.ts';
import {dataResourcesForPage} from '../forge/lib/data-resource-paths.ts';
import {pageOfPath} from '../forge/page-routes.ts';
import {inWorkshop, siteOmits} from '../shared/desktop-host.ts';
import {readyLanguageForPage} from '../shared/i18n/i18n.ts';

export const Route = createRootRoute({
    beforeLoad: async ({location, matches, abortController}) => {
        const page = pageOfPath(location.pathname)?.id ?? '';
        if (siteOmits(page)) throw redirect({to: '/', replace: true});
        if (page === 'install' && inWorkshop()) throw redirect({to: '/settings', hash: 'settings-profile', replace: true});
        preloadPageCode(matches.at(-1)?.routeId, location.pathname, location.searchStr);
        await Promise.all([
            preloadDataResources(dataResourcesForPage(location.pathname, location.searchStr), abortController.signal),
            readyLanguageForPage(location.pathname)
        ]);
    },
    component: AppShell,
    pendingMs: 0,
    pendingMinMs: 0,
    pendingComponent: ShellLoading,
    // Search stays the raw string map url-search.ts parses; pages read their own keys.
    validateSearch: (search: Record<string, unknown>) => search,
    notFoundComponent: () => <RecoveryPage pageId="not-found" />
});
