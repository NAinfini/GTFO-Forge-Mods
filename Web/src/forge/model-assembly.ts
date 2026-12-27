import {composeMatrix, identityMatrix, invertAffine, multiplyMatrices, transformPoint} from './affine-matrix.ts';
import type {ComposedModel, ComposedModelReference, ModelPartAppearance, NativeModelSource} from './composed-model.ts';
import {
    flattenComposedModel,
    nestedModelAppearance,
    readComposedModel,
    validateModelPartAppearance,
    validateNativeModelSource,
    verifyComposedModel
} from './composed-model.ts';
import {requireResource, validateResourceReference, validateResourceTransform} from './resource-schema.ts';
import {canonicalResourceJson, isRecord, isFiniteNumber} from './json.ts';
import type {ResourceReference, ResourceTransform} from './resource-contracts.ts';
import type {NativeResourceLocator} from './resource-locator.ts';
import {deriveNativeResourceId, resourceScalarText, validateNativeResourceLocator} from './resource-locator.ts';
import type {ResourceNativeSelection} from './resource-offline-contracts.ts';
import {importedModelIdPattern} from './imported-model.ts';
import type {NativeModelBinding} from './native-model-binding.ts';
import type {ModelLibraryPart} from './model-parts-library.ts';
import {gearPartComponentNames} from './equipment/gear-part-transforms.ts';
import {enemySkinMapping, type EnemySkinBone, type EnemySkinBonePair} from './enemy/enemy-skin-mapping.ts';
import {enemyHostNearest, enemyHostPlacement} from './enemy/enemy-host-frame.ts';
import {readHitMesh, type ModelHitMesh} from './model-hit-mesh.ts';
import {readEnemySkinBinding, type EnemySkinBinding} from './enemy/enemy-skin-link.ts';
import type {ResourceDefinitionExport} from './resource-definition-export.ts';
import {exportModelResourceDefinitions} from './resource-model-export.ts';
import {validateOfflineResourceDefinition} from './resource-offline-schema.ts';
import {assertResourceRuntimeBlockersCleared, compileResourceAssembly} from './resource-offline-composition.ts';
import {resourceCheck} from './resource-offline-errors.ts';

type WeaponModelHost = {kind: 'weapon'; part: string; childPath: string[]; childIndices?: number[]};
export type EnemyModelHost = {kind: 'enemy'; childPath: string[]; childIndices?: number[]};
type RoomModelHost = {kind: 'room'};
type MapModelHost = {kind: 'map'};
export type ModelAssemblyHost = WeaponModelHost | EnemyModelHost | RoomModelHost | MapModelHost;
export type ModelAssemblyDomain = ModelAssemblyHost['kind'];
export type ModelAttachmentSource = NativeModelSource | {kind: 'composed'; reference: ComposedModelReference; snapshot: ComposedModel};
export interface ModelAttachment<H extends ModelAssemblyHost = ModelAssemblyHost> {
    id: string;
    host: H;
    source: ModelAttachmentSource;
    transform: ResourceTransform;
    /** Colour, glow and opacity of this placement; each field overrides the same field of the model's own parts. Absent fields inherit the model's look. */
    appearance?: ModelPartAppearance;
    /** The original part of the host this placement stands in for: the host stops drawing that part (each domain's
     *  runtime decides what else it stops, an enemy part also stops taking hits). Ids come from {@link MODEL_REPLACEABLE_PARTS}. */
    replaces?: string;
}
/**
 * The hit role of one enemy placement: the whole placement is one damage part. `health` null keeps the vanilla limb
 * health of the part it sits on; `multiplier` null keeps the vanilla weakspot or armor multiplier (a normal part has none).
 * `crackAt` lists the remaining-health percentages (strictly decreasing, inside 0-100, at most four) where the part cracks.
 */
export interface EnemyModelHit {
    type: 'armor' | 'weakpoint' | 'normal';
    health: number | null;
    breakable: boolean;
    multiplier: number | null;
    crackAt: number[];
}
/** Technical bound: the crack shader has four stages, and the game's model contract refuses more (MaximumCrackStages in Mods/ForgeEngine/GameBindings/NativeModelContracts.cs). */
export const maximumCrackStages = 4;
/** What a visible placement without an authored hit role is: a normal part on the vanilla values of the part it sits on. */
export const defaultEnemyModelHit = (): EnemyModelHit => ({type: 'normal', health: null, breakable: false, multiplier: null, crackAt: []});
/** Every placement takes hits, whatever it looks like: how it is drawn never decides whether it is hit. A deforming skin
 *  is drawn on the enemy's own bones, so the enemy's own limbs take its hits and it adds none. A skinned imported model (skin) rides
 *  its own bones and takes hits on them, one piece per bone link. */
export const enemyAttachmentHittable = (row: Pick<EnemyModelAttachment, 'deform' | 'skin'>) => enemyAttachmentLimbs(row) > 0;
/** How many native hit limbs the placement adds, in authored order: none for a deforming skin, one per hit piece for a skinned model, else one. */
export const enemyAttachmentLimbs = (row: Pick<EnemyModelAttachment, 'deform' | 'skin'>) =>
    row.deform ? 0 : row.skin ? row.skin.links.filter(link => link.hitMesh).length : 1;
/** Vanilla enemy parts a placement can replace: the parts with their own native hit limb. */
export const ENEMY_REPLACEABLE_PARTS = [
    'head',
    'neck',
    'torso',
    'leftArm',
    'rightArm',
    'leftLeg',
    'rightLeg',
    'tumor1',
    'tumor2',
    'tumor3',
    'tumor4',
    'tumor5',
    'tumor6',
    'tumor7',
    'tumor8'
] as const;
export type EnemyReplaceablePart = (typeof ENEMY_REPLACEABLE_PARTS)[number];
/** Weapon parts a placement can replace: one native part slot (GearPartSlot), or BaseItem, the whole gun (every part; ForgeVisual GunMount holds it). */
export const WEAPON_REPLACEABLE_PARTS: readonly string[] = ['BaseItem', ...gearPartComponentNames];
/** The original parts a placement may replace, per host domain; a domain not listed takes no `replaces`. A workshop
 *  adds its own part ids here and its runtime hides the named part (ForgeEnemy: the part is taken out, not drawn, no shadow, no hit;
 *  ForgeWeapon: the part is not drawn). */
export const MODEL_REPLACEABLE_PARTS: Partial<Record<ModelAssemblyDomain, readonly string[]>> = {
    enemy: ENEMY_REPLACEABLE_PARTS,
    weapon: WEAPON_REPLACEABLE_PARTS
};
const replaceable = (domain: ModelAssemblyDomain) => !!MODEL_REPLACEABLE_PARTS[domain];
export type WeaponModelAttachment = ModelAttachment<WeaponModelHost>;
/**
 * `deform` (enemy placements only): the placement is a whole vanilla enemy model whose skinned meshes follow the host
 * enemy's own bones instead of riding one bone rigidly. Only offered where enemy-skin-mapping.ts has a verified
 * mapping between the two skeletons; the authored transform stays the rest-pose placement on the whole enemy.
 */
/**
 * Every placement but a deforming skin is a hit part (`hit` null is a normal part on vanilla values). `hitMesh` is the
 * model's own surface, simplified (model-hit-mesh.ts), required on every hit part. `replaces` names the vanilla part
 * this placement stands in for: that part is taken out (not drawn, no shadow, no hit).
 */
/** skin (enemy placements only): the placement is one skinned imported model on the whole enemy, its bones copying the enemy's humanoid
 *  bones (enemy-skin-link.ts); its hit pieces travel per bone link, so it carries no hitMesh of its own. */
export type EnemyModelAttachment = ModelAttachment<EnemyModelHost> & {
    hit: EnemyModelHit | null;
    deform?: true;
    hitMesh?: ModelHitMesh;
    replaces?: EnemyReplaceablePart;
    skin?: EnemySkinBinding;
};
/** `collision` (room placements only): players stand on and against the model and enemy navigation includes it, from the
 *  model's own colliders or, where a part has none, from its own mesh (`NativeModelRuntime`); an imported part only from the collision shapes
 *  it carries (`COL_` nodes, `ImportedModelDescriptor.collision`). */
export type RoomModelAttachment = ModelAttachment<RoomModelHost> & {collision?: 'native'};
export type MapModelAttachment = ModelAttachment<MapModelHost>;

interface CompiledModelPart {
    authorPath: string[];
    resource: ResourceReference;
    locator: NativeResourceLocator;
    selection: ResourceNativeSelection | null;
    /** Three.js column-major matrix, retained as the pre-resolved consistency value. */
    matrix: number[];
    /** Exact authored parent chain. Runtime builds this chain instead of decomposing a matrix with shear. */
    transforms: ResourceTransform[];
    /** Effective colour, glow and opacity of this leaf; absent keeps the vanilla look. Every domain applies it the same way. */
    appearance?: ModelPartAppearance;
}
/** A leaf that is a player-imported glb: its identity only. The descriptor and its mesh and texture files travel as sidecars of the package (`imported-model.ts`). */
interface CompiledImportedPart {
    authorPath: string[];
    resource: ResourceReference;
    matrix: number[];
    transforms: ResourceTransform[];
    appearance?: ModelPartAppearance;
}
/** `hit` exists on enemy placements only: one hit role for the whole placement, not one per leaf. `importedParts` is written only when the assembly has some. */
/** `deform` carries the verified bone pairs the game rebinds the placement's skinned meshes with (enemy placements only). */
/** An enemy hit part carries `hit` and `hitMesh`; a deforming skin carries `hit` null and no mesh. */
interface CompiledModelAssembly<H extends ModelAssemblyHost = ModelAssemblyHost> {
    id: string;
    host: H;
    parts: CompiledModelPart[];
    importedParts?: CompiledImportedPart[];
    hit?: EnemyModelHit | null;
    hitMesh?: ModelHitMesh;
    replaces?: string;
    deform?: {bones: EnemySkinBonePair[]};
    skin?: EnemySkinBinding;
}
export interface CompiledModelContent extends ResourceDefinitionExport {
    modelAssemblies: CompiledModelAssembly[];
    nativeBindings: NativeModelBinding[];
}
export type NativeModelBindingResolver = (source: NativeModelSource) => NativeModelBinding | null;

const maximumAssemblies = 256,
    maximumParts = 4096,
    maximumPath = 64;
const referenceKey = (reference: ResourceReference) => canonicalResourceJson(reference);
const idText = (value: unknown): value is string => resourceScalarText(value);
const finiteSingle = (value: unknown): value is number => isFiniteNumber(value) && Number.isFinite(Math.fround(value));
function exact(value: unknown, fields: readonly string[], optional: readonly string[] = []): asserts value is Record<string, unknown> {
    requireResource(
        isRecord(value) &&
            fields.every(field => Object.hasOwn(value, field)) &&
            Object.keys(value).every(field => fields.includes(field) || optional.includes(field)),
        'model-assembly-shape'
    );
}
function readPath(value: unknown, indices: unknown): {childPath: string[]; childIndices?: number[]} {
    requireResource(Array.isArray(value) && value.every(idText), 'model-host-path');
    const childPath = [...value];
    if (indices === undefined) return {childPath};
    requireResource(
        Array.isArray(indices) &&
            indices.length === childPath.length &&
            indices.every(index => Number.isSafeInteger(index) && index >= 0 && index <= 2147483647),
        'model-host-indices'
    );
    return {childPath, childIndices: [...indices]};
}
function readHost(value: unknown, domain: ModelAssemblyDomain): ModelAssemblyHost {
    if (domain === 'weapon') {
        exact(value, ['kind', 'part', 'childPath'], ['childIndices']);
        requireResource(value.kind === 'weapon' && idText(value.part), 'model-host');
        return {kind: 'weapon', part: value.part, ...readPath(value.childPath, value.childIndices)};
    }
    if (domain === 'room' || domain === 'map') {
        exact(value, ['kind']);
        requireResource(value.kind === domain, 'model-host');
        return {kind: domain};
    }
    exact(value, ['kind', 'childPath'], ['childIndices']);
    requireResource(value.kind === 'enemy', 'model-host');
    return {kind: 'enemy', ...readPath(value.childPath, value.childIndices)};
}
function readHit(value: unknown): EnemyModelHit | null {
    if (value === null) return null;
    exact(value, ['type', 'health', 'breakable', 'multiplier', 'crackAt']);
    requireResource(value.type === 'armor' || value.type === 'weakpoint' || value.type === 'normal', 'model-hit-type');
    requireResource(value.health === null || (finiteSingle(value.health) && value.health > 0), 'model-hit-health');
    requireResource(typeof value.breakable === 'boolean', 'model-hit-breakable');
    requireResource(value.multiplier === null || (value.type !== 'normal' && finiteSingle(value.multiplier) && value.multiplier >= 0), 'model-hit-multiplier');
    requireResource(
        Array.isArray(value.crackAt) &&
            value.crackAt.length <= maximumCrackStages &&
            value.crackAt.every((stage, index, all) => finiteSingle(stage) && stage > 0 && stage < 100 && (index === 0 || stage < all[index - 1])),
        'model-hit-crack'
    );
    return {type: value.type, health: value.health, breakable: value.breakable, multiplier: value.multiplier, crackAt: [...value.crackAt]};
}
function readReplaces(value: unknown, domain: ModelAssemblyDomain): {replaces?: string} {
    if (value === undefined) return {};
    requireResource((MODEL_REPLACEABLE_PARTS[domain] as readonly unknown[] | undefined)?.includes(value), 'model-replace-unknown-part');
    return {replaces: value as string};
}
function readSource(value: unknown): ModelAttachmentSource {
    requireResource(isRecord(value), 'model-source');
    if (value.kind === 'native') {
        validateNativeModelSource(value);
        return structuredClone(value);
    }
    exact(value, ['kind', 'reference', 'snapshot']);
    requireResource(value.kind === 'composed', 'model-source');
    validateResourceReference(value.reference);
    const snapshot = readComposedModel(value.snapshot);
    requireResource(referenceKey(value.reference) === referenceKey(snapshot.reference), 'model-snapshot-reference');
    return {kind: 'composed', reference: structuredClone(value.reference), snapshot};
}

/** Read the persisted editor shape. It has one path for native and composed parts in every host editor. */
export function readModelAttachments(value: unknown, domain: 'weapon'): WeaponModelAttachment[];
export function readModelAttachments(value: unknown, domain: 'enemy'): EnemyModelAttachment[];
export function readModelAttachments(value: unknown, domain: 'room'): RoomModelAttachment[];
export function readModelAttachments(value: unknown, domain: 'map'): MapModelAttachment[];
export function readModelAttachments(value: unknown, domain: ModelAssemblyDomain): ModelAttachment[];
export function readModelAttachments(value: unknown, domain: ModelAssemblyDomain): ModelAttachment[] {
    requireResource(Array.isArray(value) && value.length <= maximumAssemblies, 'model-assembly-budget');
    const ids = new Set<string>();
    return value.map(row => {
        exact(
            row,
            ['id', 'host', 'source', 'transform', ...(domain === 'enemy' ? ['hit'] : [])],
            [
                'appearance',
                ...(replaceable(domain) ? ['replaces'] : []),
                ...(domain === 'enemy' ? ['deform', 'hitMesh', 'skin'] : []),
                ...(domain === 'room' ? ['collision'] : [])
            ]
        );
        requireResource(row.collision === undefined || row.collision === 'native', 'model-collision');
        requireResource(row.deform === undefined || row.deform === true, 'model-deform');
        requireResource(row.skin === undefined || (row.deform === undefined && row.hitMesh === undefined), 'model-skin-shape');
        requireResource(idText(row.id) && !ids.has(row.id), 'model-attachment-id');
        ids.add(row.id);
        validateResourceTransform(row.transform);
        requireResource([...row.transform.position, ...row.transform.rotation, ...row.transform.scale].every(finiteSingle), 'model-transform-number');
        if (row.appearance !== undefined) validateModelPartAppearance(row.appearance);
        const common = {
            id: row.id,
            host: readHost(row.host, domain),
            source: readSource(row.source),
            transform: structuredClone(row.transform),
            ...(row.appearance !== undefined ? {appearance: structuredClone(row.appearance)} : {}),
            ...readReplaces(row.replaces, domain)
        };
        if (domain === 'room' && row.collision === 'native') return {...common, collision: 'native' as const};
        if (domain !== 'enemy') return common;
        return {
            ...common,
            host: common.host as EnemyModelHost,
            hit: readHit(row.hit),
            ...(row.deform ? {deform: true as const} : {}),
            ...(row.hitMesh !== undefined ? {hitMesh: readHitMesh(row.hitMesh)} : {}),
            ...(row.skin !== undefined ? {skin: readEnemySkinBinding(row.skin)} : {})
        };
    });
}

function matrixFor(transforms: readonly ResourceTransform[]): number[] {
    let matrix = identityMatrix();
    for (const local of transforms) matrix = multiplyMatrices(matrix, composeMatrix(local.position, local.rotation, local.scale));
    requireResource(matrix.every(finiteSingle), 'model-matrix-number');
    return matrix;
}
/** The game reads a leaf's path as placement id, then model identity and part id pairs. */
function checkAuthorPath(path: readonly string[]): void {
    requireResource(
        path.length % 2 === 1 &&
            path.every((segment, index) => idText(segment) && (index % 2 === 0 || (segment.startsWith('model:') && segment.includes('@')))),
        'model-author-path'
    );
}
function validateBinding(value: unknown, resource?: ResourceReference): asserts value is NativeModelBinding {
    exact(value, ['resource', 'shard', 'gameBuild']);
    validateResourceReference(value.resource);
    requireResource(!resource || referenceKey(value.resource) === referenceKey(resource), 'model-binding-resource');
    requireResource(idText(value.shard) && idText(value.gameBuild), 'model-binding-evidence');
}
const defaultBindings = async () => {
    const {listModelLibraryParts, loadNativeModelParts} = await import('./model-parts-library.ts');
    await loadNativeModelParts();
    const bindings = new Map<string, NativeModelBinding>();
    for (const part of listModelLibraryParts()) {
        if (!part.runtimeReady || !part.runtimeBinding) continue;
        validateBinding(part.runtimeBinding, part.source.resource);
        const key = canonicalResourceJson(part.source),
            prior = bindings.get(key);
        requireResource(!prior || canonicalResourceJson(prior) === canonicalResourceJson(part.runtimeBinding), 'model-binding-conflict');
        bindings.set(key, part.runtimeBinding);
    }
    return bindings;
};
const defaultResolver = async (): Promise<NativeModelBindingResolver> => {
    const bindings = await defaultBindings();
    return source => bindings.get(canonicalResourceJson(source)) ?? null;
};

/** Flatten composed lists and admit only native models that have a spawn entry. Imported models are admitted in every workshop: each export writes their
 *  sidecar files (`importedParts`) through `importedModelUseFiles`. A caller whose export ships no such files (carry items) passes `importedPartsAllowed` false. */
/** `enemySkeleton` is the host enemy's own model file: a placement marked `deform` takes its bone pairs from the one
 *  verified mapping between that skeleton and its own, and is refused when there is none (never placed rigidly instead). */
export async function compileModelAttachments(
    input: unknown,
    domain: ModelAssemblyDomain,
    resolveBinding?: NativeModelBindingResolver,
    importedPartsAllowed = true,
    enemySkeleton?: string,
    enemyHost?: {frame: (host: EnemyModelHost) => ResourceTransform[] | null; note: (note: EnemyHostNote) => void}
): Promise<CompiledModelContent> {
    const attachments = readModelAttachments(input, domain),
        modelAssemblies: CompiledModelAssembly[] = [],
        bindings = new Map<string, NativeModelBinding>(),
        // The placements as the resource definitions root them: the transform each one ends with below its host.
        rooted: ModelAttachment[] = [];
    let bindingFor = resolveBinding,
        totalParts = 0;
    for (const attachment of attachments) {
        const deform =
            domain === 'enemy' && (attachment as EnemyModelAttachment).deform
                ? {bones: deformBones(attachment as EnemyModelAttachment, enemySkeleton)}
                : undefined;
        // A placement on an enemy bone is authored below the preview's joint; the frame is what stands between the game's bone and that joint.
        const hostFrame = enemyHost && attachment.host.kind === 'enemy' && attachment.host.childPath.length ? enemyHost.frame(attachment.host) : [],
            frame = hostFrame ?? [],
            placed = enemyHostPlacement(frame, attachment.transform),
            // A native part is one position, turn and scale below its resource root (the readback of assertCompiledModelResources);
            // under a frame of several steps it takes the nearest one. An imported part carries the whole chain.
            root = placed.length === 1 ? placed[0]! : enemyHostNearest(frame, attachment.transform);
        rooted.push({...attachment, transform: root});
        let parts: CompiledModelPart[],
            importedParts: CompiledImportedPart[] = [];
        if (attachment.source.kind === 'native') {
            requireResource(attachment.source.resource.id === (await deriveNativeResourceId(attachment.source.locator)), 'model-native-identity');
            parts = [
                {
                    authorPath: [attachment.id],
                    resource: structuredClone(attachment.source.resource),
                    locator: structuredClone(attachment.source.locator),
                    selection: structuredClone(attachment.source.selection),
                    transforms: [structuredClone(root)],
                    matrix: matrixFor([root]),
                    ...(attachment.appearance ? {appearance: structuredClone(attachment.appearance)} : {})
                }
            ];
        } else {
            const snapshot = await verifyComposedModel(attachment.source.snapshot),
                flat = flattenComposedModel(snapshot);
            requireResource(!flat.roomParts.length, 'model-room-part-unverified: ' + flat.roomParts[0]?.locator.selection.childPath.at(-1));
            requireResource(importedPartsAllowed || !flat.importedParts.length, 'model-imported-unsupported');
            importedParts = flat.importedParts.map(part => {
                const transforms = structuredClone([...placed, ...part.transforms]),
                    appearance = nestedModelAppearance(attachment.appearance, part.appearance);
                return {
                    authorPath: [attachment.id, ...part.authorPath],
                    resource: structuredClone(part.resource),
                    transforms,
                    matrix: matrixFor(transforms),
                    ...(appearance ? {appearance} : {})
                };
            });
            parts = flat.parts.map(part => {
                const transforms = structuredClone([root, ...part.transforms]);
                // Each field written on the placement covers the same field of every part.
                const appearance = nestedModelAppearance(attachment.appearance, part.appearance);
                return {
                    authorPath: [attachment.id, ...part.authorPath],
                    resource: structuredClone(part.resource),
                    locator: structuredClone(part.locator),
                    selection: structuredClone(part.selection),
                    transforms,
                    matrix: matrixFor(transforms),
                    ...(appearance ? {appearance} : {})
                };
            });
        }
        requireResource(parts.length + importedParts.length > 0, 'model-assembly-empty');
        if (enemyHost && domain === 'enemy') {
            const note = enemyHostNote(attachment as EnemyModelAttachment, hostFrame, parts.length > 0);
            if (note) enemyHost.note(note);
        }
        const skin = domain === 'enemy' ? (attachment as EnemyModelAttachment).skin : undefined;
        requireResource(
            !skin || (!parts.length && importedParts.length === 1 && (attachment.host as EnemyModelHost).childPath.length === 0),
            'model-skin-shape'
        );
        totalParts += parts.length + importedParts.length;
        requireResource(
            totalParts <= maximumParts &&
                [...parts, ...importedParts].every(part => part.authorPath.length <= maximumPath && part.transforms.length <= maximumPath),
            'model-assembly-budget'
        );
        for (const part of parts) {
            bindingFor ??= await defaultResolver();
            const source: NativeModelSource = {kind: 'native', resource: part.resource, locator: part.locator, selection: part.selection};
            const binding = bindingFor?.(source);
            requireResource(binding, 'model-native-unverified: ' + part.locator.resourceName);
            validateBinding(binding, part.resource);
            const key = referenceKey(part.resource),
                prior = bindings.get(key);
            requireResource(!prior || canonicalResourceJson(prior) === canonicalResourceJson(binding), 'model-binding-conflict');
            bindings.set(key, structuredClone(binding));
        }
        modelAssemblies.push({
            id: attachment.id,
            host: structuredClone(attachment.host),
            parts,
            ...(importedParts.length ? {importedParts} : {}),
            ...readReplaces(attachment.replaces, domain),
            ...(domain === 'enemy' ? enemyHitRole(attachment as EnemyModelAttachment, frame) : {}),
            ...(deform ? {deform} : {}),
            ...(skin ? {skin: structuredClone(skin)} : {})
        });
    }
    return {
        modelAssemblies,
        nativeBindings: [...bindings.values()].sort((a, b) => referenceKey(a.resource).localeCompare(referenceKey(b.resource))),
        ...(await exportModelResourceDefinitions(rooted, domain))
    };
}

/** What the export says, without refusing, about where a placement on an enemy bone lands in the game. */
export type EnemyHostNote =
    /** Its native parts stand at the nearest single transform; `deviationMillimetres` is the farthest any vertex of its hit mesh moves
     *  from the exact place, in the bone's own frame. */
    | {code: 'model-enemy-host-approximate'; attachment: string; bone: string; deviationMillimetres: number}
    /** The bone table has no frame for the bone: the placement goes below the game's bone as authored below the preview's joint. */
    | {code: 'model-enemy-host-unconverted'; attachment: string; bone: string};
/** The note for one placement: `frame` is its host frame (null: none known), `native` whether it has native parts. The export and
 *  the editor's hint both read it here. */
export function enemyHostNote(attachment: EnemyModelAttachment, frame: readonly ResourceTransform[] | null, native: boolean): EnemyHostNote | null {
    const bone = attachment.host.childPath.join('/');
    if (!frame) return {code: 'model-enemy-host-unconverted', attachment: attachment.id, bone};
    if (frame.length < 2 || !native) return null;
    const exact = matrixFor(frame),
        own = invertAffine(matrixFor([attachment.transform])),
        // Hit mesh vertex (below the preview joint) → the part's own frame → below the bone through the nearest transform.
        near = own ? multiplyMatrices(matrixFor([enemyHostNearest(frame, attachment.transform)]), own) : exact,
        positions = attachment.hitMesh?.positions ?? [];
    let worst = 0;
    for (let at = 0; at < positions.length; at += 3) {
        // The hit mesh is in millimetres, the transforms in metres.
        const point = [positions[at]! / 1000, positions[at + 1]! / 1000, positions[at + 2]! / 1000],
            a = transformPoint(exact, point),
            b = transformPoint(near, point);
        worst = Math.max(worst, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]));
    }
    return {code: 'model-enemy-host-approximate', attachment: attachment.id, bone, deviationMillimetres: Math.round(worst * 10000) / 10};
}

/** Every placement takes hits through its own simplified mesh, drawn or not; a deforming skin adds none; a skinned model's pieces ride its links. */
function enemyHitRole(attachment: EnemyModelAttachment, frame: readonly ResourceTransform[]): Pick<CompiledModelAssembly, 'hit' | 'hitMesh'> {
    if (attachment.deform) return {hit: null};
    if (attachment.skin) {
        requireResource(
            attachment.skin.links.some(link => link.hitMesh),
            'enemy-hit-mesh-missing: ' + attachment.id
        );
        // Its pieces are regions of one drawn model: they neither break nor crack.
        const hit = structuredClone(attachment.hit ?? defaultEnemyModelHit());
        requireResource(!hit.breakable && !hit.crackAt.length, 'model-skin-hit: ' + attachment.id);
        return {hit};
    }
    requireResource(attachment.hitMesh, 'enemy-hit-mesh-missing: ' + attachment.id);
    // The hit mesh is authored in the same frame as the drawn parts (below the preview's joint) and moves to the game's bone with them.
    const matrix = matrixFor(frame),
        {positions, indices} = attachment.hitMesh,
        moved: number[] = [];
    for (let at = 0; at < positions.length; at += 3)
        moved.push(...transformPoint(matrix, [positions[at]!, positions[at + 1]!, positions[at + 2]!]).map(value => Math.round(value) || 0));
    return {hit: structuredClone(attachment.hit ?? defaultEnemyModelHit()), hitMesh: readHitMesh({positions: moved, indices})};
}
/** The verified bone pairs of a deforming placement: a whole native enemy model on the whole host enemy. */
function deformBones(attachment: EnemyModelAttachment, enemySkeleton: string | undefined): EnemySkinBonePair[] {
    const source = attachment.source;
    requireResource(source.kind === 'native' && source.selection === null && attachment.host.childPath.length === 0, 'model-deform-shape');
    const bones = enemySkeleton ? enemySkinMapping(source.locator.resourceName, enemySkeleton) : null;
    requireResource(bones, 'model-deform-unmapped: ' + source.locator.resourceName + ' -> ' + (enemySkeleton ?? '?'));
    return bones;
}
function readBone(value: unknown): EnemySkinBone {
    exact(value, ['path', 'indices']);
    requireResource(
        Array.isArray(value.path) &&
            value.path.length > 0 &&
            value.path.length <= maximumPath &&
            value.path.every(idText) &&
            Array.isArray(value.indices) &&
            value.indices.length === value.path.length &&
            value.indices.every(index => Number.isSafeInteger(index) && index >= 0),
        'model-deform-bone'
    );
    return {path: [...value.path] as string[], indices: [...value.indices] as number[]};
}
function readDeform(value: unknown): {bones: EnemySkinBonePair[]} {
    exact(value, ['bones']);
    requireResource(Array.isArray(value.bones) && value.bones.length > 0 && value.bones.length <= 256, 'model-deform-bones');
    return {
        bones: value.bones.map((pair: unknown) => {
            exact(pair, ['source', 'target']);
            return {source: readBone(pair.source), target: readBone(pair.target)};
        })
    };
}
function close(left: number, right: number): boolean {
    return Math.abs(left - right) <= 1e-5 * Math.max(1, Math.abs(left), Math.abs(right));
}
/** The pose fields every compiled leaf shares: the author path, the exact parent chain, the matrix that must follow from it, and the look. */
function readLeafPose(value: Record<string, unknown>) {
    if (value.appearance !== undefined) validateModelPartAppearance(value.appearance);
    requireResource(
        Array.isArray(value.authorPath) && value.authorPath.length > 0 && value.authorPath.length <= maximumPath && value.authorPath.every(idText),
        'model-author-path'
    );
    validateResourceReference(value.resource);
    requireResource(Array.isArray(value.transforms) && value.transforms.length > 0 && value.transforms.length <= maximumPath, 'model-transforms');
    value.transforms.forEach(transform => {
        validateResourceTransform(transform);
        requireResource([...transform.position, ...transform.rotation, ...transform.scale].every(finiteSingle), 'model-transform-number');
    });
    requireResource(Array.isArray(value.matrix) && value.matrix.length === 16 && value.matrix.every(finiteSingle), 'model-matrix');
    const expected = matrixFor(value.transforms);
    requireResource(
        value.matrix.every((number, index) => close(number, expected[index]!)),
        'model-matrix-mismatch'
    );
    return {
        authorPath: [...value.authorPath] as string[],
        resource: structuredClone(value.resource) as ResourceReference,
        matrix: [...value.matrix] as number[],
        transforms: structuredClone(value.transforms) as ResourceTransform[],
        ...(value.appearance !== undefined ? {appearance: structuredClone(value.appearance) as ModelPartAppearance} : {})
    };
}
function readCompiledPart(value: unknown): CompiledModelPart {
    exact(value, ['authorPath', 'resource', 'locator', 'selection', 'matrix', 'transforms'], ['appearance']);
    const pose = readLeafPose(value);
    validateNativeResourceLocator(value.locator);
    const source = {kind: 'native' as const, resource: pose.resource, locator: value.locator, selection: value.selection};
    validateNativeModelSource(source);
    return {...pose, locator: structuredClone(source.locator), selection: structuredClone(source.selection)};
}
function readCompiledImportedPart(value: unknown): CompiledImportedPart {
    exact(value, ['authorPath', 'resource', 'matrix', 'transforms'], ['appearance']);
    const pose = readLeafPose(value);
    requireResource(importedModelIdPattern.test(pose.resource.id), 'model-imported-identity');
    return pose;
}

/** Read native runtime metadata alongside its complete resource input. */
export function readCompiledModelAssemblies(content: unknown, domain: ModelAssemblyDomain): CompiledModelContent {
    requireResource(isRecord(content), 'model-content');
    requireResource(!Object.hasOwn(content, 'modelDependencies'), 'model-content-shape');
    const present = ['modelAssemblies', 'nativeBindings', 'resourceDefinitions', 'resourceScope', 'resourcePackages'].some(field =>
        Object.hasOwn(content, field)
    );
    const assembliesValue = present ? content.modelAssemblies : [],
        bindingsValue = present ? content.nativeBindings : [];
    const definitionsValue = present ? content.resourceDefinitions : [],
        packagesValue = present ? content.resourcePackages : [];
    const scopeValue = present ? content.resourceScope : {kind: domain === 'weapon' ? 'weapon' : 'level', roots: []};
    requireResource(
        Array.isArray(assembliesValue) &&
            assembliesValue.length <= maximumAssemblies &&
            Array.isArray(bindingsValue) &&
            bindingsValue.length <= maximumParts &&
            Array.isArray(definitionsValue) &&
            Array.isArray(packagesValue) &&
            isRecord(scopeValue) &&
            scopeValue.kind === (domain === 'weapon' ? 'weapon' : 'level') &&
            Array.isArray(scopeValue.roots),
        'model-content-shape'
    );
    definitionsValue.forEach(validateOfflineResourceDefinition);
    packagesValue.forEach((value, index) =>
        resourceCheck(
            isRecord(value) && Object.keys(value).length === 2 && typeof value.pin === 'string' && Array.isArray(value.dependencies),
            'Invalid production resource package',
            ['resourcePackages', index]
        )
    );
    const ids = new Set<string>(),
        usedResources = new Set<string>();
    let totalParts = 0;
    const modelAssemblies = assembliesValue.map(value => {
        exact(
            value,
            ['id', 'host', 'parts', ...(domain === 'enemy' ? ['hit'] : [])],
            ['importedParts', ...(replaceable(domain) ? ['replaces'] : []), ...(domain === 'enemy' ? ['deform', 'hitMesh', 'skin'] : [])]
        );
        requireResource(idText(value.id) && !ids.has(value.id), 'model-assembly-id');
        ids.add(value.id);
        requireResource(
            value.skin === undefined
                ? (value.hit === null || value.hit === undefined) === (value.hitMesh === undefined)
                : !!value.hit && value.hitMesh === undefined && value.deform === undefined,
            'model-hit-mesh'
        );
        requireResource(value.importedParts === undefined || (Array.isArray(value.importedParts) && value.importedParts.length > 0), 'model-assembly-parts');
        requireResource(Array.isArray(value.parts) && (value.parts.length > 0 || value.importedParts !== undefined), 'model-assembly-parts');
        totalParts += value.parts.length + (value.importedParts?.length ?? 0);
        requireResource(totalParts <= maximumParts, 'model-assembly-budget');
        const parts = value.parts.map(part => readCompiledPart(part));
        const importedParts = (value.importedParts ?? []).map(part => readCompiledImportedPart(part));
        const paths = new Set<string>();
        for (const part of importedParts) {
            requireResource(part.authorPath[0] === value.id, 'model-author-root');
            requireResource(!paths.has(canonicalResourceJson(part.authorPath)), 'model-author-path-duplicate');
            paths.add(canonicalResourceJson(part.authorPath));
            checkAuthorPath(part.authorPath);
        }
        for (const part of parts) {
            requireResource(part.authorPath[0] === value.id, 'model-author-root');
            usedResources.add(referenceKey(part.resource));
            requireResource(!paths.has(canonicalResourceJson(part.authorPath)), 'model-author-path-duplicate');
            paths.add(canonicalResourceJson(part.authorPath));
            checkAuthorPath(part.authorPath);
        }
        return {
            id: value.id,
            host: readHost(value.host, domain),
            parts,
            ...(importedParts.length ? {importedParts} : {}),
            ...(domain === 'enemy' ? {hit: readHit(value.hit)} : {}),
            ...(value.hitMesh !== undefined ? {hitMesh: readHitMesh(value.hitMesh)} : {}),
            ...readReplaces(value.replaces, domain),
            ...(value.deform !== undefined ? {deform: readDeform(value.deform)} : {}),
            ...(value.skin !== undefined ? {skin: readEnemySkinBinding(value.skin)} : {})
        };
    });
    const bindings = new Map<string, NativeModelBinding>();
    for (const value of bindingsValue) {
        validateBinding(value);
        const key = referenceKey(value.resource);
        requireResource(!bindings.has(key), 'model-binding-duplicate');
        bindings.set(key, structuredClone(value));
    }
    requireResource([...usedResources].every(key => bindings.has(key)) && [...bindings.keys()].every(key => usedResources.has(key)), 'model-binding-closure');
    requireResource(modelAssemblies.length > 0 || (bindings.size === 0 && definitionsValue.length === 0 && packagesValue.length === 0), 'model-empty-closure');
    return {
        modelAssemblies,
        nativeBindings: [...bindings.values()],
        resourceDefinitions: structuredClone(definitionsValue),
        resourceScope: structuredClone(scopeValue) as ResourceDefinitionExport['resourceScope'],
        resourcePackages: structuredClone(packagesValue) as ResourceDefinitionExport['resourcePackages']
    };
}

/** The same all-type closure and expansion used by the C# production reader; flat parts are checked readbacks. */
export async function assertCompiledModelResources(compiled: CompiledModelContent): Promise<void> {
    const definitions = new Map(compiled.resourceDefinitions.map(value => [referenceKey(value.reference), value]));
    requireResource(definitions.size === compiled.resourceDefinitions.length, 'resource-definition-conflict');
    const packages = new Map(compiled.resourcePackages.map(value => [value.pin, value]));
    requireResource(packages.size === compiled.resourcePackages.length, 'resource-definition-conflict');
    const flat = await compileResourceAssembly(
        compiled.resourceScope,
        reference => definitions.get(referenceKey(reference)),
        pin => packages.get(pin)
    );
    const bound = new Set(compiled.nativeBindings.map(value => referenceKey(value.resource)));
    assertResourceRuntimeBlockersCleared({
        ...flat.closure,
        blockers: flat.closure.blockers
            .map(blocker => {
                const definition = definitions.get(referenceKey(blocker.reference))!;
                const resolved =
                    definition.description.kind === 'composition' ||
                    (definition.description.kind === 'model' && definition.source.kind === 'native' && bound.has(referenceKey(definition.reference)));
                return {...blocker, reasons: blocker.reasons.filter(reason => reason !== 'native-resource-binding-unverified' || !resolved)};
            })
            .filter(blocker => blocker.reasons.length > 0)
    });
    requireResource(flat.closure.definitions.length === definitions.size && flat.closure.packagePins.length === packages.size, 'model-resource-closure');
    const roots = compiled.resourceScope.kind === 'rundown' ? [] : compiled.resourceScope.roots;
    requireResource(roots.length === compiled.modelAssemblies.length, 'model-resource-roots');
    const expected = compiled.modelAssemblies.flatMap((assembly, index) => assembly.parts.map(part => ({part, index})));
    requireResource(expected.length === flat.parts.length, 'model-resource-parts');
    flat.parts.forEach((part, index) => {
        const row = expected[index]!,
            reference = flat.resources[part.resourceIndex]!,
            trace = flat.traces[part.traceIndex]!,
            definition = definitions.get(referenceKey(reference))!;
        const variant = definition.description.kind === 'model' ? definition.description.variants.original : null;
        requireResource(
            trace.rootIndex === row.index &&
                part.tier === 'original' &&
                referenceKey(reference) === referenceKey(row.part.resource) &&
                variant?.available &&
                variant.payload.kind === 'native' &&
                (variant.selection === null || canonicalResourceJson(variant.selection) === canonicalResourceJson(row.part.selection)) &&
                canonicalResourceJson(definition.locator) === canonicalResourceJson(row.part.locator) &&
                canonicalResourceJson(trace.chain.map(step => step.instanceId)) === canonicalResourceJson(row.part.authorPath.filter((_, i) => i % 2 === 0)) &&
                trace.chain.every((step, i) => i === 0 || step.definition.id === `forge.model:${row.part.authorPath[i * 2 - 1]}`) &&
                part.matrix.every((value, i) => close(value, row.part.matrix[i]!)),
            'model-resource-readback'
        );
    });
}

/** Catalog admission is deliberately async because native identity is a SHA-256 of the exact locator. */
export async function assertCompiledModelCatalog(content: unknown, domain: ModelAssemblyDomain): Promise<CompiledModelContent> {
    const compiled = readCompiledModelAssemblies(content, domain);
    await assertCompiledModelResources(compiled);
    if (!compiled.modelAssemblies.some(assembly => assembly.parts.length)) return compiled;
    const {listModelLibraryParts, loadNativeModelParts} = await import('./model-parts-library.ts');
    await loadNativeModelParts();
    const catalog = new Map<string, ModelLibraryPart>(),
        bindings = new Map(compiled.nativeBindings.map(binding => [referenceKey(binding.resource), binding]));
    for (const entry of listModelLibraryParts()) {
        const key = canonicalResourceJson(entry.source),
            prior = catalog.get(key);
        requireResource(
            !prior ||
                (prior.runtimeReady === entry.runtimeReady && canonicalResourceJson(prior.runtimeBinding) === canonicalResourceJson(entry.runtimeBinding)),
            'model-catalog-conflict'
        );
        catalog.set(key, entry);
    }
    for (const assembly of compiled.modelAssemblies)
        for (const part of assembly.parts) {
            requireResource(part.resource.id === (await deriveNativeResourceId(part.locator)), 'model-native-identity');
            const source: NativeModelSource = {kind: 'native', resource: part.resource, locator: part.locator, selection: part.selection},
                entry = catalog.get(canonicalResourceJson(source));
            requireResource(entry && entry.runtimeReady && entry.runtimeBinding, 'model-native-unverified: ' + part.locator.resourceName);
            const binding = bindings.get(referenceKey(part.resource));
            requireResource(binding && canonicalResourceJson(binding) === canonicalResourceJson(entry.runtimeBinding), 'model-binding-catalog');
        }
    return compiled;
}
