// Recovery pages: copy keys, actions and retry semantics for the status routes. Their paths come from
// forge/page-routes.ts; the static documents Tools/Web/build-pages.ts generates use the same copy and actions.
import {pageRoutes} from '../forge/page-routes.ts';
import type {StatusPageKind} from '../shared/ui/status-kinds.ts';

const statusPageRouteIds = ['forbidden', 'not-found', 'rate-limited', 'error', 'unavailable', 'maintenance'] as const;
type StatusPageId = (typeof statusPageRouteIds)[number];
export type StatusPageStatus = '403' | '404' | '429' | '500' | '503' | 'maintenance';
type StatusPageRetry = 'none' | 're-request';

interface StatusPageAction {
    id: 'retry' | 'home' | 'account' | 'back';
    /** `reload` re-requests the server document; `back` follows returnToPreviousPage. */
    to: '/' | '/account' | 'reload' | 'back';
    labelKey: 'forge.retry' | 'status.home' | 'status.account' | 'status.back';
    /** One amber button per page. */
    primary: boolean;
}

interface StatusPageDescriptor {
    id: StatusPageId;
    path: string;
    status: StatusPageStatus;
    /** The HTTP code the page actually answers with. `maintenance` is a planned 503, so it has one too;
     *  both the recovery route's readout and the generated document's number read it from here instead
     *  of each deriving `status === 'maintenance' ? '503' : status` for themselves. */
    httpCode: string;
    /** The kit's shape: 429 wears 403's (the server refusing), 503 wears 500's (the server failing); only maintenance gets the wrench. */
    kind: StatusPageKind;
    titleKey: string;
    bodyKey: string;
    retry: StatusPageRetry;
}

interface StatusPageMeta {
    status: StatusPageStatus;
    kind: StatusPageKind;
    retry: StatusPageRetry;
}

// The application and Tools/Web/build-pages.ts share these retry semantics:
// 403/404 are not retryable; 429/500/503/maintenance re-request the server document
// because that state cannot be resolved by a client-side route change.
const statusPageMeta: Record<StatusPageId, StatusPageMeta> = {
    forbidden: {status: '403', kind: '403', retry: 'none'},
    'not-found': {status: '404', kind: '404', retry: 'none'},
    'rate-limited': {status: '429', kind: '403', retry: 're-request'},
    error: {status: '500', kind: '500', retry: 're-request'},
    unavailable: {status: '503', kind: '500', retry: 're-request'},
    maintenance: {status: 'maintenance', kind: 'maintenance', retry: 're-request'}
};

export const statusPages: readonly StatusPageDescriptor[] = statusPageRouteIds.map(id => {
    const page = pageRoutes.find(entry => entry.id === id);
    if (!page) throw new Error('STATUS_ROUTE_MISSING: ' + id);
    const meta = statusPageMeta[id];
    return {
        id,
        path: page.path,
        status: meta.status,
        httpCode: meta.status === 'maintenance' ? '503' : meta.status,
        kind: meta.kind,
        titleKey: 'status.' + meta.status + '.title',
        bodyKey: 'status.' + meta.status + '.body',
        retry: meta.retry
    };
});

export function statusPageById(pageId: string): StatusPageDescriptor | undefined {
    return statusPages.find(page => page.id === pageId);
}

/** Display order. Temporary failures lead with retry; 404 leads with home, 403 with the account page.
 *  Back is always offered, and home whenever it is not already the primary action. */
export function statusPageActions(page: StatusPageDescriptor): StatusPageAction[] {
    const actions: StatusPageAction[] = [];
    if (page.retry === 're-request') actions.push({id: 'retry', to: 'reload', labelKey: 'forge.retry', primary: true});
    if (page.id === 'forbidden') actions.push({id: 'account', to: '/account', labelKey: 'status.account', primary: true});
    if (page.id === 'not-found') actions.push({id: 'home', to: '/', labelKey: 'status.home', primary: true});
    actions.push({id: 'back', to: 'back', labelKey: 'status.back', primary: false});
    if (page.id !== 'not-found') actions.push({id: 'home', to: '/', labelKey: 'status.home', primary: false});
    return actions;
}

/** Router entries cover SPA navigation; a same-origin referrer covers document navigation.
 * History length alone also counts external pages and the initial blank tab. */
export function returnToPreviousPage(): void {
    if (
        window.history.length > 1 &&
        (window.history.state?.__TSR_index > 0 || (document.referrer && new URL(document.referrer).origin === window.location.origin))
    ) {
        window.history.back();
    } else {
        window.location.assign('/');
    }
}
