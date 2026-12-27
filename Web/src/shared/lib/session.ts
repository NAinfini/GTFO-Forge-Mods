import {requestJson} from '../api/api.ts';
import {endpoints, type SessionResponse, sessionResponseSchema} from '../../forge/api-contract.ts';
import {createListeners} from '../../forge/lib/listeners.ts';
import {responseError} from '../api/response-error.ts';
import {desktopHost} from '../desktop-host.ts';
// Presentation state only. Every protected request is independently authorized by the server.
let current: SessionResponse | null = null,
    pending: Promise<SessionResponse | null> | undefined,
    loaded = false,
    checkedAt = 0,
    failure: Error | null = null;
/** Switching back to the tab rechecks the session at most this often; a sign-in or sign-out elsewhere still announces itself. */
const focusRecheckMs = 30_000;
const listeners = createListeners<[SessionResponse | null]>();
export function getSession(refresh = false, {strict = false} = {}) {
    const checked = (promise: Promise<SessionResponse | null>) =>
        strict
            ? promise.then(value => {
                  if (failure) throw failure;
                  return value;
              })
            : promise;
    if (pending) return checked(pending);
    if (loaded && !refresh) return checked(Promise.resolve(current));
    failure = null;
    checkedAt = Date.now();
    pending = requestJson(endpoints.session, undefined, sessionResponseSchema.parse)
        .then(value => {
            current = value;
            loaded = true;
            listeners.emit(current);
            return current;
        })
        .catch(error => {
            failure = error;
            return current;
        })
        .finally(() => {
            pending = undefined;
        });
    return checked(pending);
}
export function onSessionChange(listener: (value: SessionResponse | null) => void) {
    const off = listeners.subscribe(listener);
    getSession().then(() => {
        if (loaded && !failure) listener(current);
    });
    return off;
}
export async function signOut() {
    const session = await getSession();
    const response = await fetch(endpoints.logout, {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: {'X-CSRF-Token': session?.csrf || ''}
    });
    if (!response.ok && response.status !== 401) throw await responseError(response);
    if (pending) await pending;
    current = null;
    loaded = true;
    failure = null;
    listeners.emit(null);
    window.dispatchEvent(new Event('forge-session-changed'));
}
if (typeof window !== 'undefined') {
    // In the local map workshop this session is the workshop's sign-in; its settings window shows who it is.
    const host = desktopHost();
    if (host) listeners.subscribe(value => host.accountChanged(value && {id: value.user.id, name: value.user.name}));
    window.addEventListener('forge-session-changed', () => getSession(true));
    window.addEventListener('pageshow', event => {
        if (event.persisted || Date.now() - checkedAt >= focusRecheckMs) void getSession(true);
    });
    window.addEventListener('focus', () => {
        if (Date.now() - checkedAt >= focusRecheckMs) void getSession(true);
    });
}
