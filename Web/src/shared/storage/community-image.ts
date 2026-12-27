import {requestJson, ApiError} from '../api/api.ts';
import {apiPath, communityImageResourceSchema, type CommunityImageResource} from '../../forge/api-contract.ts';
import {publishCommunityResource} from '../api/community-resources.ts';
import type {ResourceRights} from '../../forge/resource-rights.ts';
import {bytesToBase64} from '../../forge/base64.ts';
import {CustomImageError, exportCustomImagePng, imageBytesSha256, readCustomImage, type CustomImage} from '../../forge/custom-image.ts';
import {isRecord, errorMessage} from '../../forge/json.ts';
import {embeddedImageSites, embeddedImageUses, withoutImageData, withoutUnusedImages} from '../../forge/published-content.ts';
import {hasMessage, t} from '../i18n/i18n.ts';

/** 一件东西传到一半停下：写清停在哪、已经传上去哪些。 */
export const publicationStopped = (name: string, completed: readonly string[], cause: unknown) =>
    Error(
        t('mapPublication.stopped', {
            name,
            completed: completed.length ? completed.join('、') : t('mapPublication.nonePublished'),
            detail: errorMessage(cause)
        }),
        {cause}
    );

export interface WorkImage {
    image: CustomImage;
    locations: string[];
    resource: CommunityImageResource | null;
    /** 社区里已被删除：不再上传，引用原样留在作品里，别人看到的是「已被移除」。 */
    removed?: boolean;
}
export interface PublishedCommunityImage {
    original: CustomImage;
    canonical: CustomImage;
    resource: CommunityImageResource;
}
export type CommunityImageReceipts = Map<string, CommunityImageResource>;
const communityImageReceiptKey = (image: CustomImage) => image.reference.id + '@' + image.reference.revision;
const imageFailure = (error: unknown) => (error instanceof CustomImageError ? new Error(t('customImage.error.' + error.code), {cause: error}) : error);

/** PNG snapshots already carrying the exact community identity need no resource upload; neither does a deleted one. */
export const isLocalImage = (item: WorkImage) =>
    !item.removed && (!item.resource || item.image.format !== 'png' || item.resource.revision !== item.image.reference.revision);

/** null when the community never had it; 'removed' for a tombstone, which has no revision. */
async function communityImage(id: string, signal?: AbortSignal): Promise<CommunityImageResource | 'removed' | null> {
    try {
        return await requestJson(apiPath('community/images/' + encodeURIComponent(id)), {signal}, value =>
            isRecord(value) && (value.status === 'deleted' || value.status === 'removed') ? ('removed' as const) : communityImageResourceSchema.parse(value)
        );
    } catch (error) {
        if (error instanceof ApiError && error.status === 404) return null;
        throw error;
    }
}

/** What a work stores for a chosen community picture: the reference and its snapshot, no bytes. */
export const communityImageReference = (resource: CommunityImageResource): CustomImage =>
    readCustomImage({
        reference: {id: resource.id, revision: resource.revision},
        name: resource.name,
        format: resource.format,
        width: resource.width,
        height: resource.height,
        bytes: resource.bytes,
        rights: resource.rights,
        ...(resource.author ? {author: resource.author} : {}),
        data: ''
    });

/** Carried snapshots plus their board names and current community resource, grouped by stable id. */
export async function workImages(project: unknown, signal?: AbortSignal): Promise<WorkImage[]> {
    try {
        const uses = embeddedImageUses(project),
            found = new Map<string, {image: CustomImage; locations: string[]}>();
        for (const site of embeddedImageSites(project)) {
            const use = uses.get(site.image.reference.id);
            if (!use || use.reference.revision !== site.image.reference.revision) continue;
            const image = readCustomImage(site.image),
                entry = found.get(image.reference.id) ?? {image, locations: [...(uses.get(image.reference.id)?.locations ?? [])]};
            if (entry.image.reference.revision !== image.reference.revision) throw Error(t('customImage.communityError.IMAGE_MISMATCH'));
            found.set(image.reference.id, entry);
        }
        return await Promise.all(
            [...found.values()].map(async (entry): Promise<WorkImage> => {
                const resource = await communityImage(entry.image.reference.id, signal),
                    known = resource === 'removed' ? null : resource;
                return {...entry, resource: known, ...(resource === 'removed' || (!known && entry.image.data === '') ? {removed: true} : {})};
            })
        );
    } catch (error) {
        throw imageFailure(error);
    }
}

/** Community resources are canonical PNG snapshots; the local original remains unchanged. */
async function communityPngSnapshot(input: CustomImage): Promise<CustomImage> {
    try {
        const image = readCustomImage(input),
            bytes = await exportCustomImagePng(image),
            revision = await imageBytesSha256(bytes);
        return readCustomImage({...image, format: 'png', bytes: bytes.length, data: bytesToBase64(bytes), reference: {id: image.reference.id, revision}});
    } catch (error) {
        throw imageFailure(error);
    }
}

async function publishCommunityImage(image: CustomImage, csrf: string, signal?: AbortSignal): Promise<{existing: boolean; resource: CommunityImageResource}> {
    return publishCommunityResource('image', {image}, csrf, signal).catch(error => {
        if (error instanceof ApiError && hasMessage('customImage.communityError.' + error.code))
            throw Error(t('customImage.communityError.' + error.code), {cause: error});
        throw error;
    });
}

/** Rewrite every board reference and carried snapshot to the exact PNG resource returned by publication.
 * Bytes stay present for the normal Map validator; callers strip them only after selecting the publication scope. */
function communityImageWork<T>(project: T, published: ReadonlyMap<string, PublishedCommunityImage>): T {
    const copy = withoutUnusedImages(project);
    const visit = (node: unknown): void => {
        if (Array.isArray(node)) {
            node.forEach(visit);
            return;
        }
        if (!isRecord(node)) return;
        const direct = typeof node.id === 'string' && typeof node.revision === 'string' ? published.get(node.id) : undefined;
        if (direct && node.revision === direct.original.reference.revision) {
            node.id = direct.resource.id;
            node.revision = direct.resource.revision;
        }
        const nodeReference = isRecord(node.reference) ? node.reference : null;
        const reference =
            nodeReference && typeof nodeReference.id === 'string' && typeof nodeReference.revision === 'string' ? published.get(nodeReference.id) : undefined;
        if (nodeReference && reference && nodeReference.revision === reference.original.reference.revision) {
            node.reference = {id: reference.resource.id, revision: reference.resource.revision};
            if (typeof node.data === 'string') {
                node.name = reference.resource.name;
                node.format = 'png';
                node.width = reference.resource.width;
                node.height = reference.resource.height;
                node.bytes = reference.resource.bytes;
                node.rights = structuredClone(reference.resource.rights);
                node.data = reference.canonical.data;
            }
        }
        for (const child of Object.values(node)) visit(child);
    };
    visit(copy);
    // Only the work's own snapshot lists can contain duplicate published identities.
    const snapshots =
        isRecord(copy) && copy.format === 'infini-gtfo-rundown' && Array.isArray(copy.expeditions)
            ? copy.expeditions.filter(isRecord).map(entry => entry.project)
            : [copy];
    for (const project of snapshots) {
        if (isRecord(project) && project.format === 'gtfo-forge-map' && Array.isArray(project.images)) {
            const seen = new Set<string>();
            project.images = project.images.filter(image => {
                const {reference} = readCustomImage(image),
                    key = reference.id + '@' + reference.revision;
                if (seen.has(key)) return false;
                seen.add(key);
                return true;
            });
        }
    }
    return copy;
}

/** Convert and publish only local snapshots, then return the reference-only community work. Successful
 * resource receipts survive a later failure so a retry neither hides nor repeats an earlier upload. */
export async function prepareCommunityImages<T>(
    project: T,
    rightsFor: (id: string) => ResourceRights,
    csrf: string,
    signal?: AbortSignal,
    receipts: CommunityImageReceipts = new Map()
): Promise<{project: T; hydratedProject: T; items: WorkImage[]; published: ReadonlyMap<string, PublishedCommunityImage>; completed: string[]}> {
    const items = await workImages(project, signal),
        published = new Map<string, PublishedCommunityImage>(),
        completed: string[] = [];
    for (const item of items) {
        try {
            signal?.throwIfAborted();
            if (item.removed) continue;
            let canonical: CustomImage, resource: CommunityImageResource;
            if (!isLocalImage(item)) {
                canonical = item.image;
                resource = item.resource!;
            } else {
                canonical = {...(await communityPngSnapshot(item.image)), rights: rightsFor(item.image.reference.id)};
                signal?.throwIfAborted();
                const key = communityImageReceiptKey(item.image),
                    saved = receipts.get(key);
                if (
                    saved &&
                    saved.revision === canonical.reference.revision &&
                    saved.width === canonical.width &&
                    saved.height === canonical.height &&
                    saved.bytes === canonical.bytes
                )
                    resource = saved;
                else {
                    if (saved) receipts.delete(key);
                    resource = (await publishCommunityImage(canonical, csrf, signal)).resource;
                    receipts.set(key, resource);
                }
                completed.push(resource.name);
            }
            if (
                resource.width !== canonical.width ||
                resource.height !== canonical.height ||
                resource.bytes !== canonical.bytes ||
                resource.revision !== canonical.reference.revision
            )
                throw Error(t('customImage.communityError.IMAGE_MISMATCH'));
            published.set(item.image.reference.id, {original: item.image, canonical, resource});
        } catch (error) {
            throw publicationStopped(item.image.name, completed, error);
        }
    }
    const hydratedProject = communityImageWork(project, published);
    return {project: withoutImageData(hydratedProject), hydratedProject, items, published, completed};
}
