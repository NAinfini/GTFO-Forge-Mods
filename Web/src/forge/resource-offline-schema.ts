import {matrixDeterminant} from './affine-matrix.ts';
import {assetPaths} from './asset-paths.ts';
import {assertForgeJson, isRecord, isFiniteNumber} from './json.ts';
import type {ResourceBytes} from './resource-contracts.ts';
import {
    hashResourceContent,
    resourceHash,
    resourcePath,
    validateResourceDefinition,
    validateResourceReference,
    validateResourceTransform,
    validateSourceObject
} from './resource-schema.ts';
import {deriveNativeResourceId, resourceScalarText, validateNativeResourceLocator} from './resource-locator.ts';
import {ResourceRejection, resourceCheck, resourceValidation} from './resource-offline-errors.ts';
import {resourceModelTiers, type OfflineResourceDefinition} from './resource-offline-contracts.ts';
import {formatVersion} from './forge-version.ts';

type Path = readonly (string | number)[];
export const resourceOfflineBudgets = {definitions: 16384, nesting: 64, parts: 65536, documentBytes: 64 * 1024 * 1024} as const;

function object(value: unknown, fields: readonly string[], path: Path): asserts value is Record<string, unknown> {
    resourceCheck(
        isRecord(value) && Object.keys(value).length === fields.length && Object.keys(value).every(key => fields.includes(key)),
        'Unexpected or missing fields',
        path
    );
}
function list(value: unknown, path: Path): asserts value is unknown[] {
    resourceCheck(Array.isArray(value) && value.length <= resourceOfflineBudgets.parts, 'Invalid or oversized list', path);
}
function text(value: unknown, path: Path): asserts value is string {
    resourceCheck(resourceScalarText(value), 'Expected a nonempty Unicode scalar string', path);
}
function finite(value: unknown, path: Path, min = -Infinity, max = Infinity): asserts value is number {
    resourceCheck(isFiniteNumber(value) && value >= min && value <= max, 'Invalid numeric value', path);
}
function integer(value: unknown, path: Path, min = 0): asserts value is number {
    finite(value, path, min, Number.MAX_SAFE_INTEGER);
    resourceCheck(Number.isSafeInteger(value), 'Expected an integer', path);
}
function vector(value: unknown, size: number, path: Path, min = -Infinity, max = Infinity): asserts value is number[] {
    resourceCheck(Array.isArray(value) && value.length === size, 'Invalid vector length', path);
    value.forEach((number, index) => finite(number, [...path, index], min, max));
}
function choice(value: unknown, choices: readonly unknown[], path: Path) {
    resourceCheck(choices.includes(value), 'Unknown value', path);
}
function reference(value: unknown, path: Path) {
    resourceValidation(path, () => validateResourceReference(value));
}
function sourceObject(value: unknown, path: Path) {
    resourceValidation(path, () => validateSourceObject(value));
}
function transform(value: unknown, path: Path) {
    resourceValidation(path, () => validateResourceTransform(value));
    const local = value as {position: number[]; rotation: number[]; scale: number[]};
    resourceCheck(
        [...local.position, ...local.rotation, ...local.scale].every(number => Number.isFinite(Math.fround(number))),
        'Native transform exceeds float32',
        path
    );
}
function evidence(value: unknown, path: Path) {
    object(value, ['path', 'sha256', 'selector'], path);
    resourceCheck(resourcePath(value.path) && typeof value.sha256 === 'string' && resourceHash.test(value.sha256), 'Invalid evidence lock', path);
    text(value.selector, [...path, 'selector']);
}
function unique(items: readonly unknown[], key: (value: unknown) => string, path: Path) {
    const keys = items.map(key);
    resourceCheck(new Set(keys).size === keys.length, 'Duplicate key', path);
}

/** Same byte contract as ResourceDefinition.preview; the base validator keeps its helper private. */
function validateResourceDataBytes(value: unknown, path: Path = ['data']): asserts value is ResourceBytes {
    resourceCheck(isRecord(value), 'Expected bytes', path);
    const fields = value.range === undefined ? ['location', 'sha256', 'bytes'] : ['location', 'sha256', 'bytes', 'range'];
    object(value, fields, path);
    object(value.location, ['kind', 'path'], [...path, 'location']);
    const location = value.location;
    choice(location.kind, ['site', 'repository-evidence'], [...path, 'location', 'kind']);
    resourceCheck(
        resourcePath(value.location.path) && typeof value.sha256 === 'string' && resourceHash.test(value.sha256),
        'Invalid byte location or digest',
        path
    );
    if (location.kind === 'site')
        resourceCheck(
            Object.values(assetPaths).some(root => String(location.path).startsWith(root + '/')) || String(location.path).startsWith('api/'),
            'Unsupported site resource location',
            [...path, 'location', 'path']
        );
    integer(value.bytes, [...path, 'bytes'], 1);
    if (value.range !== undefined) {
        object(value.range, ['offset', 'fileSha256'], [...path, 'range']);
        integer(value.range.offset, [...path, 'range', 'offset']);
        resourceCheck(
            Number.isSafeInteger(value.range.offset + value.bytes) && typeof value.range.fileSha256 === 'string' && resourceHash.test(value.range.fileSha256),
            'Invalid byte interval',
            path
        );
    }
}
function selection(value: unknown, revision: string, path: Path) {
    if (value === null) return;
    object(
        value,
        ['sourceRevision', 'childPath', 'object', 'materialSlots', ...(isRecord(value) && value.childIndices !== undefined ? ['childIndices'] : [])],
        path
    );
    resourceCheck(value.sourceRevision === revision, 'Selection must lock source revision', [...path, 'sourceRevision']);
    list(value.childPath, [...path, 'childPath']);
    value.childPath.forEach((segment, i) => text(segment, [...path, 'childPath', i]));
    if (value.childIndices !== undefined) {
        list(value.childIndices, [...path, 'childIndices']);
        resourceCheck(value.childIndices.length === value.childPath.length, 'Child indices must match the exact path', path);
        value.childIndices.forEach((index, i) => integer(index, [...path, 'childIndices', i]));
    }
    if (value.object !== null) sourceObject(value.object, [...path, 'object']);
    list(value.materialSlots, [...path, 'materialSlots']);
    value.materialSlots.forEach((slot, i) => sourceObject(slot, [...path, 'materialSlots', i]));
}
function validateDescription(definition: OfflineResourceDefinition) {
    const value: unknown = definition.description,
        path: Path = ['description'];
    resourceCheck(isRecord(value), 'Expected a typed resource description', path);
    const nodes = new Set(definition.hierarchy?.nodes.map(node => node.id) ?? []);
    const node = (value: unknown, path: Path) => {
        text(value, path);
        resourceCheck(nodes.has(value), 'Missing source hierarchy node', path);
    };
    switch (value.kind) {
        case 'composition':
            object(value, ['kind'], path);
            resourceCheck(
                definition.source.kind === 'author' && definition.composition !== undefined,
                'A composition must be an authored locked instance document',
                path
            );
            break;
        case 'model': {
            object(value, ['kind', 'variants', 'sockets', 'collisionParts', 'hitParts'], path);
            resourceCheck(definition.composition === undefined, 'A model cannot also contain a composition', path);
            object(value.variants, resourceModelTiers, [...path, 'variants']);
            for (const tier of resourceModelTiers) {
                const variant = value.variants[tier],
                    p = [...path, 'variants', tier];
                resourceCheck(isRecord(variant), 'Invalid variant', p);
                if (variant.available === false) {
                    object(variant, ['available', 'reason'], p);
                    text(variant.reason, [...p, 'reason']);
                    continue;
                }
                object(variant, ['available', 'payload', 'selection', 'materials', 'skin', 'animations'], p);
                resourceCheck(variant.available === true, 'Variant availability must be explicit', p);
                resourceCheck(isRecord(variant.payload), 'Missing model payload', [...p, 'payload']);
                if (variant.payload.kind === 'native') {
                    object(variant.payload, ['kind'], [...p, 'payload']);
                    resourceCheck(tier === 'original' && definition.source.kind === 'native', 'Only Original may use a native root', [...p, 'payload']);
                } else {
                    object(variant.payload, ['kind', 'data'], [...p, 'payload']);
                    resourceCheck(variant.payload.kind === 'bytes', 'Invalid model payload', [...p, 'payload']);
                    resourceCheck(
                        tier !== 'original' || definition.source.kind !== 'native',
                        'Native Original requires the original locator, not website geometry',
                        [...p, 'payload']
                    );
                    validateResourceDataBytes(variant.payload.data, [...p, 'payload', 'data']);
                }
                selection(variant.selection, definition.reference.revision, [...p, 'selection']);
                if (variant.selection !== null)
                    resourceCheck(definition.source.kind === 'native', 'Only a native model has a native selection', [...p, 'selection']);
                list(variant.materials, [...p, 'materials']);
                variant.materials.forEach((slot, i) => {
                    const q = [...p, 'materials', i];
                    object(slot, ['slot', 'renderer', 'source', 'material'], q);
                    text(slot.slot, [...q, 'slot']);
                    node(slot.renderer, [...q, 'renderer']);
                    if (slot.source !== null) sourceObject(slot.source, [...q, 'source']);
                    reference(slot.material, [...q, 'material']);
                });
                unique(variant.materials, slot => JSON.stringify([(slot as Record<string, unknown>).renderer, (slot as Record<string, unknown>).slot]), [
                    ...p,
                    'materials'
                ]);
                if (variant.skin !== null) {
                    object(variant.skin, ['rig', 'bones', 'evidence'], [...p, 'skin']);
                    reference(variant.skin.rig, [...p, 'skin', 'rig']);
                    evidence(variant.skin.evidence, [...p, 'skin', 'evidence']);
                    list(variant.skin.bones, [...p, 'skin', 'bones']);
                    resourceCheck(variant.skin.bones.length > 0, 'Skin mapping cannot be empty', [...p, 'skin', 'bones']);
                    variant.skin.bones.forEach((bone, i) => {
                        object(bone, ['node', 'bone'], [...p, 'skin', 'bones', i]);
                        node(bone.node, [...p, 'skin', 'bones', i, 'node']);
                        text(bone.bone, [...p, 'skin', 'bones', i, 'bone']);
                    });
                    unique(variant.skin.bones, bone => String((bone as Record<string, unknown>).node), [...p, 'skin', 'bones']);
                    unique(variant.skin.bones, bone => String((bone as Record<string, unknown>).bone), [...p, 'skin', 'bones']);
                }
                list(variant.animations, [...p, 'animations']);
                variant.animations.forEach((ref, i) => reference(ref, [...p, 'animations', i]));
                resourceCheck(variant.animations.length === 0 || variant.skin !== null, 'Animated models require an explicit rig mapping', [
                    ...p,
                    'animations'
                ]);
                unique(variant.animations, ref => JSON.stringify(ref), [...p, 'animations']);
            }
            list(value.sockets, [...path, 'sockets']);
            value.sockets.forEach((socket, i) => {
                const p = [...path, 'sockets', i];
                object(socket, ['id', 'node', 'position', 'rotation'], p);
                text(socket.id, [...p, 'id']);
                node(socket.node, [...p, 'node']);
                transform({position: socket.position, rotation: socket.rotation, scale: [1, 1, 1]}, p);
            });
            unique(value.sockets, socket => String((socket as Record<string, unknown>).id), [...path, 'sockets']);
            list(value.collisionParts, [...path, 'collisionParts']);
            value.collisionParts.forEach((part, i) => {
                const p = [...path, 'collisionParts', i];
                object(part, ['id', 'node', 'shape', 'local'], p);
                text(part.id, [...p, 'id']);
                node(part.node, [...p, 'node']);
                reference(part.shape, [...p, 'shape']);
                transform(part.local, [...p, 'local']);
            });
            unique(value.collisionParts, part => String((part as Record<string, unknown>).id), [...path, 'collisionParts']);
            const collisions = new Set(value.collisionParts.map(part => String((part as Record<string, unknown>).id)));
            list(value.hitParts, [...path, 'hitParts']);
            value.hitParts.forEach((part, i) => {
                const p = [...path, 'hitParts', i];
                object(part, ['id', 'node', 'collisionPart'], p);
                text(part.id, [...p, 'id']);
                node(part.node, [...p, 'node']);
                resourceCheck(typeof part.collisionPart === 'string' && collisions.has(part.collisionPart), 'Missing collision part', [...p, 'collisionPart']);
            });
            unique(value.hitParts, part => String((part as Record<string, unknown>).id), [...path, 'hitParts']);
            break;
        }
        case 'material':
            object(value, ['kind', 'workflow', 'baseColor', 'metallic', 'roughness', 'emissive', 'alphaMode', 'alphaCutoff', 'doubleSided', 'textures'], path);
            resourceCheck(value.workflow === 'metallic-roughness' && typeof value.doubleSided === 'boolean', 'Invalid PBR workflow', path);
            vector(value.baseColor, 4, [...path, 'baseColor'], 0, 1);
            vector(value.emissive, 3, [...path, 'emissive'], 0);
            for (const field of ['metallic', 'roughness', 'alphaCutoff']) finite(value[field], [...path, field], 0, 1);
            choice(value.alphaMode, ['opaque', 'mask', 'blend'], [...path, 'alphaMode']);
            list(value.textures, [...path, 'textures']);
            value.textures.forEach((binding, i) => {
                const p = [...path, 'textures', i];
                object(binding, ['channel', 'texture', 'colorSpace', 'uv', 'sampler'], p);
                choice(binding.channel, ['baseColor', 'metallicRoughness', 'normal', 'occlusion', 'emissive'], [...p, 'channel']);
                choice(binding.colorSpace, [binding.channel === 'baseColor' || binding.channel === 'emissive' ? 'srgb' : 'linear'], [...p, 'colorSpace']);
                reference(binding.texture, [...p, 'texture']);
                integer(binding.uv, [...p, 'uv']);
                object(binding.sampler, ['wrapS', 'wrapT', 'min', 'mag'], [...p, 'sampler']);
                for (const wrap of ['wrapS', 'wrapT']) choice(binding.sampler[wrap], ['repeat', 'clamp', 'mirror'], [...p, 'sampler', wrap]);
                for (const filter of ['min', 'mag']) choice(binding.sampler[filter], ['nearest', 'linear'], [...p, 'sampler', filter]);
            });
            unique(value.textures, binding => String((binding as Record<string, unknown>).channel), [...path, 'textures']);
            break;
        case 'texture':
            object(value, ['kind', 'data', 'mime', 'width', 'height'], path);
            validateResourceDataBytes(value.data, [...path, 'data']);
            choice(value.mime, ['image/png', 'image/jpeg', 'image/ktx2'], [...path, 'mime']);
            integer(value.width, [...path, 'width'], 1);
            integer(value.height, [...path, 'height'], 1);
            break;
        case 'rig': {
            object(value, ['kind', 'bones'], path);
            list(value.bones, [...path, 'bones']);
            resourceCheck(value.bones.length > 0, 'Rig has no bones', path);
            const parents = new Map<string, string | null>();
            value.bones.forEach((bone, i) => {
                const p = [...path, 'bones', i];
                object(bone, ['id', 'parent', 'rest', 'inverseBindMatrix'], p);
                text(bone.id, [...p, 'id']);
                if (bone.parent !== null) text(bone.parent, [...p, 'parent']);
                resourceCheck(!parents.has(bone.id), 'Duplicate bone', [...p, 'id']);
                parents.set(bone.id, bone.parent as string | null);
                transform(bone.rest, [...p, 'rest']);
                vector(bone.inverseBindMatrix, 16, [...p, 'inverseBindMatrix']);
                const matrix = bone.inverseBindMatrix as number[];
                const determinant = matrixDeterminant(matrix);
                resourceCheck(Number.isFinite(determinant) && determinant !== 0, 'Inverse bind matrix must be invertible', [...p, 'inverseBindMatrix']);
                resourceCheck(matrix[3] === 0 && matrix[7] === 0 && matrix[11] === 0 && matrix[15] === 1, 'Bind matrix must be affine, column-major', [
                    ...p,
                    'inverseBindMatrix'
                ]);
            });
            const done = new Set<string>();
            for (const id of parents.keys()) {
                const visiting = new Set<string>();
                let cursor: string | null = id;
                while (cursor !== null && !done.has(cursor)) {
                    resourceCheck(parents.has(cursor) && !visiting.has(cursor), 'Missing bone parent or rig cycle', [...path, 'bones']);
                    visiting.add(cursor);
                    cursor = parents.get(cursor)!;
                }
                visiting.forEach(bone => done.add(bone));
            }
            break;
        }
        case 'animation':
            object(value, ['kind', 'rig', 'data', 'duration', 'tracks'], path);
            reference(value.rig, [...path, 'rig']);
            validateResourceDataBytes(value.data, [...path, 'data']);
            finite(value.duration, [...path, 'duration'], 0);
            list(value.tracks, [...path, 'tracks']);
            resourceCheck(value.tracks.length > 0, 'Animation has no tracks', [...path, 'tracks']);
            value.tracks.forEach((track, i) => {
                object(track, ['bone', 'property'], [...path, 'tracks', i]);
                text(track.bone, [...path, 'tracks', i, 'bone']);
                choice(track.property, ['translation', 'rotation', 'scale'], [...path, 'tracks', i, 'property']);
            });
            unique(value.tracks, track => JSON.stringify([(track as Record<string, unknown>).bone, (track as Record<string, unknown>).property]), [
                ...path,
                'tracks'
            ]);
            break;
        case 'collision':
            switch (value.shape) {
                case 'box':
                    object(value, ['kind', 'shape', 'size'], path);
                    vector(value.size, 3, [...path, 'size']);
                    resourceCheck(
                        (value.size as number[]).every(number => number > 0),
                        'Box dimensions must be positive',
                        [...path, 'size']
                    );
                    break;
                case 'sphere':
                    object(value, ['kind', 'shape', 'radius'], path);
                    finite(value.radius, [...path, 'radius'], Number.MIN_VALUE);
                    break;
                case 'capsule':
                    object(value, ['kind', 'shape', 'radius', 'height', 'axis'], path);
                    finite(value.radius, [...path, 'radius'], Number.MIN_VALUE);
                    finite(value.height, [...path, 'height'], value.radius * 2);
                    choice(value.axis, ['x', 'y', 'z'], [...path, 'axis']);
                    break;
                case 'mesh':
                    object(value, ['kind', 'shape', 'data', 'convex'], path);
                    validateResourceDataBytes(value.data, [...path, 'data']);
                    resourceCheck(typeof value.convex === 'boolean', 'Convex must be explicit', [...path, 'convex']);
                    break;
                default:
                    resourceCheck(false, 'Unknown collision shape', [...path, 'shape']);
            }
            break;
        case 'audio':
            object(value, ['kind', 'data', 'codec', 'sampleRate', 'channels'], path);
            validateResourceDataBytes(value.data, [...path, 'data']);
            choice(value.codec, ['wav', 'flac', 'ogg'], [...path, 'codec']);
            integer(value.sampleRate, [...path, 'sampleRate'], 1);
            integer(value.channels, [...path, 'channels'], 1);
            break;
        default:
            resourceCheck(false, 'Unknown resource description kind', [...path, 'kind']);
    }
    if (value.kind !== 'composition') resourceCheck(definition.composition === undefined, 'Only composition descriptions contain instances', path);
}

export function validateOfflineResourceDefinition(value: unknown): asserts value is OfflineResourceDefinition {
    resourceValidation([], () => assertForgeJson(value, 'resource'));
    resourceCheck(isRecord(value), 'Expected a resource definition');
    const {locator, description, ...base} = value;
    resourceCheck(value.schemaVersion === formatVersion, 'Unsupported offline resource schema', ['schemaVersion']);
    resourceValidation([], () => validateResourceDefinition(base));
    if (locator !== null) {
        validateNativeResourceLocator(locator);
        resourceCheck((base.source as {kind: string}).kind === 'native', 'Only native sources have a locator', ['locator']);
    }
    if (String((base.reference as {id: string}).id).startsWith('forge.native.asset:')) {
        resourceCheck(locator !== null && /^forge\.native\.asset:[a-f0-9]{64}$/.test((base.reference as {id: string}).id), 'Invalid derived native identity', [
            'reference',
            'id'
        ]);
    }
    validateDescription(value as unknown as OfflineResourceDefinition);
}

/** New reserved identities are derived; existing legal IDs are frozen, never rewritten. */
export async function verifyOfflineResourceDefinition(input: unknown): Promise<OfflineResourceDefinition> {
    validateOfflineResourceDefinition(input);
    const value = structuredClone(input);
    if (
        value.reference.id.startsWith('forge.native.asset:') &&
        value.locator !== null &&
        value.reference.id !== (await deriveNativeResourceId(value.locator))
    ) {
        throw new ResourceRejection('resource-locator-conflict', 'Derived ID does not match the complete locator', ['locator'], value.reference);
    }
    if (value.source.kind === 'author' && value.reference.revision !== (await hashAuthoredOfflineResourceDefinition(value))) {
        throw new ResourceRejection(
            'resource-definition-conflict',
            'Authored content does not match its locked revision',
            ['reference', 'revision'],
            value.reference
        );
    }
    return value;
}

/** Canonical authored-content revision excludes only its two self-referential digest fields.
 * Native revisions still lock evidence content and package revisions still lock archives. */
export async function hashAuthoredOfflineResourceDefinition(value: OfflineResourceDefinition): Promise<string> {
    resourceCheck(value.source.kind === 'author', 'Expected an authored source', ['source']);
    const {revision: _revision, ...reference} = value.reference;
    const {contentSha256: _contentSha256, ...source} = value.source;
    return hashResourceContent({...value, reference, source});
}
