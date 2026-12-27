import {requestJson} from '../../shared/api/api.ts';
import {getSession, onSessionChange} from '../../shared/lib/session.ts';
import {readGuestLook} from './appearance.ts';
import {loungeApi} from './lounge-api.ts';
import {LoungePresenceClient, type PresenceDeps} from './presence.ts';

const browserDeps: PresenceDeps = {
    openStream: url => new EventSource(url, {withCredentials: true}),
    async post(url, body, {keepalive, guest}) {
        const headers: Record<string, string> = {'Content-Type': 'application/json'};
        if (!guest) {
            const session = await getSession();
            if (!session) throw Object.assign(Error('SIGN_IN_REQUIRED'), {code: 'SIGN_IN_REQUIRED'});
            headers['X-CSRF-Token'] = session.csrf;
        }
        return requestJson(url, {method: 'POST', keepalive, headers, body: JSON.stringify(body)});
    },
    get: url => requestJson(url),
    account: async () => (await getSession())?.user.id ?? null,
    optedIn: async () => (await loungeApi.profile()).presenceVisible,
    guestLook: readGuestLook,
    visible: () => document.visibilityState === 'visible',
    now: () => Date.now(),
    setTimer: (callback, ms) => window.setTimeout(callback, ms),
    clearTimer: handle => window.clearTimeout(handle as number)
};

let client: LoungePresenceClient | null = null;
/** The tab's one presence connection (created on first use, browser only). */
export function loungePresence() {
    if (client) return client;
    const created = new LoungePresenceClient(browserDeps);
    client = created;
    document.addEventListener('visibilitychange', () => {
        void created.visibilityChanged();
    });
    window.addEventListener('pagehide', () => {
        void created.pageHidden();
    });
    window.addEventListener('pageshow', () => {
        void created.visibilityChanged();
    });
    let account: string | null | undefined;
    onSessionChange(session => {
        const next = session?.user.id ?? null;
        if (account !== undefined && next !== account) void created.resetIdentity();
        account = next;
    });
    return created;
}
