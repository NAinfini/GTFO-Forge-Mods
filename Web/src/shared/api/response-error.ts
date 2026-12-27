import {isRecord} from '../../forge/json.ts';
import {t} from '../i18n/i18n.ts';
import {diagnosticResponseCopy} from '../../forge/diagnostic-codes.data.ts';

const text = (value: unknown) => (typeof value === 'string' ? value : '');

/** What an error response says: the player's `text`, and the technical `details` ('' when there are none). */
export interface ResponseErrorParts {
    text: string;
    details: string;
}

/** What one refused document means for the player, and what to do about it. Codes without their own words fall back to the layer's advice. */
function refusalReason(layer: string, code: string, file: string, detail: string): {reason: string; standalone: boolean} {
    // The content check appends the other entry it names to the detail as " other=<id>".
    const other = /\bother=(\S+)$/.exec(detail)?.[1] ?? '',
        params = {entry: file, other, detail};
    switch (code) {
        case 'package-needs-base-update':
            return {reason: t('community.admissionBaseUpdate'), standalone: false};
        case 'package-unreadable':
            return {reason: t('community.admissionUnreadable'), standalone: false};
        case 'invalid-json':
            return {reason: t('community.admissionBadFile'), standalone: false};
        case 'content-dependency-missing':
            return {reason: t('contentPack.error.rejected.content-dependency-missing', params), standalone: true};
        case 'content-entry-missing':
            return {reason: t('contentPack.error.rejected.content-entry-missing', params), standalone: true};
        case 'content-id-collision':
            return {reason: t('contentPack.error.rejected.content-id-collision', params), standalone: true};
        case 'content-reference-cycle':
            return {reason: t('contentPack.error.rejected.content-reference-cycle', params), standalone: true};
    }
    return {
        reason:
            layer === 'map'
                ? t('community.admissionFixMap')
                : layer === 'content'
                  ? t('community.admissionFixContent')
                  : layer === 'plan'
                    ? t('community.admissionFixPlan')
                    : t('community.admissionFixPackage'),
        standalone: false
    };
}

/** A failed package check: which part failed and how to fix it for the player, and the raw layer, code and detail as details. */
function admissionRefusedText(error: Record<string, unknown> | null): ResponseErrorParts {
    const rows = (error && Array.isArray(error.refusals) ? error.refusals : []).filter(isRecord);
    const total = typeof error?.total === 'number' ? error.total : rows.length;
    const layers: Record<string, string> = {
        map: t('community.admissionLayerMap'),
        content: t('community.admissionLayerContent'),
        plan: t('community.admissionLayerPlan'),
        package: t('community.admissionLayerPackage')
    };
    const lines = rows.map(row => {
        const layer = text(row.layer),
            file = text(row.document).split(/[\\/]/).pop()!,
            {reason, standalone} = refusalReason(layer, text(row.code), file, text(row.detail));
        return (
            '• ' +
            (standalone
                ? reason
                : t('community.admissionRow', {layer: layers[layer] ?? layers.package, file: file || t('community.admissionWholePackage'), reason}))
        );
    });
    if (total > rows.length) lines.push(t('community.admissionMore', {count: total - rows.length}));
    const raw = rows
        .map(row => [text(row.layer), text(row.code), text(row.document)].filter(Boolean).join(' / ') + (text(row.detail) ? '\n' + text(row.detail) : ''))
        .join('\n\n');
    return {text: [t('community.PACKAGE_ADMISSION_REFUSED', {total}), ...lines].join('\n'), details: raw};
}

export function describeResponseError(
    status: number,
    code = '',
    retry: string | null = null,
    error: Record<string, unknown> | null = null
): ResponseErrorParts {
    if (code === 'PACKAGE_ADMISSION_REFUSED') return admissionRefusedText(error);
    const copy = Object.hasOwn(diagnosticResponseCopy, code) ? diagnosticResponseCopy[code] : undefined;
    const key =
        copy && (copy.status === undefined || copy.status === status)
            ? copy.key
            : 'request.' + (status === 429 ? 'limited' : status === 401 ? 'signin' : status === 403 ? 'denied' : status === 404 ? 'missing' : 'failed');
    const seconds = retry && /^\d+$/.test(retry) ? Number(retry) : Math.ceil((Date.parse(retry || '') - Date.now()) / 1000);
    return {
        text:
            t(key) +
            (status === 429 && Number.isFinite(seconds) && seconds > 0 && !key.startsWith('publishedProjects.') ? '\n' + t('request.retry', {seconds}) : ''),
        details: ''
    };
}
/** 错误响应的 JSON 体（不消耗原响应）；不是 JSON 时为 null，调用方只用状态码或原有错误信息。 */
export function errorBody(response: Response): Promise<unknown> {
    return response
        .clone()
        .json()
        .catch(() => null);
}
export async function responseError(response: Response) {
    const body = await errorBody(response);
    const error = isRecord(body) && isRecord(body.error) ? body.error : null;
    const code = response.headers.get('X-Forge-Limit') || (typeof error?.code === 'string' ? error.code : '');
    const {text, details} = describeResponseError(response.status, code, response.headers.get('Retry-After'), error);
    return Object.assign(Error(text), {status: response.status, code, response, details});
}
