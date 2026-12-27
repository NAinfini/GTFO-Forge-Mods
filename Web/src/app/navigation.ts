import {parseUrlSearch} from '../shared/lib/url-search.ts';
import {pageRoutes} from '../forge/page-routes.ts';
import type {AnyRouter} from '@tanstack/react-router';

/** Keep browser modifier, target, download and external-link behavior unchanged. */
function internalAnchorTarget(event: MouseEvent, origin: string) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;
    const element = event.target instanceof Element ? event.target : null;
    const anchor = element?.closest<HTMLAnchorElement>('a[href]');
    if (!anchor || anchor.hasAttribute('download') || anchor.hasAttribute('data-native-navigation') || (anchor.target && anchor.target !== '_self'))
        return null;
    const url = new URL(anchor.href, origin);
    if (url.origin !== origin || !pageRoutes.some(page => page.path === url.pathname)) return null;
    return {to: url.pathname, search: parseUrlSearch(url.search), hash: url.hash.slice(1)};
}
export function bindApplicationLinks(router: AnyRouter) {
    const navigate = (event: MouseEvent) => {
        const target = internalAnchorTarget(event, location.origin);
        if (!target) return;
        event.preventDefault();
        void router.navigate(target as never).catch(error => console.error('Navigation failed', error));
    };
    document.addEventListener('click', navigate);
    return () => document.removeEventListener('click', navigate);
}
