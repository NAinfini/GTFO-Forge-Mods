import {endpoints, isAuthoringProjectKind, receiptWarningsSchema} from '../../forge/api-contract.ts';
import type {LibraryProject} from '../storage/project-library.ts';
import {isRecord} from '../../forge/json.ts';
import {publishedProjectSourceSchema, type PublishedProjectSource} from '../../forge/published-project-identity.ts';
import {validateResourceReference} from '../../forge/resource-schema.ts';
import type {ResourceReference} from '../../forge/resource-contracts.ts';
import type {ResourceRights} from '../../forge/resource-rights.ts';
import {t} from '../i18n/i18n.ts';
import {readPackIdentity, readPublicationPackIdentity, type StoredPackIdentity} from '../storage/content-pack-identities.ts';
import {publicationPackKey} from '../editor/content-pack-draft.ts';

/** 公开作品的前提（合同 §3.2「公开到社区」）：权利声明与同意再分发。 */
export interface PublishConsent {
    rights: ResourceRights;
    agreeRedistribution: true;
}
export interface CommunityPublishRequest {
    item: LibraryProject;
    title: string;
    description?: string;
    replaces?: string;
    packageIdentity?: StoredPackIdentity;
    archive?: Uint8Array;
    consent: PublishConsent;
}
export interface CommunityPublication {
    source: PublishedProjectSource;
    documentId: string | null;
    sourceDocumentId: string | null;
    reference?: ResourceReference;
    /** 回执里的提示（不拦发布）。 */
    warnings: string[];
}

/** 单件作品仍走同一个带会话、CSRF、上传配额与服务端校验的发布入口。 */
export async function publishCommunityProject(
    {item, title, description = '', replaces, packageIdentity, archive, consent}: CommunityPublishRequest,
    signal?: AbortSignal
): Promise<CommunityPublication> {
    const domain = item.kind === 'behavior-module' ? 'behavior' : item.kind;
    if (['weapon', 'enemy', 'behavior'].includes(domain)) {
        if (!packageIdentity) {
            const saved = readPackIdentity(publicationPackKey(item));
            if (saved.status !== 'found') throw Error(t('workshop.pack.identityNotSaved'));
            packageIdentity = saved.identity;
        }
        packageIdentity = readPublicationPackIdentity(packageIdentity);
        title = packageIdentity.displayName;
        description = packageIdentity.description!;
        if (!archive) throw Error(t('workshop.publish.packageMissing'));
    }
    const {projectPost} = await import('../storage/project-library.ts');
    const result = await projectPost(
        endpoints.community + '/shares',
        {
            kind: item.kind,
            title,
            description,
            project: item.project,
            sourceDocumentId: item.sourceDocumentId ?? item.id,
            ...consent,
            ...(replaces ? {replaces} : {}),
            ...(packageIdentity && archive ? {packageIdentity, contentPackage: {archive}} : {})
        },
        item.owner,
        signal
    );
    const nullableString = (value: unknown): value is string | null => value === null || typeof value === 'string';
    if (
        !isRecord(result) ||
        result.status !== 'published' ||
        !isRecord(result.checks) ||
        !nullableString(result.documentId) ||
        !nullableString(result.sourceDocumentId)
    )
        throw Error(t('publishedProjects.unavailable'));
    const source = publishedProjectSourceSchema.parse({id: result.id, sha256: result.checks.sha256});
    if (item.kind === 'weapon' || item.kind === 'model' || isAuthoringProjectKind(item.kind)) validateResourceReference(result.reference);
    else if (result.reference !== undefined) throw Error(t('publishedProjects.mismatch'));
    return {
        source,
        documentId: result.documentId,
        sourceDocumentId: result.sourceDocumentId,
        warnings: receiptWarningsSchema.parse(result),
        ...(result.reference === undefined ? {} : {reference: structuredClone(result.reference as ResourceReference)})
    };
}
