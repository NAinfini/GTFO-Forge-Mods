import {composeMatrix, identityMatrix, multiplyMatrices, type Matrix16} from './affine-matrix.ts';
import {assertForgeJson, parseForgeJson, canonicalResourceJson, errorMessage, isRecord} from './json.ts';
import type {ResourceBytes, ResourceReference, ResourceTransform} from './resource-contracts.ts';
import {resolveResourceClosure} from './resource-composition.ts';
import {sameResourceContent, validateResourceReference} from './resource-schema.ts';
import {ResourceRejection, resourceCheck, resourceValidation, type ResourceRejectionCode} from './resource-offline-errors.ts';
import {
    hashAuthoredOfflineResourceDefinition,
    resourceOfflineBudgets,
    validateOfflineResourceDefinition,
    verifyOfflineResourceDefinition
} from './resource-offline-schema.ts';
import {
    resourceModelTiers,
    type OfflineResourceDefinition,
    type ResourceModelTier,
    type ResourceNativeSelection,
    type ResourceScope,
    type ResourceUse
} from './resource-offline-contracts.ts';
import {formatVersion} from './forge-version.ts';

export type ResourceReader = (reference: ResourceReference) => OfflineResourceDefinition | undefined;
export type ResourcePackageReader = (pin: string) => {pin: string; dependencies: readonly string[]} | undefined;
type Path = readonly (string | number)[];
type EdgeKind = OfflineResourceDefinition['description']['kind'] | 'part';
interface Request extends ResourceUse {
    expected: EdgeKind | null;
    root: ResourceReference;
    chain: readonly ResourceReference[];
    path: Path;
}
interface ResolvedUse {
    request: Request;
    definition: OfflineResourceDefinition;
    children: Request[];
}
interface RootGroup {
    id: string;
    roots: readonly ResourceUse[];
}
export interface OfflineResourceClosure {
    /** Source/revision records stay distinct even when payload bytes are shared. */
    definitions: OfflineResourceDefinition[];
    uses: {reference: ResourceReference; tier: ResourceModelTier | null}[];
    packagePins: string[];
    bytes: {sha256: string; bytes: number; sources: {reference: ResourceReference; path: Path; data: ResourceBytes}[]}[];
    levels: {id: string; resources: number[]; uses: number[]; bytes: number[]; packagePins: string[]}[];
    blockers: {reference: ResourceReference; reasons: readonly string[]}[];
}
export interface FlatResourceAssembly {
    schemaVersion: typeof formatVersion;
    space: 'unity-left-handed-meters';
    closure: OfflineResourceClosure;
    resources: ResourceReference[];
    parts: {resourceIndex: number; tier: ResourceModelTier; matrix: number[]; traceIndex: number}[];
    traces: {
        scope: string;
        rootIndex: number;
        root: ResourceReference;
        chain: {definition: ResourceReference; instanceId: string}[];
        selection: ResourceNativeSelection | null;
        materialSlots: {renderer: string; slot: string}[];
    }[];
}
const ordinal = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const referenceKey = (ref: ResourceReference) => JSON.stringify([ref.id, ref.revision]);
const useKey = (use: Pick<Request, 'reference' | 'tier'>) => JSON.stringify([use.reference.id, use.reference.revision, use.tier]);
const packagePattern = /^[A-Za-z0-9_]+-[A-Za-z0-9_]+-(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/;
const packageName = (pin: string) => pin.replace(/-\d+\.\d+\.\d+$/, '');
const missingPackage: ResourcePackageReader = () => undefined;
function reject(code: ResourceRejectionCode, detail: string, request: Request, path: Path = request.path): never {
    throw new ResourceRejection(code, detail, path, request.reference, request.root, [...request.chain, request.reference]);
}
function groups(scope: ResourceScope): RootGroup[] {
    resourceCheck(scope !== null && typeof scope === 'object', 'Expected a resource scope', ['scope']);
    if (scope.kind !== 'rundown') {
        resourceCheck(
            (scope.kind === 'weapon' || scope.kind === 'level') && Array.isArray(scope.roots) && Object.keys(scope).length === 2,
            'Invalid resource scope',
            ['scope']
        );
        return [{id: scope.kind, roots: scope.roots}];
    }
    resourceCheck(Array.isArray(scope.levels) && Object.keys(scope).length === 2, 'Invalid Rundown scope', ['scope']);
    const ids = new Set<string>();
    return scope.levels.map((level, i) => {
        resourceCheck(
            level !== null &&
                typeof level === 'object' &&
                Object.keys(level).length === 2 &&
                typeof level.id === 'string' &&
                level.id.trim().length > 0 &&
                !ids.has(level.id) &&
                Array.isArray(level.roots),
            'Invalid or duplicate level',
            ['scope', 'levels', i]
        );
        ids.add(level.id);
        return level;
    });
}
function edges(use: ResolvedUse, save: boolean): Request[] {
    const {definition: value, request} = use,
        description = value.description;
    const result: Request[] = [];
    const add = (reference: ResourceReference, expected: EdgeKind | null, path: Path, tier: ResourceModelTier | null = null) =>
        result.push({reference, expected, path, tier, root: request.root, chain: [...request.chain, request.reference]});
    // Provenance is checked, but is never instantiated or made resident.
    switch (description.kind) {
        case 'composition':
            value.composition!.instances.forEach((instance, i) => add(instance.resource, 'part', ['composition', 'instances', i, 'resource'], request.tier));
            break;
        case 'model': {
            const tiers = save ? resourceModelTiers : request.tier === null ? [] : [request.tier];
            if (!save && tiers.length === 0) reject('resource-variant-unavailable', 'A model tier must be explicit', request);
            for (const tier of tiers) {
                const variant = description.variants[tier],
                    path = ['description', 'variants', tier];
                if (!variant.available) {
                    if (!save) reject('resource-variant-unavailable', variant.reason, request, path);
                    continue;
                }
                if (!save && variant.payload.kind === 'native' && value.locator === null)
                    reject('resource-locator-missing', 'Original has no verified native locator', request, ['locator']);
                variant.materials.forEach((slot, i) => add(slot.material, 'material', [...path, 'materials', i, 'material']));
                if (variant.skin !== null) add(variant.skin.rig, 'rig', [...path, 'skin', 'rig']);
                variant.animations.forEach((ref, i) => add(ref, 'animation', [...path, 'animations', i]));
            }
            description.collisionParts.forEach((part, i) => add(part.shape, 'collision', ['description', 'collisionParts', i, 'shape']));
            break;
        }
        case 'material':
            description.textures.forEach((binding, i) => add(binding.texture, 'texture', ['description', 'textures', i, 'texture']));
            break;
        case 'animation':
            add(description.rig, 'rig', ['description', 'rig']);
            break;
    }
    return result;
}
function assertCompatible(use: ResolvedUse, definitions: ReadonlyMap<string, OfflineResourceDefinition>, save: boolean) {
    const value = use.definition,
        description = value.description;
    if (description.kind === 'animation') {
        const rig = definitions.get(referenceKey(description.rig))!.description;
        if (rig.kind !== 'rig') reject('resource-type-mismatch', 'Animation requires a rig', use.request);
        const bones = new Set(rig.bones.map(bone => bone.id));
        description.tracks.forEach((track, i) => {
            if (!bones.has(track.bone))
                reject('resource-type-mismatch', 'Animation track targets a missing bone', use.request, ['description', 'tracks', i, 'bone']);
        });
    } else if (description.kind === 'model') {
        const tiers = save ? resourceModelTiers : use.request.tier === null ? [] : [use.request.tier];
        for (const tier of tiers) {
            const variant = description.variants[tier];
            if (!variant.available || variant.skin === null) continue;
            const rig = definitions.get(referenceKey(variant.skin.rig))!.description;
            if (rig.kind !== 'rig') reject('resource-type-mismatch', 'Skin requires a rig', use.request);
            const bones = new Set(rig.bones.map(bone => bone.id));
            if (variant.skin.bones.some(mapping => !bones.has(mapping.bone)))
                reject('resource-type-mismatch', 'Skin maps to a missing rig bone', use.request, ['description', 'variants', tier, 'skin', 'bones']);
            for (const animationRef of variant.animations) {
                const animation = definitions.get(referenceKey(animationRef))!.description;
                if (animation.kind !== 'animation' || referenceKey(animation.rig) !== referenceKey(variant.skin.rig))
                    reject('resource-type-mismatch', 'Animation and model must lock the same rig', use.request, [
                        'description',
                        'variants',
                        tier,
                        'animations'
                    ]);
            }
        }
    }
}
function payloads(use: ResolvedUse): {data: ResourceBytes; path: Path}[] {
    const value = use.definition.description;
    if (value.kind === 'model') {
        const variant = use.request.tier === null ? null : value.variants[use.request.tier];
        return variant?.available && variant.payload.kind === 'bytes'
            ? [{data: variant.payload.data, path: ['description', 'variants', use.request.tier!, 'payload', 'data']}]
            : [];
    }
    if ('data' in value) return [{data: value.data, path: ['description', 'data']}];
    return [];
}

/** All three scopes use this traversal. Only the roots and the per-level projection change. */
async function resolve(scope: ResourceScope, read: ResourceReader, readPackage: ResourcePackageReader, save: boolean) {
    resourceValidation(['scope'], () => assertForgeJson(scope, 'resource scope'));
    const rootGroups = groups(structuredClone(scope)),
        definitions = new Map<string, OfflineResourceDefinition>(),
        revisions = new Map<string, string>();
    const locatorIdentities = new Map<string, string>(),
        packageRequests = new Map<string, Request>();
    if (rootGroups.reduce((count, group) => count + group.roots.length, 0) > resourceOfflineBudgets.parts)
        throw new ResourceRejection('resource-budget-exceeded', 'Scope root budget exceeded', ['scope']);
    const roots = rootGroups.flatMap(group =>
        group.roots.map((use, i): Request => {
            resourceCheck(isRecord(use), 'Invalid resource use', ['scope', group.id, i]);
            resourceValidation(['scope', group.id, i, 'reference'], () => validateResourceReference(use.reference));
            resourceCheck(Object.keys(use).length === 2 && (use.tier === null || resourceModelTiers.includes(use.tier)), 'Invalid resource use', [
                'scope',
                group.id,
                i
            ]);
            return {...use, expected: null, root: use.reference, chain: [], path: ['scope', group.id, i]};
        })
    );
    const nodes = resolveResourceClosure<Request, ResolvedUse>(
        roots,
        useKey,
        (request, existing) => {
            if (request.chain.length >= resourceOfflineBudgets.nesting) reject('resource-budget-exceeded', 'Resource nesting budget exceeded', request);
            if (request.chain.some(ref => referenceKey(ref) === referenceKey(request.reference))) reject('resource-cycle', 'Locked resource cycle', request);
            let candidate: OfflineResourceDefinition | undefined;
            try {
                candidate = read(request.reference);
            } catch (error) {
                if (error instanceof ResourceRejection) reject(error.code, error.message, request, error.path);
                reject('resource-invalid', errorMessage(error), request);
            }
            if (candidate === undefined) reject('content-entry-missing', 'Locked resource was not found', request);
            try {
                validateOfflineResourceDefinition(candidate);
            } catch (error) {
                if (error instanceof ResourceRejection) reject(error.code, error.message, request, error.path);
                throw error;
            }
            if (candidate.reference.id !== request.reference.id || candidate.reference.revision !== request.reference.revision)
                reject('resource-revision-mismatch', 'Resolver returned a different locked reference', request);
            const oldRevision = revisions.get(candidate.reference.id);
            if (oldRevision !== undefined && oldRevision !== candidate.reference.revision)
                reject('resource-revision-conflict', 'One closure cannot install two revisions of the same resource', request);
            revisions.set(candidate.reference.id, candidate.reference.revision);
            const key = referenceKey(candidate.reference),
                prior = definitions.get(key);
            if (prior !== undefined && !sameResourceContent(prior, candidate))
                reject('resource-definition-conflict', 'One locked reference has different definitions', request);
            if (candidate.locator !== null) {
                const tuple = canonicalResourceJson(candidate.locator),
                    priorTuple = locatorIdentities.get(candidate.reference.id);
                if (priorTuple !== undefined && priorTuple !== tuple)
                    reject('resource-locator-conflict', 'One ID has different native locators', request, ['locator']);
                locatorIdentities.set(candidate.reference.id, tuple);
            }
            if (
                request.expected !== null &&
                (request.expected === 'part' ? !['model', 'composition'].includes(candidate.description.kind) : candidate.description.kind !== request.expected)
            )
                reject('resource-type-mismatch', 'Referenced resource has an incompatible description', request);
            if (prior === undefined) {
                if (definitions.size >= resourceOfflineBudgets.definitions) reject('resource-budget-exceeded', 'Definition budget exceeded', request);
                definitions.set(key, structuredClone(candidate));
            }
            for (const pin of [...candidate.dependencies, ...(candidate.source.kind === 'package' ? [candidate.source.packagePin] : [])])
                if (!packageRequests.has(pin)) packageRequests.set(pin, request);
            return existing ?? {request, definition: definitions.get(key)!, children: []};
        },
        (_request, use) => {
            use.children = edges(use, save);
            for (const child of use.children) {
                if (child.chain.some(ref => referenceKey(ref) === referenceKey(child.reference))) reject('resource-cycle', 'Locked resource cycle', child);
                if (child.chain.length >= resourceOfflineBudgets.nesting) reject('resource-budget-exceeded', 'Resource nesting budget exceeded', child);
            }
            return use.children;
        },
        {maxDefinitions: resourceOfflineBudgets.definitions * 10}
    );
    for (const use of nodes) {
        try {
            await verifyOfflineResourceDefinition(use.definition);
        } catch (error) {
            if (error instanceof ResourceRejection) reject(error.code, error.message, use.request, error.path);
            throw error;
        }
        assertCompatible(use, definitions, save);
    }
    const packagePins = new Map<string, string>();
    type PackageRequest = {pin: string; chain: string[]; source: Request};
    const resolvedPackages = resolveResourceClosure<PackageRequest, {request: PackageRequest; value: {pin: string; dependencies: readonly string[]}}>(
        [...packageRequests.keys()].sort(ordinal).map(pin => ({pin, chain: [], source: packageRequests.get(pin)!})),
        request => request.pin,
        (request, existing) => {
            const {pin, source} = request,
                path = ['dependencies', ...request.chain, pin];
            if (typeof pin !== 'string' || !packagePattern.test(pin)) reject('resource-invalid', 'Invalid package pin', source, path);
            const prior = packagePins.get(packageName(pin));
            if (prior !== undefined && prior !== pin) reject('resource-revision-conflict', 'Package revision conflict: ' + prior + ' / ' + pin, source, path);
            let candidate: ReturnType<ResourcePackageReader>;
            try {
                candidate = readPackage(pin);
            } catch (error) {
                if (error instanceof ResourceRejection) reject(error.code, error.message, source, path);
                reject('resource-invalid', errorMessage(error), source, path);
            }
            if (candidate === undefined) reject('content-dependency-missing', 'Missing pinned package: ' + pin, source, path);
            if (candidate === null || typeof candidate !== 'object' || candidate.pin !== pin)
                reject('content-dependency-missing', 'Package reader returned a different pin: ' + pin, source, path);
            if (
                Object.keys(candidate).length !== 2 ||
                !Array.isArray(candidate.dependencies) ||
                candidate.dependencies.some(child => typeof child !== 'string' || !packagePattern.test(child)) ||
                new Set(candidate.dependencies).size !== candidate.dependencies.length
            )
                reject('resource-invalid', 'Invalid package dependency list', source, path);
            if (existing !== undefined && !sameResourceContent(existing.value, candidate))
                reject('resource-definition-conflict', 'Pinned package definition changed', source, path);
            if (prior === undefined && packagePins.size >= resourceOfflineBudgets.definitions)
                reject('resource-budget-exceeded', 'Package budget exceeded', source, path);
            packagePins.set(packageName(pin), pin);
            return existing ?? {request, value: structuredClone(candidate)};
        },
        (_request, node) =>
            node.value.dependencies.map(pin => {
                const request = {pin, chain: [...node.request.chain, node.request.pin], source: node.request.source};
                if (request.chain.includes(pin))
                    reject('resource-cycle', 'Pinned package dependency cycle', request.source, ['dependencies', ...request.chain, pin]);
                if (request.chain.length >= resourceOfflineBudgets.nesting)
                    reject('resource-budget-exceeded', 'Package nesting budget exceeded', request.source, ['dependencies', ...request.chain, pin]);
                return request;
            }),
        {maxDefinitions: resourceOfflineBudgets.definitions}
    );
    const packages = resolvedPackages.map(node => node.value);
    const sortedDefinitions = [...definitions.values()].sort((a, b) => ordinal(referenceKey(a.reference), referenceKey(b.reference)));
    const sortedNodes = nodes.sort((a, b) => ordinal(useKey(a.request), useKey(b.request)));
    const nodeIndex = new Map(sortedNodes.map((use, i) => [useKey(use.request), i]));
    const definitionIndex = new Map(sortedDefinitions.map((definition, i) => [referenceKey(definition.reference), i]));
    const byteMap = new Map<string, OfflineResourceClosure['bytes'][number]>();
    for (const use of sortedNodes)
        for (const {data, path} of payloads(use)) {
            const key = data.sha256 + ':' + data.bytes;
            if (!byteMap.has(key)) byteMap.set(key, {sha256: data.sha256, bytes: data.bytes, sources: []});
            const sources = byteMap.get(key)!.sources,
                reference = use.definition.reference;
            if (
                !sources.some(
                    source => referenceKey(source.reference) === referenceKey(reference) && canonicalResourceJson(source.path) === canonicalResourceJson(path)
                )
            )
                sources.push({reference: structuredClone(reference), path, data: structuredClone(data)});
        }
    const bytes = [...byteMap.values()].sort((a, b) => ordinal(a.sha256, b.sha256) || a.bytes - b.bytes);
    const byUse = new Map(sortedNodes.map(use => [useKey(use.request), use]));
    const packagesByPin = new Map(packages.map(value => [value.pin, value]));
    const levels = rootGroups.map(group => {
        const subset = new Set<string>(),
            pending = group.roots.map(use => useKey(use));
        while (pending.length) {
            const key = pending.pop()!;
            if (subset.has(key)) continue;
            subset.add(key);
            pending.push(...byUse.get(key)!.children.map(useKey));
        }
        const pins = new Set<string>(),
            refs = new Set<string>();
        for (const key of subset) {
            const definition = byUse.get(key)!.definition;
            refs.add(referenceKey(definition.reference));
            [...definition.dependencies, ...(definition.source.kind === 'package' ? [definition.source.packagePin] : [])].forEach(pin => pins.add(pin));
        }
        const queue = [...pins];
        while (queue.length)
            for (const pin of packagesByPin.get(queue.pop()!)!.dependencies)
                if (!pins.has(pin)) {
                    pins.add(pin);
                    queue.push(pin);
                }
        const payloadKeys = new Set([...subset].flatMap(key => payloads(byUse.get(key)!).map(({data}) => data.sha256 + ':' + data.bytes)));
        return {
            id: group.id,
            resources: [...refs].map(key => definitionIndex.get(key)!).sort((a, b) => a - b),
            uses: [...subset].map(key => nodeIndex.get(key)!).sort((a, b) => a - b),
            bytes: bytes.flatMap((data, i) => (payloadKeys.has(data.sha256 + ':' + data.bytes) ? [i] : [])),
            packagePins: [...pins].sort(ordinal)
        };
    });
    const closure: OfflineResourceClosure = {
        definitions: sortedDefinitions,
        uses: sortedNodes.map(use => ({reference: structuredClone(use.definition.reference), tier: use.request.tier})),
        packagePins: packages.map(value => value.pin).sort(ordinal),
        bytes,
        levels,
        blockers: sortedDefinitions
            .filter(value => value.blockers.runtime.length > 0)
            .map(value => ({reference: structuredClone(value.reference), reasons: [...value.blockers.runtime]}))
    };
    return {closure, rootGroups, definitions};
}
/** Checks declared blockers only; it does not verify payloads or grant loader access. */
export function assertResourceRuntimeBlockersCleared(closure: OfflineResourceClosure): void {
    const blocker = closure.blockers[0];
    if (blocker !== undefined) throw new ResourceRejection('resource-runtime-blocked', blocker.reasons.join(', '), ['blockers', 'runtime'], blocker.reference);
}
function localMatrix(local: ResourceTransform): Matrix16 {
    return composeMatrix(local.position, local.rotation, local.scale);
}

/** Derived offline artifact only. It does not write the production export format or invoke native loaders. */
export async function compileResourceAssembly(
    scope: ResourceScope,
    read: ResourceReader,
    readPackage: ResourcePackageReader = missingPackage
): Promise<FlatResourceAssembly> {
    const {closure, rootGroups, definitions} = await resolve(scope, read, readPackage, false);
    const resources = closure.definitions.map(value => structuredClone(value.reference)),
        resourceIndex = new Map(resources.map((reference, i) => [referenceKey(reference), i]));
    const parts: FlatResourceAssembly['parts'] = [],
        traces: FlatResourceAssembly['traces'] = [];
    let expandedInstances = 0;
    rootGroups.forEach(group =>
        group.roots.forEach((root, rootIndex) => {
            const expand = (use: ResourceUse, matrix: Matrix16, chain: FlatResourceAssembly['traces'][number]['chain']) => {
                const value = definitions.get(referenceKey(use.reference))!;
                if (value.description.kind === 'composition' || value.description.kind === 'model') {
                    if (++expandedInstances > resourceOfflineBudgets.parts)
                        throw new ResourceRejection(
                            'resource-budget-exceeded',
                            'Expanded placement budget exceeded',
                            ['parts'],
                            value.reference,
                            root.reference,
                            [...chain.map(step => step.definition), value.reference]
                        );
                }
                if (value.description.kind === 'composition') {
                    const instances = value.composition!.instances,
                        byId = new Map(instances.map(instance => [instance.id, instance]));
                    const world = new Map<string, Matrix16>();
                    const instanceMatrix = (id: string): Matrix16 => {
                        const pending: string[] = [];
                        let cursor: string | null = id;
                        while (cursor !== null && !world.has(cursor)) {
                            if (pending.length >= resourceOfflineBudgets.nesting)
                                throw new ResourceRejection(
                                    'resource-budget-exceeded',
                                    'Instance parent depth exceeded',
                                    ['composition', 'instances'],
                                    value.reference,
                                    root.reference
                                );
                            pending.push(cursor);
                            cursor = byId.get(cursor)!.parent;
                        }
                        let parent = cursor === null ? matrix : world.get(cursor)!;
                        while (pending.length) {
                            const current = pending.pop()!,
                                result = multiplyMatrices(parent, localMatrix(byId.get(current)!.local));
                            world.set(current, result);
                            parent = result;
                        }
                        return world.get(id)!;
                    };
                    for (const instance of instances) {
                        if (chain.length >= resourceOfflineBudgets.nesting)
                            throw new ResourceRejection(
                                'resource-budget-exceeded',
                                'Assembly nesting exceeded',
                                ['composition'],
                                value.reference,
                                root.reference
                            );
                        expand({reference: instance.resource, tier: use.tier}, instanceMatrix(instance.id), [
                            ...chain,
                            {definition: structuredClone(value.reference), instanceId: instance.id}
                        ]);
                    }
                } else if (value.description.kind === 'model') {
                    if (parts.length >= resourceOfflineBudgets.parts)
                        throw new ResourceRejection(
                            'resource-budget-exceeded',
                            'Expanded instance budget exceeded',
                            ['parts'],
                            value.reference,
                            root.reference
                        );
                    const tier = use.tier!,
                        variant = value.description.variants[tier];
                    if (!variant.available)
                        throw new ResourceRejection(
                            'resource-variant-unavailable',
                            variant.reason,
                            ['description', 'variants', tier],
                            value.reference,
                            root.reference
                        );
                    if (!matrix.every(number => Number.isFinite(Math.fround(number))))
                        throw new ResourceRejection(
                            'resource-invalid',
                            'Assembly matrix exceeds float32',
                            ['parts', parts.length, 'matrix'],
                            value.reference,
                            root.reference,
                            [...chain.map(step => step.definition), value.reference]
                        );
                    parts.push({resourceIndex: resourceIndex.get(referenceKey(value.reference))!, tier, matrix: [...matrix], traceIndex: traces.length});
                    traces.push({
                        scope: group.id,
                        rootIndex,
                        root: structuredClone(root.reference),
                        chain,
                        selection: structuredClone(variant.selection),
                        materialSlots: variant.materials.map(({renderer, slot}) => ({renderer, slot}))
                    });
                }
            };
            expand(root, identityMatrix(), []);
        })
    );
    const result: FlatResourceAssembly = {schemaVersion: formatVersion, space: 'unity-left-handed-meters', closure, resources, parts, traces};
    if (new TextEncoder().encode(canonicalResourceJson(result)).byteLength > resourceOfflineBudgets.documentBytes)
        throw new ResourceRejection('resource-budget-exceeded', 'Flat assembly exceeds document byte budget', ['parts']);
    return result;
}

/** Explicit author revision creation; never silently upgrades an existing project reference. */
export async function sealAuthoredResource(value: OfflineResourceDefinition): Promise<OfflineResourceDefinition> {
    validateOfflineResourceDefinition(value);
    resourceCheck(value.source.kind === 'author', 'Only an authored document can be sealed', ['source']);
    const result = structuredClone(value),
        revision = await hashAuthoredOfflineResourceDefinition(result);
    result.reference.revision = revision;
    if (result.source.kind === 'author') result.source.contentSha256 = revision;
    return result;
}
