import {sha256Bytes} from './lib/hash.ts';
import type {ModelAttachment, ModelAssemblyDomain} from './model-assembly.ts';
import type {ComposedModel, NativeModelSource} from './composed-model.ts';
import type {OfflineResourceDefinition, ResourceScope} from './resource-offline-contracts.ts';
import type {ResourceReference} from './resource-contracts.ts';
import {requireResource} from './resource-schema.ts';
import {canonicalResourceJson} from './json.ts';
import {sealAuthoredResource} from './resource-offline-composition.ts';
import {buildResourceDefinitionExport} from './resource-definition-export.ts';
import {readPublicData} from './public-data.ts';
import {formatVersion} from './forge-version.ts';

const key = (reference: ResourceReference) => canonicalResourceJson(reference);
let evidence: Promise<{path: string; sha256: string}> | undefined;
function modelEvidence() {
    return (evidence ??= readPublicData<unknown>('data/catalogs/model-parts.json')
        .then(async projection => {
            const bytes = new TextEncoder().encode(JSON.stringify(projection) + '\n'),
                hash = await sha256Bytes(bytes);
            return {path: 'data/catalogs/model-parts.json', sha256: hash};
        })
        .catch(error => {
            evidence = undefined;
            throw error;
        }));
}

/** Native prefab internals stay native; only explicit Forge dependencies become resource edges. */
export async function exportModelResourceDefinitions(attachments: readonly ModelAttachment[], domain: ModelAssemblyDomain) {
    const definitions = new Map<string, OfflineResourceDefinition>(),
        converted = new Map<string, ResourceReference>();
    const add = (value: OfflineResourceDefinition) => {
        const prior = definitions.get(key(value.reference));
        requireResource(!prior || canonicalResourceJson(prior) === canonicalResourceJson(value), 'resource-definition-conflict');
        definitions.set(key(value.reference), value);
        return value.reference;
    };
    const native = async (source: NativeModelSource) => {
        const prior = definitions.get(key(source.resource));
        if (prior) {
            requireResource(canonicalResourceJson(prior.locator) === canonicalResourceJson(source.locator), 'resource-locator-conflict');
            return prior.reference;
        }
        const unavailable = {available: false as const, reason: 'native-original-only'};
        return add({
            schemaVersion: formatVersion,
            reference: structuredClone(source.resource),
            source: {
                kind: 'native',
                sourceId: source.resource.id,
                contentSha256: source.resource.revision,
                evidence: await modelEvidence(),
                assetPath: source.locator.resourceName,
                object: null
            },
            domains: ['weapon', 'enemy', 'room', 'map'],
            dependencies: [],
            preview: null,
            hierarchy: null,
            previewParts: null,
            blockers: {preview: [], runtime: ['native-resource-binding-unverified']},
            locator: structuredClone(source.locator),
            description: {
                kind: 'model',
                variants: {
                    original: {available: true, payload: {kind: 'native'}, selection: null, materials: [], skin: null, animations: []},
                    low: unavailable
                },
                sockets: [],
                collisionParts: [],
                hitParts: []
            }
        });
    };
    const composition = async (id: string, instances: NonNullable<OfflineResourceDefinition['composition']>['instances']) => {
        const revision = '0'.repeat(64);
        return add(
            await sealAuthoredResource({
                schemaVersion: formatVersion,
                reference: {id, revision},
                source: {kind: 'author', documentId: id, contentSha256: revision},
                domains: [domain],
                dependencies: [],
                preview: null,
                hierarchy: null,
                previewParts: null,
                blockers: {preview: [], runtime: ['native-resource-binding-unverified']},
                locator: null,
                description: {kind: 'composition'},
                composition: {schemaVersion: formatVersion, domain, space: 'unity-left-handed-meters', instances}
            })
        );
    };
    const composed = async (model: ComposedModel): Promise<ResourceReference> => {
        const prior = converted.get(key(model.reference));
        if (prior) return prior;
        const instances = [];
        for (const part of model.parts) {
            requireResource(part.source.kind !== 'room-part', 'model-room-part-unverified');
            // An imported model is no native resource definition: it rides as importedParts of the assembly with sidecar files.
            if (part.source.kind === 'imported') continue;
            instances.push({id: part.id, parent: null, resource: await native(part.source), local: structuredClone(part.transform)});
        }
        const reference = await composition(`forge.model:${model.reference.id}@${model.reference.revision}`, instances);
        converted.set(key(model.reference), reference);
        return reference;
    };
    const roots = [];
    for (const attachment of attachments) {
        const resource = attachment.source.kind === 'native' ? await native(attachment.source) : await composed(attachment.source.snapshot);
        const reference = await composition(`forge.assembly:${domain}:${attachment.id}`, [
            {id: attachment.id, parent: null, resource, local: structuredClone(attachment.transform)}
        ]);
        roots.push({reference, tier: 'original' as const});
    }
    const scope: ResourceScope = {kind: domain === 'weapon' ? 'weapon' : 'level', roots};
    return buildResourceDefinitionExport(scope, reference => definitions.get(key(reference)));
}
