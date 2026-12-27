import {createRouter, type RouterHistory} from '@tanstack/react-router';
import {parseUrlSearch, stringifyUrlSearch} from '../shared/lib/url-search.ts';
import type {PagePath} from '../forge/page-routes.ts';
import {routeTree, type FileRoutesByFullPath} from '../routeTree.gen.ts';
import {PageLoading} from '../shared/ui/loading-state.tsx';
import {t} from '../shared/i18n/i18n.ts';
import {ClientErrorPage} from './recovery-page.tsx';

export function createAppRouter(history?: RouterHistory) {
    return createRouter({
        routeTree,
        history,
        defaultPreload: false,
        scrollRestoration: true,
        parseSearch: parseUrlSearch,
        stringifySearch: stringifyUrlSearch,
        // 换页时站壳不动；新页 180ms 内没就绪才在原位出骨架，和页面自己的 PageLoading 是同一块，页面接手时不换样、不重新淡入。
        defaultPendingComponent: () => <PageLoading immediate label={t('loading.opening')} className="h-full" />,
        defaultPendingMs: 180,
        defaultPendingMinMs: 0,
        defaultOnCatch: (error, errorInfo) => console.error('Page rendering failed', error, errorInfo.componentStack),
        defaultErrorComponent: ({error}) => <ClientErrorPage error={error} />
    });
}

// forge/page-routes.ts is the page table the server and the dev server resolve documents from;
// the file routes under routes/ must be exactly those paths. Either side drifting fails typecheck.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const pathsMatch: Same<keyof FileRoutesByFullPath, PagePath> = true;
void pathsMatch;
