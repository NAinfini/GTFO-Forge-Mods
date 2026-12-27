import {composeMatrix, identityMatrix, multiplyMatrices, type Matrix16} from './affine-matrix.ts';
import type {ResourceReference, ResourceTransform} from './resource-contracts.ts';
import type {NativeResourceLocator} from './resource-locator.ts';
import {deriveNativeResourceId, resourceScalarText, validateNativeResourceLocator} from './resource-locator.ts';
import type {ResourceNativeSelection} from './resource-offline-contracts.ts';
import {assertForgeJson, isRecord, canonicalResourceJson, isFiniteNumber} from './json.ts';
import {isRelative} from './lib/posix-path.ts';
import {hashResourceContent, requireResource, validateResourceReference, validateResourceTransform, validateSourceObject} from './resource-schema.ts';
import {workOriginSchema, type WorkOrigin} from './published-project-identity.ts';
import {importedModelIdPattern} from './imported-model.ts';
import {validateResourceSnapshot, type ResourceSnapshot} from './resource-snapshot.ts';
import {t as authoringText} from '../shared/i18n/i18n.ts';
import {formatVersion} from './forge-version.ts';

export type ComposedModelReference = ResourceReference;
/** A player-imported glb (imported-model.ts). The work keeps only its reference; the bytes live in the device library and in the exported package. */
export type ImportedModelSource = {kind: 'imported'; reference: ResourceReference; snapshot?: ResourceSnapshot};
export type NativeModelSource = {kind: 'native'; resource: ResourceReference; locator: NativeResourceLocator; selection: ResourceNativeSelection | null};
/**
 * Where a vanilla room part lives in the game's own room prefab, so the mod can load that room from the game's resources and take the
 * part out of it (collision, climbing and navigation included) without the room being in the map. `source` is the part's pose in the
 * room prefab root's local frame, 16 numbers row-major with the last row 0,0,0,1: the same `source` a room content entry carries.
 */
/** `resourceName` and `selection.childPath` are the mod's NativeModelPart vocabulary (source room prefab plus child path); `room`, `assetId` and `source` serve the site's preview and the prefab-root pose. */
export interface RoomPartLocator {
    room: string;
    resourceName: string;
    assetId: string;
    selection: {childPath: string[]};
    source: number[];
}
/** A part taken from a vanilla room. `resource` is the room-part preview identity (`forge.native.preview:`) the editors draw it from; the
 *  part's `transform` is its full pose in the model, any geometry residual of the room already folded in. */
export type RoomPartModelSource = {kind: 'room-part'; resource: ResourceReference; locator: RoomPartLocator};
type Rgb = [number, number, number];
/**
 * 一个零件的外观，属于外形（所有者 2026-10-16）。`tint` 把整个零件的材质主颜色换成作者颜色，消费者不得再乘原版主颜色
 * 或只给透光、纹路上色；`glow` 让整个零件按颜色 × 亮度均匀自发光，不再用原版的发光贴图；`invisible` 为 true 时这一件（或这一槽）隐形：身体不画、影子照样投（原版影子怪的画法），照样受击、能断、能挂东西；false 是显式显示，盖住外层的隐形。哪一项不写就是原版样子；所有项都不写时整个字段不写。
 * 没有半透明。`slots` 按材质槽单独覆盖这三项。颜色按 sRGB 浮点分量保存，进游戏时转一次线性，亮度是独立的非负倍数。网页预览与各领域的游戏端（ForgeVisual `SurfaceLook`）读取这一份数据。
 */
export interface ModelSurfaceLook {
    tint?: Rgb;
    glow?: {color: Rgb; brightness: number};
    invisible?: boolean;
}
/** 一个材质槽自己的外观：原版零件按 `selection.materialSlots` 的下标，导入模型按描述符 `materials` 的下标；没写的项沿用整件的。 */
export interface ModelSlotLook extends ModelSurfaceLook {
    index: number;
}
export interface ModelPartAppearance extends ModelSurfaceLook {
    slots?: ModelSlotLook[];
}
/** 一件最多能单独设外观的材质槽数（游戏端 `SurfaceAppearance.MaximumSlots`）。 */
export const MODEL_LOOK_SLOT_LIMIT = 64;
export interface ComposedModelPart {
    id: string;
    source: NativeModelSource | RoomPartModelSource | ImportedModelSource;
    transform: ResourceTransform;
    appearance?: ModelPartAppearance;
    /** 所属分组；分组只用于编辑器里解组，不影响位姿。 */ group?: string;
}
/** 把别的模型放进来时留下的分组：解组就是删组，零件留下。`origin` 是导入时写下的署名。 */
export interface ComposedModelGroup {
    id: string;
    name: string;
    parent?: string;
    origin?: WorkOrigin;
}
/** 一层零件清单：组合模型放进来时已经展开，没有嵌套引用。`origin` 是导入时写下的署名，不进内容哈希。 */
export interface ComposedModel {
    schemaVersion: typeof formatVersion;
    reference: ComposedModelReference;
    name: string;
    parts: ComposedModelPart[];
    groups?: ComposedModelGroup[];
    origin?: WorkOrigin;
}
interface FlatComposedModel {
    schemaVersion: typeof formatVersion;
    reference: ComposedModelReference;
    parts: {
        authorPath: string[];
        resource: ResourceReference;
        locator: NativeResourceLocator;
        selection: ResourceNativeSelection | null;
        matrix: number[];
        transforms: ResourceTransform[];
        appearance?: ModelPartAppearance;
    }[];
    resources: {reference: ResourceReference; locator: NativeResourceLocator; selection: ResourceNativeSelection | null}[];
    /** Leaves taken from vanilla rooms. They are not native-library leaves: a consumer that needs every leaf to load in the game must refuse a model that has any. */
    roomParts: {
        authorPath: string[];
        resource: ResourceReference;
        locator: RoomPartLocator;
        matrix: number[];
        transforms: ResourceTransform[];
        appearance?: ModelPartAppearance;
    }[];
    /** Leaves that are imported glbs: no native locator, only the imported model's reference. */
    importedParts: {
        authorPath: string[];
        resource: ResourceReference;
        snapshot?: ResourceSnapshot;
        matrix: number[];
        transforms: ResourceTransform[];
        appearance?: ModelPartAppearance;
    }[];
}
export const identityModelTransform: ResourceTransform = {position: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1]};
function exact(value: unknown, fields: readonly string[]): asserts value is Record<string, unknown> {
    requireResource(
        isRecord(value) && Object.keys(value).length === fields.length && fields.every(field => Object.hasOwn(value, field)),
        authoringText('authoringMessages.composedModel.contentFormat')
    );
}
const roomText = (value: unknown, max: number): value is string =>
    typeof value === 'string' && value.length > 0 && value.length <= max && value.trim() === value && !/[\x00-\x1f\x7f]/.test(value);
export function validateRoomPartModelSource(value: unknown): asserts value is RoomPartModelSource {
    exact(value, ['kind', 'resource', 'locator']);
    requireResource(value.kind === 'room-part', authoringText('authoringMessages.composedModel.source'));
    validateResourceReference(value.resource);
    const locator = value.locator;
    exact(locator, ['room', 'resourceName', 'assetId', 'selection', 'source']);
    exact(locator.selection, ['childPath']);
    requireResource(
        roomText(locator.room, 512) &&
            roomText(locator.assetId, 512) &&
            Array.isArray(locator.selection.childPath) &&
            locator.selection.childPath.length > 0 &&
            locator.selection.childPath.every(segment => roomText(segment, 256)) &&
            roomText(locator.resourceName, 1024) &&
            locator.resourceName.startsWith('Assets/') &&
            isRelative(locator.resourceName),
        authoringText('authoringMessages.composedModel.roomPartLocator')
    );
    const matrix = locator.source;
    requireResource(
        Array.isArray(matrix) &&
            matrix.length === 16 &&
            matrix.every(number => isFiniteNumber(number) && Math.abs(number) <= 100000) &&
            matrix[12] === 0 &&
            matrix[13] === 0 &&
            matrix[14] === 0 &&
            matrix[15] === 1,
        authoringText('authoringMessages.composedModel.roomPartPose')
    );
}
export function validateNativeModelSource(value: unknown): asserts value is NativeModelSource {
    exact(value, ['kind', 'resource', 'locator', 'selection']);
    requireResource(value.kind === 'native', authoringText('authoringMessages.composedModel.source'));
    validateResourceReference(value.resource);
    validateNativeResourceLocator(value.locator);
    requireResource(
        value.locator.namespace === 'gtfo' && value.locator.loader === 'AssetShards.AssetShardManager.GetLoadedAsset' && value.locator.bundle === null,
        authoringText('authoringMessages.composedModel.nativeOnly')
    );
    if (value.selection !== null) {
        const selection = value.selection;
        exact(selection, [
            'sourceRevision',
            'childPath',
            'object',
            'materialSlots',
            ...(isRecord(selection) && selection.childIndices !== undefined ? ['childIndices'] : [])
        ]);
        requireResource(selection.sourceRevision === value.resource.revision, authoringText('authoringMessages.composedModel.childRevision'));
        requireResource(
            Array.isArray(selection.childPath) &&
                selection.childPath.every(segment => typeof segment === 'string' && segment.length > 0 && !/[\x00-\x1f]/.test(segment)),
            authoringText('authoringMessages.composedModel.childPath')
        );
        if (selection.childIndices !== undefined)
            requireResource(
                Array.isArray(selection.childIndices) &&
                    selection.childIndices.length === selection.childPath.length &&
                    selection.childIndices.every(index => Number.isSafeInteger(index) && index >= 0 && index <= 2147483647),
                authoringText('authoringMessages.composedModel.childIndex')
            );
        if (selection.object !== null) validateSourceObject(selection.object);
        requireResource(Array.isArray(selection.materialSlots), authoringText('authoringMessages.composedModel.materialChoice'));
        selection.materialSlots.forEach(value => validateSourceObject(value));
    }
}
/** 游戏收的是单精度浮点：零件颜色是非负 sRGB 分量（可大于 1，整面重染并发亮），发光颜色在 0..1，亮度是独立的非负倍数。 */
const lookNumber = (value: unknown): value is number => typeof value === 'number' && value >= 0 && Number.isFinite(Math.fround(value));
const tintRgb = (value: unknown): value is Rgb => Array.isArray(value) && value.length === 3 && value.every(lookNumber);
const rgb = (value: unknown): value is Rgb => tintRgb(value) && value.every(channel => channel <= 1);
/** `extra` is the one field that may sit beside the look (`slots` on a part, `index` on a slot); `min` is how many fields the object needs. */
function validateSurfaceLook(value: unknown, extra: string, min: number): asserts value is Record<string, unknown> {
    requireResource(
        isRecord(value) &&
            Object.keys(value).length >= min &&
            Object.keys(value).every(field => field === extra || field === 'tint' || field === 'glow' || field === 'invisible'),
        authoringText('authoringMessages.composedModel.lookFormat')
    );
    if (value.tint !== undefined) requireResource(tintRgb(value.tint), authoringText('authoringMessages.composedModel.tint'));
    if (value.glow !== undefined) {
        exact(value.glow, ['color', 'brightness']);
        requireResource(rgb(value.glow.color) && lookNumber(value.glow.brightness), authoringText('authoringMessages.composedModel.glow'));
    }
    if (Object.hasOwn(value, 'invisible')) requireResource(typeof value.invisible === 'boolean', authoringText('authoringMessages.composedModel.invisible'));
}
export function validateModelPartAppearance(value: unknown): asserts value is ModelPartAppearance {
    validateSurfaceLook(value, 'slots', 1);
    if (value.slots === undefined) return;
    // Indexes strictly rise and stay under the limit, so the slot count is bounded by it.
    requireResource(Array.isArray(value.slots) && value.slots.length > 0, authoringText('authoringMessages.composedModel.slotLook'));
    let last = -1;
    for (const slot of value.slots) {
        validateSurfaceLook(slot, 'index', 2);
        requireResource(
            Number.isSafeInteger(slot.index) && (slot.index as number) > last && (slot.index as number) < MODEL_LOOK_SLOT_LIMIT,
            authoringText('authoringMessages.composedModel.slotLook')
        );
        last = slot.index as number;
    }
} /** 一个材质槽最终的外观：槽自己写的项盖住整件的；什么都没有就是 `undefined`（保持原样）。 */
export function modelSlotLook(look: ModelPartAppearance | undefined, index: number): ModelSurfaceLook | undefined {
    if (!look) return undefined;
    const {slots, ...whole} = look,
        own = slots?.find(slot => slot.index === index);
    const value: ModelSurfaceLook = {...whole};
    if (own) {
        const {index: _index, ...fields} = own;
        Object.assign(value, fields);
    }
    return Object.keys(value).length ? value : undefined;
}
/** 外层写了哪一项就盖住里面的同一项；没写的项沿用里面零件自己的。 */
export function nestedModelAppearance(outer: ModelPartAppearance | undefined, inner: ModelPartAppearance | undefined): ModelPartAppearance | undefined {
    const value = {...structuredClone(inner ?? {}), ...structuredClone(outer ?? {})};
    return Object.keys(value).length ? value : undefined;
}
function structural(value: unknown): asserts value is ComposedModel {
    exact(value, ['schemaVersion', 'reference', 'name', 'parts', ...['groups', 'origin'].filter(field => isRecord(value) && value[field] !== undefined)]);
    requireResource(value.schemaVersion === formatVersion, authoringText('authoringMessages.composedModel.schemaVersion'));
    validateResourceReference(value.reference);
    requireResource(
        value.reference.id.startsWith('model:') && typeof value.name === 'string' && value.name.trim().length > 0,
        authoringText('authoringMessages.composedModel.nameOrId')
    );
    requireResource(Array.isArray(value.parts) && value.parts.length <= 65536, authoringText('authoringMessages.composedModel.parts'));
    if (value.origin !== undefined) workOriginSchema.parse(value.origin);
    const groups = new Set<string>();
    if (value.groups !== undefined) {
        requireResource(Array.isArray(value.groups) && value.groups.length <= 4096, authoringText('authoringMessages.composedModel.groups'));
        for (const group of value.groups) {
            requireResource(
                isRecord(group) &&
                    resourceScalarText(group.id) &&
                    !groups.has(group.id) &&
                    typeof group.name === 'string' &&
                    group.name.length > 0 &&
                    Object.keys(group).every(field => ['id', 'name', 'parent', 'origin'].includes(field)),
                authoringText('authoringMessages.composedModel.groups')
            );
            groups.add(group.id);
            if (group.origin !== undefined) workOriginSchema.parse(group.origin);
        }
        for (const group of value.groups) {
            if (group.parent === undefined) continue;
            requireResource(group.parent !== group.id && groups.has(group.parent), authoringText('authoringMessages.composedModel.groups'));
        }
    }
    const ids = new Set<string>();
    for (const part of value.parts) {
        exact(part, ['id', 'source', 'transform', ...['appearance', 'group'].filter(field => isRecord(part) && part[field] !== undefined)]);
        requireResource(resourceScalarText(part.id) && !ids.has(part.id), authoringText('authoringMessages.composedModel.partId'));
        ids.add(part.id);
        if (part.group !== undefined)
            requireResource(typeof part.group === 'string' && groups.has(part.group), authoringText('authoringMessages.composedModel.partGroup'));
        if (part.appearance !== undefined) validateModelPartAppearance(part.appearance);
        validateResourceTransform(part.transform);
        requireResource(
            [...part.transform.position, ...part.transform.rotation, ...part.transform.scale].every(number => Number.isFinite(Math.fround(number))),
            authoringText('authoringMessages.composedModel.partPoseRange')
        );
        if (isRecord(part.source) && part.source.kind === 'native') {
            validateNativeModelSource(part.source);
            // 原版零件的材质槽是它选中对象的材质列表；整件根（没有选中对象）不知道槽数，只能整件设外观。
            const slots = part.source.selection?.materialSlots.length ?? 0;
            requireResource(
                (part.appearance?.slots ?? []).every(slot => slot.index < slots),
                authoringText('authoringMessages.composedModel.slotCount')
            );
        } else if (isRecord(part.source) && part.source.kind === 'room-part') {
            validateRoomPartModelSource(part.source);
            requireResource(part.appearance?.slots === undefined, authoringText('authoringMessages.composedModel.roomPartWhole'));
        } else {
            exact(part.source, ['kind', 'reference', ...(isRecord(part.source) && part.source.snapshot !== undefined ? ['snapshot'] : [])]);
            requireResource(part.source.kind === 'imported', authoringText('authoringMessages.composedModel.source'));
            validateResourceReference(part.source.reference);
            requireResource(importedModelIdPattern.test(part.source.reference.id), authoringText('authoringMessages.composedModel.importedId'));
            if (part.source.snapshot !== undefined) validateResourceSnapshot(part.source.snapshot);
        }
    }
}
export function readComposedModel(value: unknown): ComposedModel {
    assertForgeJson(value, 'composed model');
    structural(value);
    return structuredClone(value);
}
/** 模型身份只取名称与零件内容（含分组结构）；署名与资源快照不进身份。 */
export const composedModelContent = (value: ComposedModel) => ({
    schemaVersion: formatVersion,
    id: value.reference.id,
    name: value.name,
    parts: value.parts.map(part =>
        part.source.kind === 'imported' && part.source.snapshot ? {...part, source: {kind: part.source.kind, reference: part.source.reference}} : part
    ),
    ...(value.groups?.length ? {groups: value.groups.map(({origin: _origin, ...group}) => group)} : {})
});
/** 一个导入模型作为只有这一个零件的模型。确定性的：同一个模型到哪都是同一份快照。 */
export function importedPartModel(resource: ResourceReference, name: string, snapshot?: ResourceSnapshot): Promise<ComposedModel> {
    const uuid = resource.id.slice('imported:'.length);
    return sealComposedModel({
        schemaVersion: formatVersion,
        reference: {id: 'model:' + uuid, revision: '0'.repeat(64)},
        name: name.replace(/[\x00-\x1f\x7f]/g, ' ').trim() || '-',
        parts: [
            {
                id: 'part:' + uuid,
                source: {kind: 'imported', reference: {id: resource.id, revision: resource.revision}, ...(snapshot ? {snapshot} : {})},
                transform: structuredClone(identityModelTransform)
            }
        ]
    });
}

export async function sealComposedModel(draft: ComposedModel): Promise<ComposedModel> {
    const value = readComposedModel(draft),
        revision = await hashResourceContent(composedModelContent(value));
    value.reference = {...value.reference, revision};
    return verifyComposedModel(value);
}
export async function verifyComposedModel(input: unknown): Promise<ComposedModel> {
    const model = readComposedModel(input);
    requireResource(
        model.reference.revision === (await hashResourceContent(composedModelContent(model))),
        authoringText('authoringMessages.composedModel.contentHash')
    );
    for (const part of model.parts)
        if (part.source.kind === 'native')
            requireResource(
                part.source.resource.id === (await deriveNativeResourceId(part.source.locator)),
                authoringText('authoringMessages.composedModel.nativeIdentity')
            );
    return model;
}
/** 把模型的零件按种类摊开，并给出游戏读的 `作者路径`：`[模型身份, 零件 id]`，由放置处再在前面加放置 id。 */
export function flattenComposedModel(input: ComposedModel): FlatComposedModel {
    const model = readComposedModel(input),
        parts: FlatComposedModel['parts'] = [],
        roomParts: FlatComposedModel['roomParts'] = [],
        importedParts: FlatComposedModel['importedParts'] = [],
        resources = new Map<string, FlatComposedModel['resources'][number]>();
    const root = model.reference.id + '@' + model.reference.revision,
        parent: Matrix16 = identityMatrix();
    for (const part of model.parts) {
        const local = part.transform,
            matrix = multiplyMatrices(parent, composeMatrix(local.position, local.rotation, local.scale));
        requireResource(
            matrix.every(number => Number.isFinite(Math.fround(number))),
            authoringText('authoringMessages.composedModel.assemblyPoseRange')
        );
        const authorPath = [root, part.id],
            source = part.source,
            transforms = [structuredClone(local)],
            look = part.appearance ? {appearance: structuredClone(part.appearance)} : {};
        if (source.kind === 'imported')
            importedParts.push({
                authorPath,
                resource: structuredClone(source.reference),
                ...(source.snapshot ? {snapshot: structuredClone(source.snapshot)} : {}),
                matrix: [...matrix],
                transforms,
                ...look
            });
        else if (source.kind === 'room-part')
            roomParts.push({
                authorPath,
                resource: structuredClone(source.resource),
                locator: structuredClone(source.locator),
                matrix: [...matrix],
                transforms,
                ...look
            });
        else {
            parts.push({
                authorPath,
                resource: structuredClone(source.resource),
                locator: structuredClone(source.locator),
                selection: structuredClone(source.selection),
                matrix: [...matrix],
                transforms,
                ...look
            });
            const resource = {reference: source.resource, locator: source.locator, selection: source.selection};
            resources.set(canonicalResourceJson(resource), structuredClone(resource));
        }
    }
    return {schemaVersion: formatVersion, reference: structuredClone(model.reference), parts, roomParts, importedParts, resources: [...resources.values()]};
}
/**
 * 把一个组合模型放进另一件模型：零件展开进去（新的零件 id），整体落一个分组，里面的分组跟进来。
 * 放进来的是当时的清单副本，此后和原模型没有关系。`place` 给每个零件在新模型里的位姿。
 */
export function expandComposedModel(
    root: ComposedModel,
    nested: ComposedModel,
    place: (part: ComposedModelPart) => ResourceTransform = part => part.transform
): {model: ComposedModel; group: string; parts: string[]} {
    const inner = readComposedModel(nested),
        groups = new Map((inner.groups ?? []).map(group => [group.id, 'group:' + crypto.randomUUID()])),
        group = 'group:' + crypto.randomUUID();
    const added: ComposedModelGroup[] = [
        {id: group, name: inner.name, ...(inner.origin ? {origin: structuredClone(inner.origin)} : {})},
        ...(inner.groups ?? []).map(row => ({
            ...structuredClone(row),
            id: groups.get(row.id)!,
            parent: row.parent === undefined ? group : groups.get(row.parent)!
        }))
    ];
    const parts = inner.parts.map(part => ({
        ...structuredClone(part),
        id: 'part:' + crypto.randomUUID(),
        transform: structuredClone(place(part)),
        group: part.group === undefined ? group : groups.get(part.group)!
    }));
    return {
        model: readComposedModel({...root, parts: [...root.parts, ...parts], groups: [...(root.groups ?? []), ...added]}),
        group,
        parts: parts.map(part => part.id)
    };
}
/** 编组：这些零件放进一个新分组，位姿不变。它们原来都在同一个分组里时，新分组放在那一组里面。 */
export function groupComposedModel(root: ComposedModel, partIds: readonly string[], name: string): {model: ComposedModel; group: string} {
    const ids = new Set(partIds),
        parents = new Set(root.parts.filter(part => ids.has(part.id)).map(part => part.group)),
        parent = parents.size === 1 ? [...parents][0] : undefined,
        group = 'group:' + crypto.randomUUID();
    return {
        model: readComposedModel({
            ...root,
            parts: root.parts.map(part => (ids.has(part.id) ? {...part, group} : part)),
            groups: [...(root.groups ?? []), {id: group, name, ...(parent ? {parent} : {})}]
        }),
        group
    };
}
/** 解组：删掉这个分组，零件与子分组归到它的上一层，位姿不变。 */
export function ungroupComposedModel(root: ComposedModel, id: string): ComposedModel {
    const target = root.groups?.find(group => group.id === id);
    if (!target) return root;
    const groups = root
        .groups!.filter(group => group.id !== id)
        .map(group => {
            if (group.parent !== id) return group;
            const {parent: _parent, ...rest} = group;
            return target.parent === undefined ? rest : {...rest, parent: target.parent};
        });
    const parts = root.parts.map(part => {
        if (part.group !== id) return part;
        const {group: _group, ...rest} = part;
        return target.parent === undefined ? rest : {...rest, group: target.parent};
    });
    const {groups: _groups, ...rest} = root;
    return {...rest, parts, ...(groups.length ? {groups} : {})};
}
