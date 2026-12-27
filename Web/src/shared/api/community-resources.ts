import {infiniteQueryOptions} from '@tanstack/react-query';
import {requestJson, ApiError} from './api.ts';
import {
    apiPath,
    receiptWarningsSchema,
    communityAnimationResourceSchema,
    communityAudioResourceSchema,
    communityImageResourceSchema,
    communityModelResourceSchema,
    communityResourceStatesSchema,
    type CommunityAnimationResource,
    type CommunityAudioResource,
    type CommunityImageResource,
    type CommunityModelResource,
    type CommunityResourceState,
    type CommunitySort
} from '../../forge/api-contract.ts';
import {isRecord} from '../../forge/json.ts';
import {hasMessage, t} from '../i18n/i18n.ts';

export interface Page<T> {
    items: T[];
    next: string | null;
}

export function readPage<T>(value: unknown, readItem: (value: unknown) => T): Page<T> {
    if (!isRecord(value) || !Array.isArray(value.items) || (value.next !== null && typeof value.next !== 'string')) throw Error('INVALID_RESPONSE');
    const next = value.next;
    return {items: value.items.map(item => readItem(item)), next};
}

/** An erased account keeps only its id; the server sends its name as an empty string and every page shows this localized text instead. */
export const accountName = (name: string) => name || t('community.erasedAccount');
export const communityParams = (values: Record<string, string>) => new URLSearchParams(Object.entries(values).filter(([, value]) => value !== ''));
export const cursorPage = <T>(key: unknown[], route: (cursor: string | null) => string, readItem: (value: unknown) => T) =>
    infiniteQueryOptions({
        queryKey: key,
        queryFn: ({pageParam, signal}): Promise<Page<T>> => requestJson(apiPath(route(pageParam)), {signal}, value => readPage(value, readItem)),
        initialPageParam: null as string | null,
        getNextPageParam: (last: Page<T>) => last.next
    });

export const communityAudioQuery = (q: string, sort: CommunitySort = 'newest') =>
    cursorPage<CommunityAudioResource>(
        ['community', 'audio', q, sort],
        cursor => 'community/audio?' + communityParams({q, sort, ...(cursor ? {before: cursor} : {})}),
        communityAudioResourceSchema.parse
    );
export const communityAnimationQuery = (q: string, sort: CommunitySort = 'newest') =>
    cursorPage<CommunityAnimationResource>(
        ['community', 'animations', q, sort],
        cursor => 'community/animations?' + communityParams({q, sort, ...(cursor ? {before: cursor} : {})}),
        communityAnimationResourceSchema.parse
    );
export const communityImageQuery = (q: string, sort: CommunitySort = 'newest') =>
    cursorPage<CommunityImageResource>(
        ['community', 'images', q, sort],
        cursor => 'community/images?' + communityParams({q, sort, ...(cursor ? {before: cursor} : {})}),
        communityImageResourceSchema.parse
    );

export const communityModelQuery = (q: string, sort: CommunitySort = 'newest') =>
    cursorPage<CommunityModelResource>(
        ['community', 'models', q, sort],
        cursor => 'community/models?' + communityParams({q, sort, ...(cursor ? {before: cursor} : {})}),
        communityModelResourceSchema.parse
    );
/** 单件资源种类的路由段。 */
export const communityResourceRoutes = {model: 'models', audio: 'audio', image: 'images', animation: 'animations'} as const;
/** 一件资源在社区里的状态：从没公开过是 null，删除或下架的墓碑是 'gone'。 */
export async function communityResourceState(kind: keyof typeof communityResourceRoutes, id: string, signal?: AbortSignal): Promise<'public' | 'gone' | null> {
    try {
        return await requestJson(apiPath('community/' + communityResourceRoutes[kind] + '/' + encodeURIComponent(id)), {signal}, value =>
            isRecord(value) && value.status === 'published' ? ('public' as const) : ('gone' as const)
        );
    } catch (error) {
        if (error instanceof ApiError && error.status === 404) return null;
        throw error;
    }
}

const resourceReaders = {
    audio: communityAudioResourceSchema.parse,
    image: communityImageResourceSchema.parse,
    animation: communityAnimationResourceSchema.parse,
    model: communityModelResourceSchema.parse
};
type CommunityResourceOf<K extends keyof typeof resourceReaders> = ReturnType<(typeof resourceReaders)[K]>;
/** 公开一件单件资源（合同 §3.2「公开到社区」）：音频、图片、动作发记录（带权利声明），模型发上传包。同一作者同样的内容回已有的那一件。 */
export function publishCommunityResource<K extends keyof typeof resourceReaders>(
    kind: K,
    body: Record<string, unknown> | Uint8Array<ArrayBuffer>,
    csrf: string,
    signal?: AbortSignal
): Promise<{existing: boolean; resource: CommunityResourceOf<K>; warnings: string[]}> {
    const zip = body instanceof Uint8Array;
    return requestJson(
        apiPath('community/' + communityResourceRoutes[kind]),
        {
            method: 'POST',
            signal,
            headers: {'Content-Type': zip ? 'application/zip' : 'application/json', 'X-CSRF-Token': csrf},
            body: zip ? body : JSON.stringify({...body, agreeRedistribution: true})
        },
        value => {
            if (!isRecord(value) || typeof value.existing !== 'boolean') throw Error('INVALID_RESPONSE');
            return {
                existing: value.existing,
                resource: resourceReaders[kind](value.resource) as CommunityResourceOf<K>,
                warnings: receiptWarningsSchema.parse(value)
            };
        }
    );
}
/** 批量问资源还在不在（一次最多 512 个，匿名可调）；没有这行的 ID 回 deleted。 */
export const resourceStatuses = (ids: readonly string[], signal?: AbortSignal): Promise<CommunityResourceState[]> =>
    requestJson(
        apiPath('community/resources/status'),
        {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({ids}), signal},
        communityResourceStatesSchema.parse
    );

/** 同一轮里问到的 ID 合成一次批量请求，短时间内不重复问；离线或失败不算错，答案是 null。 */
const statusLifetimeMs = 30_000,
    statusBatch = 512;
const statusCache = new Map<string, {at: number; state: Promise<CommunityResourceState | null>}>();
let statusWaiting: Map<string, (state: CommunityResourceState | null) => void> | null = null;
function flushStatuses() {
    const waiting = statusWaiting!,
        ids = [...waiting.keys()];
    statusWaiting = null;
    for (let at = 0; at < ids.length; at += statusBatch) {
        const slice = ids.slice(at, at + statusBatch);
        void resourceStatuses(slice).then(
            rows => {
                const byId = new Map(rows.map(row => [row.id, row]));
                for (const id of slice) waiting.get(id)!(byId.get(id) ?? null);
            },
            () => {
                for (const id of slice) {
                    statusCache.delete(id);
                    waiting.get(id)!(null);
                }
            }
        );
    }
}
export function resourceState(id: string): Promise<CommunityResourceState | null> {
    const known = statusCache.get(id);
    if (known && Date.now() - known.at < statusLifetimeMs) return known.state;
    const state = new Promise<CommunityResourceState | null>(resolve => {
        if (!statusWaiting) {
            statusWaiting = new Map();
            setTimeout(flushStatuses);
        }
        statusWaiting.set(id, resolve);
    });
    statusCache.set(id, {at: Date.now(), state});
    return state;
}
/** 已被作者删除或审核下架。没有这一行的 ID 也算：它在社区里不存在，这台电脑上又没有字节。 */
export const isRemovedResource = (state: CommunityResourceState | null) => state?.status === 'deleted' || state?.status === 'removed';

/** The community's message for an API error code, otherwise the request's message. */
export function failureText(error: unknown) {
    // A failed package check carries the refused documents and their fixes in the message; the plain community line would drop them.
    if (error instanceof ApiError && error.code === 'PACKAGE_ADMISSION_REFUSED') return error.message;
    if (error instanceof ApiError && hasMessage('community.' + error.code)) return t('community.' + error.code);
    if (error instanceof Error && /^[A-Z_]+$/.test(error.message))
        return hasMessage('community.' + error.message) ? t('community.' + error.message) : t('community.error');
    return error instanceof Error && error.message ? error.message : t('community.error');
}
