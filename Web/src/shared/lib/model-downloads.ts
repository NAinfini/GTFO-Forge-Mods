import {downloadBlob} from './download-blob.ts';
import {getSession} from './session.ts';
import {t} from '../i18n/i18n.ts';
import {responseError} from '../api/response-error.ts';
import {assertForgeJson, isRecord} from '../../forge/json.ts';
async function downloadError(response: Response | null | undefined): Promise<Error> {
    if (!response) return Error(t('downloads.failed'));
    if (response.status === 401) return Error(t('downloads.signin'));
    return responseError(response);
}
export async function downloadResponse(url: string | URL | Request, body?: unknown): Promise<Response> {
    let session;
    try {
        session = await getSession(true, {strict: true});
    } catch (error) {
        throw await downloadError(isRecord(error) && error.response instanceof Response ? error.response : null);
    }
    const hasBody = body !== undefined;
    if (hasBody) assertForgeJson(body, 'download request');
    // Public community downloads also serve anonymous readers; each endpoint decides access.
    const response = await fetch(url, {
        credentials: 'same-origin',
        cache: 'no-store',
        headers: {...(session ? {'X-CSRF-Token': session.csrf} : {}), ...(hasBody ? {'Content-Type': 'application/json'} : {})},
        ...(hasBody ? {method: 'POST', body: JSON.stringify(body)} : {})
    });
    if (!response.ok) {
        if (response.status === 401) await getSession(true);
        throw await downloadError(response);
    }
    return response;
}
export async function downloadFile(url: string, name: string | undefined) {
    downloadBlob(await (await downloadResponse(url)).blob(), name ?? '');
}
