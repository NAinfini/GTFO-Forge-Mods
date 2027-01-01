import {sha256Bytes} from '../../forge/lib/hash.ts';
import {requestJson, ApiError} from './api.ts';
import {
    endpoints,
    communityResourceCountsSchema,
    removedResourcesSchema,
    type CommunityResourceCounts,
    type ProjectKind,
    type ProjectPublicationVersion,
    type RemovedResource
} from '../../forge/api-contract.ts';
import {isProjectKind} from '../storage/project-kinds.ts';
import type {LibraryProject} from '../storage/project-library.ts';
import type {PublishedProjectSource} from '../../forge/published-project-identity.ts';
import {isPublishedProjectId} from '../../forge/published-project-id.ts';
import type {PublishedProjectKind} from '../../forge/published-project-source.ts';
import type {ResourceReference} from '../../forge/resource-contracts.ts';
import {readPage, type Page} from './community-resources.ts';
import {t} from '../i18n/i18n.ts';
import {assertForgeJson, isRecord} from '../../forge/json.ts';
import {readPublicationMetadata, type PublishedProjectMetadata} from '../../forge/publication-metadata.ts';
export type {PublishedProjectVersion, PublishedProjectMetadata} from '../../forge/publication-metadata.ts';

/** Equipment is selectable in the same browser; its identity is publication bytes, not an authored resource. */
export type PublishedProjectPickerKind = PublishedProjectKind | 'weapon';
export interface PublishedProjectSummary {
    id: string;
    kind: PublishedProjectPickerKind;
    title: string;
    description: string;
    author: string;
    created: number;
}
export interface PublishedProjectSelection {
    item: LibraryProject;
    metadata: PublishedProjectMetadata & {reference: ResourceReference};
    source: PublishedProjectSource;
}
/** One published project as the community lists it (GET community/shares and community/me; Server/publication/community.cts). */
export interface Share extends CommunityResourceCounts {
    id: string;
    kind: string;
    title: string;
    description?: string;
    created: number;
    author?: string;
    checks?: unknown;
    source_document_id?: string | null;
    /** 作者自己的作品才带：用到、但已经被删除的单件资源。 */
    removedResources?: RemovedResource[];
    /** 社区列表给的二级分类（Web/src/forge/community-groups.ts）；作品里读不出可靠字段时没有。 */
    group?: string;
}
const optionalString = (value: unknown) => value === undefined || typeof value === 'string';
export function readShare(value: unknown): Share {
    assertForgeJson(value, 'community share');
    if (
        !isRecord(value) ||
        typeof value.id !== 'string' ||
        typeof value.kind !== 'string' ||
        typeof value.title !== 'string' ||
        typeof value.created !== 'number' ||
        !Number.isFinite(value.created) ||
        !optionalString(value.description) ||
        !optionalString(value.group) ||
        !optionalString(value.author) ||
        (value.source_document_id !== undefined && value.source_document_id !== null && typeof value.source_document_id !== 'string')
    )
        throw Error('INVALID_RESPONSE');
    return {
        ...communityResourceCountsSchema.parse(value),
        id: value.id,
        kind: value.kind,
        title: value.title,
        created: value.created,
        ...(value.description === undefined ? {} : {description: value.description}),
        ...(value.group === undefined ? {} : {group: value.group}),
        ...(value.author === undefined ? {} : {author: value.author}),
        ...(value.checks === undefined ? {} : {checks: structuredClone(value.checks)}),
        ...(value.source_document_id === undefined ? {} : {source_document_id: value.source_document_id}),
        ...(value.removedResources === undefined ? {} : {removedResources: removedResourcesSchema.parse(value.removedResources)})
    };
}
const publishedKinds: readonly PublishedProjectPickerKind[] = ['behavior', 'behavior-module', 'enemy', 'room', 'weapon', 'model'];
const isPublishedKind = (value: unknown): value is PublishedProjectPickerKind => typeof value === 'string' && publishedKinds.some(kind => kind === value);
/** The picker reads the same listing, and needs a selectable kind, a publication id, a description and an author on every row. */
function readPublishedPage(value: unknown): Page<PublishedProjectSummary> {
    let page: Page<Share>;
    try {
        page = readPage(value, readShare);
    } catch {
        throw Error(t('publishedProjects.unavailable'));
    }
    return {
        items: page.items.map(({id, kind, title, description, author, created}) => {
            if (!isPublishedProjectId(id) || !isPublishedKind(kind) || description === undefined || author === undefined)
                throw Error(t('publishedProjects.unavailable'));
            return {id, kind, title, description, author, created};
        }),
        next: page.next
    };
}
function readPublishedMetadata(value: unknown): PublishedProjectMetadata {
    try {
        return readPublicationMetadata(value);
    } catch (error) {
        throw Error(t(isRecord(error) && error.code === 'publication-metadata-mismatch' ? 'publishedProjects.mismatch' : 'publishedProjects.unavailable'));
    }
}
/** `GET community/me` as publishing reads it: the account's JSON size limit and its own publications. */
export interface CommunityAccount {
    limits: {jsonBytes: number};
    shares: ProjectPublicationVersion[];
}
function readCommunityAccount(value: unknown): CommunityAccount {
    assertForgeJson(value, 'community account');
    const fail = () => Error(t('publishedProjects.accountUnavailable'));
    if (!isRecord(value) || !isRecord(value.limits) || !Number.isFinite(value.limits.jsonBytes) || !Array.isArray(value.shares)) throw fail();
    const shares = value.shares.map(row => {
        if (
            !isRecord(row) ||
            typeof row.id !== 'string' ||
            typeof row.kind !== 'string' ||
            !isProjectKind(row.kind) ||
            typeof row.title !== 'string' ||
            (row.source_document_id !== null && typeof row.source_document_id !== 'string') ||
            (row.document_id !== null && typeof row.document_id !== 'string')
        )
            throw fail();
        return {id: row.id, kind: row.kind, title: row.title, source_document_id: row.source_document_id, document_id: row.document_id};
    });
    return {limits: {jsonBytes: value.limits.jsonBytes as number}, shares};
}
/** The signed-in account's publishing view; every publish flow reads it here. */
export const fetchCommunityAccount = (signal?: AbortSignal) => requestJson(endpoints.community + '/me', {signal}, readCommunityAccount);
export const publicationUrl = (id: string) => endpoints.community + '/shares/' + encodeURIComponent(id);
export async function listPublishedProjects(kind: PublishedProjectPickerKind, query = '', before?: string, signal?: AbortSignal) {
    const params = new URLSearchParams({kind, q: query.trim()});
    if (before) params.set('before', before);
    return requestJson(endpoints.community + '/shares?' + params, {signal}, readPublishedPage);
}
/** Published works of several kinds, newest first, as the community page lists a category (the server takes the kinds comma separated). */
export async function listCommunityWorks(kinds: readonly ProjectKind[], query = '', signal?: AbortSignal, cursor = ''): Promise<Page<Share>> {
    const params = new URLSearchParams({kind: kinds.join(','), q: query.trim(), ...(cursor ? {before: cursor} : {})});
    return requestJson(endpoints.community + '/shares?' + params, {signal}, value => readPage(value, readShare));
}
async function publicationMetadata(id: string, signal?: AbortSignal) {
    if (!isPublishedProjectId(id)) throw Error(t('publishedProjects.unavailable'));
    const value = await requestJson(publicationUrl(id) + '/metadata', {signal}, readPublishedMetadata).catch(error => {
        if (error instanceof ApiError && error.status === 404) throw Error(t('publishedProjects.unavailable'));
        throw error;
    });
    if (value.id !== id) throw Error(t('publishedProjects.mismatch'));
    return value;
}
export async function publishedProjectMetadata(id: string, signal?: AbortSignal) {
    const value = await publicationMetadata(id, signal);
    if (value.status !== 'published') throw Error(t('publishedProjects.unavailable'));
    return value;
}
async function verifiedPublication(id: string, kind: ProjectKind, signal?: AbortSignal) {
    const metadata = await publishedProjectMetadata(id, signal);
    if (metadata.kind !== kind) throw Error(t('publishedProjects.mismatch'));
    const {communityPublication} = await import('../storage/project-library.ts');
    const {item, payload} = await communityPublication(id, kind, signal);
    const bytes = new TextEncoder().encode(payload),
        digest = await sha256Bytes(bytes),
        sha256 = digest;
    const source: PublishedProjectSource = {id, sha256};
    if (bytes.byteLength !== metadata.checks.bytes || sha256 !== metadata.checks.sha256) throw Error(t('publishedProjects.mismatch'));
    return {item, metadata, source};
}
export async function loadPublishedWeapon(id: string, signal?: AbortSignal): Promise<PublishedProjectSelection> {
    const selected = await verifiedPublication(id, 'weapon', signal);
    const reference = {id: selected.source.id, revision: selected.source.sha256};
    return {...selected, metadata: {...selected.metadata, reference}};
}
/** 选中的作品保存前再确认一次它还在、类型没变。 */
export async function assertPublishedSelection(kind: PublishedProjectPickerKind, selected: PublishedProjectSelection, signal?: AbortSignal) {
    const metadata = await publishedProjectMetadata(selected.source.id, signal);
    if (metadata.kind !== kind) throw Error(t('publishedProjects.mismatch'));
    signal?.throwIfAborted();
}
export async function loadPublishedProject(id: string, kind: PublishedProjectKind, signal?: AbortSignal): Promise<PublishedProjectSelection> {
    const {item, metadata, source} = await verifiedPublication(id, kind, signal);
    const reference =
        kind === 'model'
            ? (await import('../../forge/composed-model.ts')).readComposedModel(item.project).reference
            : await (await import('../../forge/authoring-projects.ts')).authoringProjectReference(kind, item.project);
    if (!reference || !metadata.reference) throw Error(t('publishedProjects.mismatch'));
    return {item, metadata: {...metadata, reference: metadata.reference}, source};
}
