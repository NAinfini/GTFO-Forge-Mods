import {infiniteQueryOptions, queryOptions} from '@tanstack/react-query';
import {requestJson} from '../../shared/api/api.ts';
import {
    apiPath,
    communityContentPackageRecordSchema,
    type CommunityContentPackageRecord,
    communityResourceCountsSchema,
    type CommunityResourceCounts,
    type CommunitySort,
    communityAudioResourceSchema,
    communityImageResourceSchema,
    communityModelResourceSchema,
    type CommunityModelResource,
    communityAnimationResourceSchema,
    type CommunityAnimationResource,
    removedResourcesSchema,
    communityReportSchema,
    communityMemberSchema,
    communityRolesSchema,
    auditEventSchema,
    type AuditEvent,
    type CommunityAudioResource,
    type CommunityImageResource,
    type CommunityMember,
    type CommunityReport,
    type RemovedResource,
    problemReportRowSchema,
    problemReportDetailSchema,
    type ProblemReportRow
} from '../../forge/api-contract.ts';
import {communityParams as params, cursorPage, readPage, type Page} from '../../shared/api/community-resources.ts';
import {readShare, type Share} from '../../shared/api/published-projects.ts';
import {dependencyNamePattern} from '../../forge/content-identity.ts';
import {assertForgeJson, isRecord, isFiniteNumber} from '../../forge/json.ts';
import type {PublicationAccountStorage, PublicationNotification, PublicationStorageOverview, PublicationStoragePolicyUpdate} from '../../forge/api-contract.ts';

/** 左栏分类树的数量：每种作品的总数和各二级分类的数，外加社区音频、图片、模型与动作数；都按当前搜索词统计。 */
export interface ShareCounts {
    kinds: Record<string, {total: number; groups: Record<string, number>}>;
    audio: number;
    images: number;
    models: number;
    animations: number;
}
export interface OwnShares {
    shares: Share[];
    audio: CommunityAudioResource[];
    images: CommunityImageResource[];
    models: CommunityModelResource[];
    animations: CommunityAnimationResource[];
}
/** 一份作品的详情里本页用到的部分：状态与缺了哪些单件资源。 */
interface ShareDetails extends CommunityResourceCounts {
    id: string;
    kind: string;
    title: string;
    author: string;
    status: string;
    removedResources: RemovedResource[];
    /** 发布时一起保存的导出包与它清单里的依赖（名字与精确版本）；只发工程的作品、用到的资源被删的作品都没有。 */
    package?: {record: CommunityContentPackageRecord; dependencies: string[]};
}
export interface DownloadCount {
    user_id: string;
    name: string;
    community_downloads: number;
    requested: number;
    served: number;
    failed: number;
    exported: number;
    bytes: number;
}
export interface AuditFilters {
    q: string;
    action: string;
    actor: string;
    target: string;
    from: string;
    to: string;
    outcome: string;
}

function readDownloadCount(value: unknown): DownloadCount {
    assertForgeJson(value, 'download count');
    if (
        !isRecord(value) ||
        typeof value.user_id !== 'string' ||
        typeof value.name !== 'string' ||
        !isFiniteNumber(value.community_downloads) ||
        !isFiniteNumber(value.requested) ||
        !isFiniteNumber(value.served) ||
        !isFiniteNumber(value.failed) ||
        !isFiniteNumber(value.exported) ||
        !isFiniteNumber(value.bytes)
    )
        throw Error('INVALID_RESPONSE');
    return {
        user_id: value.user_id,
        name: value.name,
        community_downloads: value.community_downloads,
        requested: value.requested,
        served: value.served,
        failed: value.failed,
        exported: value.exported,
        bytes: value.bytes
    };
}
const read = <T>(route: string, parse: (value: unknown) => T, signal?: AbortSignal) => requestJson(apiPath(route), {signal}, parse);
/** A write: every community mutation carries the session's CSRF token. */
export function post(route: string, body: unknown, csrf: string) {
    return requestJson(apiPath(route), {method: 'POST', headers: {'Content-Type': 'application/json', 'X-CSRF-Token': csrf}, body: JSON.stringify(body)});
}
export function remove(route: string, csrf: string) {
    return requestJson(apiPath(route), {method: 'DELETE', headers: {'X-CSRF-Token': csrf}});
}
export function readAuditExport(value: unknown): Page<unknown> {
    assertForgeJson(value, 'audit export');
    return readPage(value, item => structuredClone(item));
}

export const communityKeys = {all: ['community'] as const};
export const sharesQuery = (kind: string, q: string, group = '', sort: CommunitySort = 'newest') =>
    cursorPage<Share>(
        ['community', 'shares', kind, group, q, sort],
        cursor => 'community/shares?' + params({kind, group, q, sort, ...(cursor ? {before: cursor} : {})}),
        readShare
    );
const count = (value: unknown) => {
    if (!Number.isSafeInteger(value) || (value as number) < 0) throw Error('INVALID_RESPONSE');
    return value as number;
};
function readShareCounts(value: unknown): ShareCounts {
    assertForgeJson(value, 'community counts');
    if (!isRecord(value) || !isRecord(value.kinds)) throw Error('INVALID_RESPONSE');
    const kinds: ShareCounts['kinds'] = {};
    for (const [kind, entry] of Object.entries(value.kinds)) {
        if (!isRecord(entry) || !isRecord(entry.groups)) throw Error('INVALID_RESPONSE');
        kinds[kind] = {total: count(entry.total), groups: Object.fromEntries(Object.entries(entry.groups).map(([group, n]) => [group, count(n)]))};
    }
    return {kinds, audio: count(value.audio), images: count(value.images), models: count(value.models), animations: count(value.animations)};
}
export const shareCountsQuery = (q: string) =>
    queryOptions({queryKey: ['community', 'counts', q], queryFn: ({signal}) => read('community/shares/counts?' + params({q}), readShareCounts, signal)});
export const ownSharesQuery = queryOptions({
    queryKey: ['community', 'me'],
    queryFn: ({signal}) =>
        read(
            'community/me',
            (value): OwnShares => {
                if (
                    !isRecord(value) ||
                    !Array.isArray(value.shares) ||
                    !Array.isArray(value.audio) ||
                    !Array.isArray(value.images) ||
                    !Array.isArray(value.models) ||
                    !Array.isArray(value.animations)
                )
                    throw Error('INVALID_RESPONSE');
                return {
                    shares: value.shares.map(readShare),
                    audio: value.audio.map(item => communityAudioResourceSchema.parse(item)),
                    images: value.images.map(item => communityImageResourceSchema.parse(item)),
                    models: value.models.map(item => communityModelResourceSchema.parse(item)),
                    animations: value.animations.map(item => communityAnimationResourceSchema.parse(item))
                };
            },
            signal
        )
});
export const shareDetailsQuery = (id: string) =>
    queryOptions({
        queryKey: ['community', 'share', id],
        queryFn: ({signal}) =>
            read(
                'community/shares/' + id + '/metadata',
                (value): ShareDetails => {
                    if (
                        !isRecord(value) ||
                        typeof value.id !== 'string' ||
                        typeof value.kind !== 'string' ||
                        typeof value.title !== 'string' ||
                        typeof value.author !== 'string' ||
                        typeof value.status !== 'string'
                    )
                        throw Error('INVALID_RESPONSE');
                    const dependencies = value.packageDependencies;
                    if (
                        dependencies !== undefined &&
                        (value.contentPackage === undefined ||
                            !Array.isArray(dependencies) ||
                            dependencies.some(pin => typeof pin !== 'string' || dependencyNamePattern.exec(pin)?.[0] !== pin))
                    )
                        throw Error('INVALID_RESPONSE');
                    return {
                        ...communityResourceCountsSchema.parse(value),
                        id: value.id,
                        kind: value.kind,
                        title: value.title,
                        author: value.author,
                        status: value.status,
                        removedResources: removedResourcesSchema.parse(value.removedResources),
                        ...(dependencies === undefined
                            ? {}
                            : {
                                  package: {
                                      record: communityContentPackageRecordSchema.parse(value.contentPackage),
                                      dependencies: [...(dependencies as string[])]
                                  }
                              })
                    };
                },
                signal
            )
    });
/** The open reports, 100 per page; `next` is the cursor of the following page (Server/publication/publication-reports.cts). */
export const reportsQuery = cursorPage<CommunityReport>(
    ['community', 'reports'],
    cursor => 'community/reports?' + params(cursor ? {after: cursor} : {}),
    communityReportSchema.parse
);
/** Problem reports authors sent (site_report), newest first, 50 per page (Server/publication/problem-reports.cts). */
export const problemReportsQuery = cursorPage<ProblemReportRow>(
    ['community', 'problem-reports'],
    cursor => 'community/problem-reports?' + params(cursor ? {after: cursor} : {}),
    problemReportRowSchema.parse
);
export const problemReportQuery = (id: string) =>
    queryOptions({
        queryKey: ['community', 'problem-report', id],
        queryFn: ({signal}) => read('community/problem-reports/' + id, problemReportDetailSchema.parse, signal)
    });
export const membersQuery = (q: string) =>
    cursorPage<CommunityMember>(
        ['community', 'members', q],
        cursor => 'community/members?' + params({q, ...(cursor ? {after: cursor} : {})}),
        communityMemberSchema.parse
    );
export const rolesQuery = queryOptions({
    queryKey: ['community', 'roles'],
    queryFn: ({signal}) => read('community/roles', communityRolesSchema.parse, signal)
});
export const auditParams = (filters: AuditFilters) => ({
    ...filters,
    from: filters.from ? new Date(filters.from).toISOString() : '',
    to: filters.to ? new Date(filters.to).toISOString() : ''
});
export const auditQuery = (filters: AuditFilters) =>
    cursorPage<AuditEvent>(
        ['community', 'audit', filters],
        cursor => 'community/audit?' + new URLSearchParams({...auditParams(filters), ...(cursor ? {before: cursor} : {})}),
        auditEventSchema.parse
    );
export const downloadCountsQuery = (q: string) =>
    cursorPage<DownloadCount>(
        ['community', 'downloads', q],
        cursor => 'community/downloads?' + params({q, ...(cursor ? {after: cursor} : {})}),
        readDownloadCount
    );

interface UsingWork {
    id: string;
    kind: string;
    title: string;
    author: string;
    created: number;
}
function readUsingWork(value: unknown): UsingWork {
    if (
        !isRecord(value) ||
        typeof value.id !== 'string' ||
        typeof value.kind !== 'string' ||
        typeof value.title !== 'string' ||
        typeof value.author !== 'string' ||
        !isFiniteNumber(value.created)
    )
        throw Error('INVALID_RESPONSE');
    return {id: value.id, kind: value.kind, title: value.title, author: value.author, created: value.created};
}
export const resourceUsageQuery = (kind: 'project' | 'audio' | 'image', id: string) =>
    infiniteQueryOptions({
        queryKey: ['community', 'usage', kind, id],
        initialPageParam: null as string | null,
        queryFn: ({pageParam, signal}) =>
            read(
                'community/usage?' + params({kind, id, ...(pageParam ? {before: pageParam} : {})}),
                value => ({...readPage(value, readUsingWork), ...communityResourceCountsSchema.parse(value)}),
                signal
            ),
        getNextPageParam: (last: Page<UsingWork> & CommunityResourceCounts) => last.next
    });

// These projections consume the existing publication contract. Eligibility, usage and policy
// decisions always come from the server, including when a previously loaded row has changed.
function fields(value: unknown, keys: readonly string[]): asserts value is Record<string, unknown> {
    try {
        assertForgeJson(value, 'publication governance');
    } catch {
        throw Error('INVALID_RESPONSE');
    }
    if (!isRecord(value) || Object.keys(value).some(key => !keys.includes(key))) throw Error('INVALID_RESPONSE');
}
const natural = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;
const publicationId = (value: unknown): value is string =>
    typeof value === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);
function readNotification(value: unknown): PublicationNotification {
    if (isRecord(value) && value.type === 'reexport') {
        fields(value, ['type', 'projectId', 'title']);
        if (!publicationId(value.projectId) || typeof value.title !== 'string') throw Error('INVALID_RESPONSE');
        return value as unknown as PublicationNotification;
    }
    fields(value, ['type', 'projectId', 'title', 'resourceKind', 'resourceId', 'name']);
    if (
        value.type !== 'resource-removed' ||
        !publicationId(value.projectId) ||
        typeof value.title !== 'string' ||
        typeof value.resourceKind !== 'string' ||
        typeof value.resourceId !== 'string' ||
        typeof value.name !== 'string'
    )
        throw Error('INVALID_RESPONSE');
    return value as unknown as PublicationNotification;
}
export const publicationNotificationsQuery = queryOptions({
    queryKey: ['community', 'notifications'],
    queryFn: ({signal}) =>
        read(
            'community/notifications',
            value => {
                fields(value, ['items']);
                if (!Array.isArray(value.items)) throw Error('INVALID_RESPONSE');
                return {items: value.items.map(readNotification)};
            },
            signal
        )
});
function readAccountStorage(value: unknown): PublicationAccountStorage {
    fields(value, ['id', 'name', 'usedBytes', 'limitBytes', 'overLimit', 'suspected', 'signals', 'dailyUploads', 'policy', 'effective']);
    fields(value.policy, ['version', 'storageBytes', 'publicationsPerWork', 'paused']);
    fields(value.effective, ['storageBytes', 'publicationsPerWork', 'publicationWindowMs']);
    const policy = value.policy,
        effective = value.effective;
    if (
        typeof value.id !== 'string' ||
        typeof value.name !== 'string' ||
        !natural(value.usedBytes) ||
        !natural(value.limitBytes) ||
        typeof value.overLimit !== 'boolean' ||
        typeof value.suspected !== 'boolean' ||
        !Array.isArray(value.signals) ||
        !value.signals.every(signal => ['UPLOAD_VOLUME', 'UPLOAD_LIMIT', 'PUBLICATION_RATE_LIMIT'].includes(String(signal))) ||
        !natural(value.dailyUploads) ||
        !natural(policy.version) ||
        (policy.storageBytes !== null && !natural(policy.storageBytes)) ||
        (policy.publicationsPerWork !== null && !natural(policy.publicationsPerWork)) ||
        typeof policy.paused !== 'boolean' ||
        !natural(effective.storageBytes) ||
        !natural(effective.publicationsPerWork) ||
        !natural(effective.publicationWindowMs) ||
        effective.publicationWindowMs === 0
    )
        throw Error('INVALID_RESPONSE');
    return value as unknown as PublicationAccountStorage;
}
export type StorageFilter = 'all' | 'over-limit' | 'suspected' | 'restricted' | 'usage';
export const publicationStorageQuery = (filter: StorageFilter) =>
    infiniteQueryOptions({
        queryKey: ['community', 'storage', filter],
        initialPageParam: null as string | null,
        queryFn: ({pageParam, signal}): Promise<PublicationStorageOverview> =>
            read(
                'community/storage?' + params({filter, ...(pageParam ? {after: pageParam} : {})}),
                value => {
                    fields(value, ['site', 'items', 'next']);
                    fields(value.site, ['usedBytes', 'limitBytes', 'warning', 'full', 'byKind']);
                    const site = value.site;
                    fields(site.byKind, ['project', 'audio', 'image', 'model']);
                    const byKind = site.byKind;
                    if (
                        !natural(site.usedBytes) ||
                        !natural(site.limitBytes) ||
                        typeof site.warning !== 'boolean' ||
                        typeof site.full !== 'boolean' ||
                        !natural(byKind.project) ||
                        !natural(byKind.audio) ||
                        !natural(byKind.image) ||
                        !natural(byKind.model)
                    )
                        throw Error('INVALID_RESPONSE');
                    return {
                        site: {
                            usedBytes: site.usedBytes,
                            limitBytes: site.limitBytes,
                            warning: site.warning,
                            full: site.full,
                            byKind: {project: byKind.project, audio: byKind.audio, image: byKind.image, model: byKind.model}
                        },
                        ...readPage(value, readAccountStorage)
                    };
                },
                signal
            ),
        getNextPageParam: (last: PublicationStorageOverview) => last.next
    });
export const accountStorageQuery = (id: string) =>
    queryOptions({
        queryKey: ['community', 'storage-account', id],
        queryFn: ({signal}) =>
            read(
                'community/members/' + encodeURIComponent(id) + '/storage',
                value => {
                    const account = readAccountStorage(value);
                    if (account.id !== id) throw Error('INVALID_RESPONSE');
                    return account;
                },
                signal
            )
    });
export async function updatePublicationStorage(id: string, body: PublicationStoragePolicyUpdate, csrf: string) {
    const account = readAccountStorage(await post('community/members/' + encodeURIComponent(id) + '/storage', body, csrf));
    if (account.id !== id) throw Error('INVALID_RESPONSE');
    return account;
}
