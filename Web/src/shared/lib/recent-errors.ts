// The page's most recent errors, kept in this page's memory only, for a problem report (site_report): every error and warning toast
// (`notify`, the site's one way to post one) and every uncaught error and rejected promise. Nothing here is sent anywhere by itself.

export interface RecentError {
    at: string;
    kind: 'toast-error' | 'toast-warning' | 'uncaught' | 'rejection';
    message: string;
    detail?: string;
}

/** How many entries the record holds: its capacity, not a limit on anything the page does. The oldest leaves when a new one comes. */
const capacity = 50;
const recent: RecentError[] = [];

export function recordError(kind: RecentError['kind'], message: string, detail?: string): void {
    recent.push({at: new Date().toISOString(), kind, message, ...(detail ? {detail} : {})});
    if (recent.length > capacity) recent.splice(0, recent.length - capacity);
}

/** The record, oldest first. */
export const recentErrors = (): readonly RecentError[] => [...recent];

const describe = (value: unknown): [string, string | undefined] =>
    value instanceof Error ? [value.message, value.stack] : [typeof value === 'string' ? value : (JSON.stringify(value) ?? String(value)), undefined];

/** Records the page's uncaught errors and rejected promises; once per page. */
export function recordUncaught(): void {
    window.addEventListener('error', event => recordError('uncaught', ...describe(event.error ?? event.message)));
    window.addEventListener('unhandledrejection', event => recordError('rejection', ...describe(event.reason)));
}
