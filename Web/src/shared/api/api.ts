import {describeResponseError} from './response-error.ts';
import {isRecord} from '../../forge/json.ts';
export class ApiError extends Error {
    get status(): number {
        return this.response.status;
    }
    /** The technical detail beside `message` (codes, file paths); '' when there is none. */
    readonly details: string;
    constructor(
        public readonly response: Response,
        public readonly code: string,
        public readonly requestId?: string,
        error: Record<string, unknown> | null = null
    ) {
        const {text, details} = describeResponseError(
            response.status,
            response.headers.get('X-Forge-Limit') || code,
            response.headers.get('Retry-After'),
            error
        );
        super(text);
        this.details = details;
    }
}
export function requestJson(url: string, init?: RequestInit): Promise<unknown>;
export function requestJson<T>(url: string, init: RequestInit | undefined, parse: (value: unknown) => T): Promise<T>;
export async function requestJson<T>(url: string, init: RequestInit = {}, parse?: (value: unknown) => T): Promise<unknown | T> {
    try {
        return await requestOnce(url, init, parse);
    } catch (error) {
        // Staff and owner writes need a passkey verification from the last 10 minutes (S4). The one place
        // that answers it is here: ask the reader to verify, then send the same request once more.
        if (!(error instanceof ApiError) || error.code !== 'VERIFY_REQUIRED') throw error;
        const {verifyWithPasskey} = await import('./passkey-verify.ts');
        if (!(await verifyWithPasskey())) throw error;
        return requestOnce(url, init, parse);
    }
}
async function requestOnce<T>(url: string, init: RequestInit, parse?: (value: unknown) => T): Promise<unknown | T> {
    const response = await fetch(url, {credentials: 'same-origin', cache: 'no-store', ...init});
    let body: unknown;
    try {
        body = await (response.ok ? response : response.clone()).json();
    } catch {
        throw new ApiError(response, response.ok ? 'INVALID_RESPONSE' : 'REQUEST_FAILED');
    }
    if (!response.ok) {
        const error = body && typeof body === 'object' && 'error' in body ? body.error : null;
        const code = error && typeof error === 'object' && 'code' in error && typeof error.code === 'string' ? error.code : 'REQUEST_FAILED';
        const requestId = error && typeof error === 'object' && 'requestId' in error && typeof error.requestId === 'string' ? error.requestId : undefined;
        throw new ApiError(response, code, requestId, isRecord(error) ? error : null);
    }
    return parse ? parse(body) : body;
}
