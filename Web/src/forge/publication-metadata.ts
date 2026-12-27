import {t as englishErrorText} from '../shared/i18n/i18n.ts';
import type {ProjectKind} from './api-contract.ts';
import type {ResourceReference} from './resource-contracts.ts';
import {isPublishedProjectId} from './published-project-id.ts';
import {assertForgeJson, isRecord} from './json.ts';
import {resourceHash, validateResourceReference} from './resource-schema.ts';
import {readPublicationPackIdentity, type StoredPackIdentity} from './content-identity.ts';

/** Metadata identity is not the same thing for every project kind. Weapon identity pins the published
 * payload bytes; reusable author documents retain their own stable resource id; map/rundown have no resource id. */
const publicationIdentityKinds = {
    weapon: 'publication-bytes',
    map: 'none',
    rundown: 'none',
    room: 'resource',
    behavior: 'resource',
    'behavior-module': 'resource',
    enemy: 'resource',
    model: 'resource'
} as const satisfies Record<ProjectKind, string>;
export interface PublishedProjectVersion {
    id: string;
    kind: ProjectKind;
    title: string;
    author: string;
    created: number;
    packageIdentity?: StoredPackIdentity;
    reference?: ResourceReference;
    checks: {sha256: string; bytes: number};
}
export interface PublishedProjectMetadata extends PublishedProjectVersion {
    description: string;
    status: string;
}
function invalid(): never {
    throw Object.assign(Error(englishErrorText('authoringMessages.englisherrors.publicationData')), {code: 'publication-metadata-invalid'});
}
function mismatch(): never {
    throw Object.assign(Error(englishErrorText('authoringMessages.englisherrors.publicationData')), {code: 'publication-metadata-mismatch'});
}
export function readPublicationVersion(value: unknown): PublishedProjectVersion {
    assertForgeJson(value, 'published project metadata');
    if (
        !isRecord(value) ||
        typeof value.id !== 'string' ||
        !isPublishedProjectId(value.id) ||
        typeof value.kind !== 'string' ||
        !Object.hasOwn(publicationIdentityKinds, value.kind) ||
        typeof value.title !== 'string' ||
        typeof value.author !== 'string' ||
        typeof value.created !== 'number' ||
        !Number.isFinite(value.created) ||
        !isRecord(value.checks) ||
        typeof value.checks.sha256 !== 'string' ||
        !resourceHash.test(value.checks.sha256) ||
        typeof value.checks.bytes !== 'number' ||
        !Number.isSafeInteger(value.checks.bytes) ||
        value.checks.bytes < 0
    )
        invalid();
    const kind = value.kind as ProjectKind,
        identity = publicationIdentityKinds[kind];
    if (identity === 'none') {
        if (value.reference !== undefined) invalid();
    } else {
        validateResourceReference(value.reference);
        if (identity === 'publication-bytes') {
            const reference = value.reference as ResourceReference;
            if (reference.id !== value.id || reference.revision !== value.checks.sha256) mismatch();
        }
    }
    return {
        id: value.id,
        kind,
        title: value.title,
        author: value.author,
        created: value.created,
        ...(value.checks.packageIdentity === undefined ? {} : {packageIdentity: readPublicationPackIdentity(value.checks.packageIdentity)}),
        ...(value.reference === undefined ? {} : {reference: structuredClone(value.reference as ResourceReference)}),
        checks: {sha256: value.checks.sha256, bytes: value.checks.bytes}
    };
}
export function readPublicationMetadata(value: unknown): PublishedProjectMetadata {
    const version = readPublicationVersion(value);
    if (!isRecord(value) || typeof value.description !== 'string' || typeof value.status !== 'string') invalid();
    return {...version, description: value.description, status: value.status};
}
