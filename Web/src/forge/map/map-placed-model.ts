import {formatVersion} from '../forge-version.ts';
import type {TextResourceContract} from '../text-resource.ts';
import {readTextResource, textResourceLiteral} from '../text-resource.ts';
import {blankRoomDoorHead, blankRoomGround, blankRoomLight, blankRoomSource, blankRoomWall} from '../room/blank-room-design.ts';
import {blankRoomStairTile, blankRoomStairTop} from '../room/blank-room-stairs.ts';
import {mapPluginFolder} from './map-plugin-folder.ts';
import type {RuntimeRoomLocator} from './map-balance-report.ts';
import type {PlacementRoom, PlacementRoomFacts} from './map-room-locators.ts';
import {placementRoomLocatable} from './map-room-locators.ts';
import {unityEulerDegrees, unityQuaternion} from '../rotation.ts';
import {getLanguage, t} from '../../shared/i18n/i18n.ts';
import {isImmutableForgeJson, canonicalResourceJson, errorMessage, isRecord, isFiniteNumber, jsonFileText, deepCopyForgeJson} from '../json.ts';
import {placedModelKey} from '../map-object-address.ts';
import {
    flattenComposedModel,
    identityModelTransform,
    nestedModelAppearance,
    validateModelPartAppearance,
    verifyComposedModel,
    type ModelPartAppearance,
    type NativeModelSource
} from '../composed-model.ts';
import {
    compileModelAttachments,
    readModelAttachments,
    type ModelAttachmentSource,
    type MapModelAttachment,
    type RoomModelAttachment,
    type CompiledModelContent,
    type NativeModelBindingResolver
} from '../model-assembly.ts';
import type {NativeModelBinding} from '../native-model-binding.ts';
import {modelCategoryUse, type ModelCategoryUse} from '../review-catalog.ts';
import type {ResourceReference} from '../resource-contracts.ts';
import {validateResourceReference} from '../resource-schema.ts';
import {compiledImportedModelUses, importedModelUseFiles} from '../imported-model.ts';
import {customImageKey, type CustomImage} from '../custom-image.ts';
import type {MapProject} from './map-types.ts';
import {isPreviewImage, previewImageMatchesReference, type PreviewImage} from './map-preview-image.ts';
import {effectivePlacedModelShotCollider, placedModelsWithShotBehavior} from './map-placed-model-shots.ts';
import type {ExportResources, ResourceLedger} from '../resource-snapshot.ts';
import {placedModelRuleIssues, placedModelRuleSlotId, type MapPlacedModelRule} from './map-placed-model-rules.ts';
import {sha256Text} from '../lib/hash.ts';
import {furnishingFileExtension} from '../room/room-build-document.ts';
import {nativeSingleMax} from '../native-single.ts';
import {mapObjectGroupValid} from './map-object-groups.ts';

export interface PlacedModelPrototype {
    id: string;
    sourcePrefab: string;
    sourcePath: string;
}

export interface PlacedModelTextStyle {
    color: string;
    /** TextMeshPro font size, not metres; the original label uses 3. */
    fontSize: number;
    /** Metres; omitted image labels use the board width. */
    lineWidth?: number;
    backgroundColor: string;
    /** 0 means no background geometry; 1 is opaque. */
    backgroundOpacity: number;
    /** Metres of background beyond the text on every side; the background always hugs the text block. */
    backgroundPadding?: number;
}
export const defaultPlacedModelTextStyle: Readonly<PlacedModelTextStyle> = {color: '#ffffff', fontSize: 3, backgroundColor: '#000000', backgroundOpacity: 0};
export const defaultPlacedModelBackgroundPadding = 0.05;
/** `manual` marks an author's own choice of the switch: untouched, the box follows whether a behavior listens to shots on the model. */
export interface PlacedModelShotCollider {
    enabled: boolean;
    center: [number, number, number];
    size: [number, number, number];
    manual?: boolean;
}
export const defaultPlacedModelShotCollider: Readonly<PlacedModelShotCollider> = {enabled: false, center: [0, 0, 0], size: [1, 1, 1]};
export const defaultPlacedModelTextLineWidth = 5.4;
/** TextMeshPro line spacing the game gives every placed-model text and world label, in hundredths of an em (PlacedModelTextStyle.LineSpacing in ForgeEngine). */
export const placedModelTextLineSpacing = 12;
// The label's size is a Unity float. This is a drawing constraint, not an authoring policy limit.
export const placedModelTextSizeMaximum = nativeSingleMax;

interface PlacedModelFields {
    id: string;
    name: string;
    roomId: string;
    /** Game coordinates: the room prefab root's Unity-local metres. */
    position: [number, number, number];
    /** Unity Euler angles, degrees. */
    rotation: [number, number, number];
    scale: [number, number, number];
    /** Center in the model's own Unity-local frame, as the game reads it. */
    collider: {center: [number, number, number]; size: [number, number, number]};
    /** Optional authoring capability. Missing means disabled; exported rows always carry the full local-root box. */
    shotCollider?: PlacedModelShotCollider;
    text?: TextResourceContract;
    textStyle?: PlacedModelTextStyle;
    /** 分组名：「选取同组放置物」和触发器来源筛选按它一次选中整组。 */
    group?: string;
}
/** A model-library part or workshop model, with this placement's own colour and glow over every part it contains. */
export interface PlacedSourceModel {
    source: ModelAttachmentSource;
    appearance?: ModelPartAppearance;
}
/** An uploaded picture lives in `project.images`. A `preview` board instead carries a site-made preview (a native
 *  enemy's library picture or an enemy work's saved shot); its `reference` is derived from the preview's bytes. */
export interface PlacedModelImage {
    reference: ResourceReference;
    size: [number, number];
    preview?: PreviewImage;
}
export interface PlacedModelSign {
    size: [number, number];
}
/** Every appearance shares placement, identity, text and behavior attachment. */
export type MapPlacedModel = PlacedModelFields &
    (
        | {model: {sourcePrefab: string; sourcePath: string}; source?: never; appearance?: never; image?: never; sign?: never}
        | (PlacedSourceModel & {model?: never; image?: never; sign?: never})
        | {image: PlacedModelImage; model?: never; source?: never; appearance?: never; sign?: never}
        | {sign: PlacedModelSign; text: TextResourceContract; model?: never; source?: never; appearance?: never; image?: never}
    );

export function placedModelTextLineWidth(model: MapPlacedModel, image?: Pick<CustomImage, 'width' | 'height'>): number {
    return (
        model.textStyle?.lineWidth ??
        (model.image
            ? Math.min(model.image.size[0], image ? (model.image.size[1] * image.width) / image.height : model.image.size[0])
            : (model.sign?.size[0] ?? defaultPlacedModelTextLineWidth))
    );
}

const prototype = (id: string, sourcePath: string): PlacedModelPrototype => ({id, sourcePath, sourcePrefab: blankRoomSource});

/** Every LG_PrefabSpawner donor prototype the existing blank-room builder already instantiates natively. */
export const placedModelPrototypes: readonly PlacedModelPrototype[] = [
    prototype('blank-ground', blankRoomGround),
    prototype('blank-wall', blankRoomWall),
    prototype('blank-door-head', blankRoomDoorHead),
    prototype('blank-work-light', blankRoomLight),
    prototype('blank-stair-tile', blankRoomStairTile),
    prototype('blank-stair-top', blankRoomStairTop),
    prototype('station-control', 'Area A/LG_PrefabSpawner_prop_wallPanel_d (4)')
];

const tuple = (value: unknown): value is [number, number, number] => Array.isArray(value) && value.length === 3 && value.every(entry => isFiniteNumber(entry));
const unityTuple = (value: unknown): value is [number, number, number] => tuple(value) && value.every(entry => Number.isFinite(Math.fround(entry)));
const cleanText = (value: unknown): value is string =>
    typeof value === 'string' && value.length > 0 && value.trim() === value && !/[\u0000-\u001f\u007f-\u009f]/.test(value);

export function makePlacedModelId(): string {
    return 'model-' + (globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);
}

export function createPlacedModel(
    id: string,
    name: string,
    roomId: string,
    source: PlacedModelPrototype = placedModelPrototypes[3]!,
    overrides: Partial<MapPlacedModel> = {}
): MapPlacedModel {
    return {
        id,
        name,
        roomId,
        model: {sourcePrefab: source.sourcePrefab, sourcePath: source.sourcePath},
        position: tuple(overrides.position) ? [...overrides.position] : [0, 0, 0],
        rotation: tuple(overrides.rotation) ? [...overrides.rotation] : [0, 0, 0],
        scale: tuple(overrides.scale) ? [...overrides.scale] : [1, 1, 1],
        collider:
            overrides.collider && tuple(overrides.collider.center) && tuple(overrides.collider.size)
                ? {center: [...overrides.collider.center], size: [...overrides.collider.size]}
                : {center: [0, 0, 0], size: [1, 1, 1]},
        shotCollider:
            overrides.shotCollider && tuple(overrides.shotCollider.center) && tuple(overrides.shotCollider.size)
                ? {enabled: overrides.shotCollider.enabled, center: [...overrides.shotCollider.center], size: [...overrides.shotCollider.size]}
                : {
                      enabled: defaultPlacedModelShotCollider.enabled,
                      center: [...defaultPlacedModelShotCollider.center],
                      size: [...defaultPlacedModelShotCollider.size]
                  },
        ...(overrides.text ? {text: deepCopyForgeJson(overrides.text)} : {}),
        ...(overrides.textStyle ? {textStyle: deepCopyForgeJson(overrides.textStyle)} : {})
    };
}

interface PlacedModelProblem {
    path: string;
    code: string;
    params: Record<string, string | number>;
}
const fields = [
    'id',
    'name',
    'roomId',
    'model',
    'source',
    'appearance',
    'image',
    'sign',
    'position',
    'rotation',
    'scale',
    'collider',
    'shotCollider',
    'text',
    'textStyle',
    'group'
] as const;
/** ForgeMap places a model-library or workshop model as appearance only: a solid box must join the native navigation
 *  build, which that placement does not reach, so the game refuses it (MapModelAssembly `model-build-stage-required`). */
const solidCollider = (size: unknown) => tuple(size) && size.every(value => value > 0);
const modelFields = ['sourcePrefab', 'sourcePath'] as const;
const colliderFields = ['center', 'size'] as const;
const shotColliderFields = ['enabled', 'center', 'size', 'manual'] as const;

/** 增量校验的模型来源结果：按不可变的摆放模型记（来源与身份都在它里面），换了语言就重读。 */
export type PlacedModelSourceChecks = WeakMap<object, {language: string; reason: string | null}>;
function modelSourceProblem(value: Record<string, unknown>, known?: PlacedModelSourceChecks): string | null {
    const language = getLanguage(),
        hit = known?.get(value);
    if (hit?.language === language) return hit.reason;
    let reason: string | null = null;
    try {
        readModelAttachments([{id: value.id, host: {kind: 'map'}, source: value.source, transform: identityModelTransform}], 'map');
    } catch (error) {
        reason = errorMessage(error);
    }
    if (known && isImmutableForgeJson(value)) known.set(value, {language, reason});
    return reason;
}
function placedModelProblems(value: unknown, rooms?: ReadonlyMap<string, PlacementRoomFacts>, sourceChecks?: PlacedModelSourceChecks): PlacedModelProblem[] {
    if (!isRecord(value)) return [{path: '', code: 'object', params: {}}];
    const problems: PlacedModelProblem[] = [];
    for (const field of Object.keys(value)) if (!fields.includes(field as never)) problems.push({path: field, code: 'unknown_field', params: {field}});
    if (value.appearance !== undefined && value.source === undefined) problems.push({path: 'appearance', code: 'unknown_field', params: {field: 'appearance'}});
    if (typeof value.id !== 'string' || placedModelKey(value.id) === null) problems.push({path: 'id', code: 'id', params: {}});
    if (!cleanText(value.name)) problems.push({path: 'name', code: 'text', params: {}});
    if (typeof value.roomId !== 'string' || !value.roomId || (rooms && !rooms.has(value.roomId)))
        problems.push({path: 'roomId', code: 'reference', params: {}});
    else if (rooms && !placementRoomLocatable(rooms.get(value.roomId)!))
        problems.push({path: 'roomId', code: 'room_unlocatable', params: {room: value.roomId}});
    if (value.sign !== undefined) {
        if (value.model !== undefined || value.source !== undefined || value.image !== undefined)
            problems.push({path: 'sign', code: 'sign_source', params: {}});
        if (!isRecord(value.sign)) problems.push({path: 'sign', code: 'object', params: {}});
        else {
            for (const field of Object.keys(value.sign)) if (field !== 'size') problems.push({path: `sign.${field}`, code: 'unknown_field', params: {field}});
            if (
                !Array.isArray(value.sign.size) ||
                value.sign.size.length !== 2 ||
                !value.sign.size.every(value => isFiniteNumber(value) && Math.fround(value) > 0 && value <= placedModelTextSizeMaximum)
            )
                problems.push({path: 'sign.size', code: 'sign_size', params: {}});
        }
        if (value.text === undefined) problems.push({path: 'text', code: 'sign_text', params: {}});
    } else if (value.image !== undefined) {
        if (value.model !== undefined || value.source !== undefined) problems.push({path: 'image', code: 'image_source', params: {}});
        const image = value.image;
        if (!isRecord(image)) problems.push({path: 'image', code: 'object', params: {}});
        else {
            for (const field of Object.keys(image))
                if (field !== 'reference' && field !== 'size' && field !== 'preview')
                    problems.push({path: `image.${field}`, code: 'unknown_field', params: {field}});
            try {
                validateResourceReference(image.reference);
                if (!/^image:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(image.reference.id)) throw Error('image id');
                if (image.preview !== undefined && (!isPreviewImage(image.preview) || !previewImageMatchesReference(image.preview, image.reference)))
                    throw Error('preview');
            } catch {
                problems.push({
                    path: image.preview !== undefined ? 'image.preview' : 'image.reference',
                    code: image.preview !== undefined ? 'image_preview' : 'image_reference',
                    params: {}
                });
            }
            if (
                !Array.isArray(image.size) ||
                image.size.length !== 2 ||
                !image.size.every(value => isFiniteNumber(value) && Math.fround(value) > 0 && value <= placedModelTextSizeMaximum)
            )
                problems.push({path: 'image.size', code: 'image_size', params: {}});
        }
    } else if (value.source !== undefined) {
        if (value.model !== undefined) problems.push({path: 'model', code: 'source', params: {}});
        const reason = modelSourceProblem(value, sourceChecks);
        if (reason !== null) problems.push({path: 'source', code: 'source', params: {reason}});
        if (value.appearance !== undefined) {
            try {
                validateModelPartAppearance(value.appearance);
            } catch {
                problems.push({path: 'appearance', code: 'appearance', params: {}});
            }
        }
        if (isRecord(value.collider) && solidCollider(value.collider.size)) problems.push({path: 'collider.size', code: 'solid_collider', params: {}});
    } else if (!isRecord(value.model)) problems.push({path: 'model', code: 'object', params: {}});
    else {
        const model = value.model;
        for (const field of Object.keys(model))
            if (!modelFields.includes(field as never)) problems.push({path: `model.${field}`, code: 'unknown_field', params: {field}});
        for (const field of modelFields) if (!cleanText(model[field])) problems.push({path: `model.${field}`, code: 'text', params: {}});
        const supported = placedModelPrototypes.some(row => modelFields.every(field => row[field] === model[field]));
        if (!supported) problems.push({path: 'model', code: 'prototype_unproven', params: {}});
    }
    for (const field of ['position', 'rotation', 'scale'] as const) if (!tuple(value[field])) problems.push({path: field, code: 'vector', params: {field}});
    if (!isRecord(value.collider)) problems.push({path: 'collider', code: 'object', params: {}});
    else {
        for (const field of Object.keys(value.collider))
            if (!colliderFields.includes(field as never)) problems.push({path: `collider.${field}`, code: 'unknown_field', params: {field}});
        if (!tuple(value.collider.center)) problems.push({path: 'collider.center', code: 'vector', params: {field: 'center'}});
        if (!tuple(value.collider.size)) problems.push({path: 'collider.size', code: 'vector', params: {field: 'size'}});
    }
    if (value.shotCollider !== undefined) {
        if (!isRecord(value.shotCollider)) problems.push({path: 'shotCollider', code: 'object', params: {}});
        else {
            for (const field of Object.keys(value.shotCollider))
                if (!shotColliderFields.includes(field as never)) problems.push({path: `shotCollider.${field}`, code: 'unknown_field', params: {field}});
            if (typeof value.shotCollider.enabled !== 'boolean' || (value.shotCollider.manual !== undefined && typeof value.shotCollider.manual !== 'boolean'))
                problems.push({path: 'shotCollider.enabled', code: 'shot_collider_enabled', params: {}});
            if (!unityTuple(value.shotCollider.center)) problems.push({path: 'shotCollider.center', code: 'shot_collider_vector', params: {field: 'center'}});
            if (!unityTuple(value.shotCollider.size)) problems.push({path: 'shotCollider.size', code: 'shot_collider_vector', params: {field: 'size'}});
            else if (value.shotCollider.enabled && !value.shotCollider.size.every(entry => Math.fround(entry) > 0))
                problems.push({path: 'shotCollider.size', code: 'shot_collider_size', params: {}});
        }
    }
    if (value.group !== undefined && !mapObjectGroupValid(value.group)) problems.push({path: 'group', code: 'group', params: {}});
    if (value.text !== undefined) {
        try {
            readTextResource(value.text);
        } catch {
            problems.push({path: 'text', code: 'text', params: {}});
        }
    }
    if (value.textStyle !== undefined) {
        const style = value.textStyle;
        if (!isRecord(style)) problems.push({path: 'textStyle', code: 'object', params: {}});
        else {
            for (const field of Object.keys(style))
                if (field !== 'lineWidth' && field !== 'backgroundPadding' && !Object.hasOwn(defaultPlacedModelTextStyle, field))
                    problems.push({path: `textStyle.${field}`, code: 'unknown_field', params: {field}});
            for (const field of ['color', 'backgroundColor'] as const)
                if (typeof style[field] !== 'string' || style[field].length !== 7 || !/^#[0-9a-f]{6}$/i.test(style[field]))
                    problems.push({path: `textStyle.${field}`, code: 'styleColor', params: {}});
            if (typeof style.fontSize !== 'number' || !Number.isFinite(style.fontSize) || style.fontSize < 0 || style.fontSize > placedModelTextSizeMaximum)
                problems.push({path: 'textStyle.fontSize', code: 'styleSize', params: {}});
            if (
                style.lineWidth !== undefined &&
                (typeof style.lineWidth !== 'number' ||
                    !Number.isFinite(style.lineWidth) ||
                    Math.fround(style.lineWidth) <= 0 ||
                    style.lineWidth > placedModelTextSizeMaximum)
            )
                problems.push({path: 'textStyle.lineWidth', code: 'styleWidth', params: {}});
            if (
                style.backgroundPadding !== undefined &&
                (typeof style.backgroundPadding !== 'number' ||
                    !Number.isFinite(style.backgroundPadding) ||
                    style.backgroundPadding < 0 ||
                    style.backgroundPadding > placedModelTextSizeMaximum)
            )
                problems.push({path: 'textStyle.backgroundPadding', code: 'stylePadding', params: {}});
            if (
                typeof style.backgroundOpacity !== 'number' ||
                !Number.isFinite(style.backgroundOpacity) ||
                style.backgroundOpacity < 0 ||
                style.backgroundOpacity > 1
            )
                problems.push({path: 'textStyle.backgroundOpacity', code: 'styleOpacity', params: {}});
        }
    }
    return problems;
}

export function placedModelIssues(
    project: {
        rooms?: readonly PlacementRoomFacts[];
        placedModels?: readonly unknown[];
        images?: readonly Pick<CustomImage, 'reference' | 'width' | 'height'>[];
    },
    sourceChecks?: PlacedModelSourceChecks
): PlacedModelProblem[] {
    const rooms = project.rooms ? new Map(project.rooms.map(room => [room.id, room])) : undefined,
        seen = new Set<string>(),
        problems: PlacedModelProblem[] = [];
    const imageReferences = new Set<string>(),
        imagePixels = new Map<string, [number, number]>();
    for (const image of Array.isArray(project.images) ? project.images : []) {
        if (isRecord(image) && isRecord(image.reference) && typeof image.reference.id === 'string' && typeof image.reference.revision === 'string') {
            const key = customImageKey({id: image.reference.id, revision: image.reference.revision});
            imageReferences.add(key);
            if (typeof image.width === 'number' && typeof image.height === 'number' && image.width > 0 && image.height > 0)
                imagePixels.set(key, [image.width, image.height]);
        }
    }
    for (const [index, value] of (project.placedModels ?? []).entries()) {
        const id = isRecord(value) && typeof value.id === 'string' ? value.id : '';
        if (id && seen.has(id)) problems.push({path: `placedModels[${index}].id`, code: 'duplicate_id', params: {id}});
        if (id) seen.add(id);
        for (const problem of placedModelProblems(value, rooms, sourceChecks))
            problems.push({...problem, path: `placedModels[${index}]${problem.path ? '.' + problem.path : ''}`});
        if (isRecord(value) && isRecord(value.image) && isRecord(value.image.reference)) {
            const reference = value.image.reference;
            if (typeof reference.id === 'string' && typeof reference.revision === 'string') {
                const key = customImageKey({id: reference.id, revision: reference.revision}),
                    preview = isPreviewImage(value.image.preview) ? value.image.preview : undefined;
                const pixels = preview ? ([preview.width, preview.height] as [number, number]) : imagePixels.get(key);
                if (!preview && !imageReferences.has(key))
                    problems.push({
                        path: `placedModels[${index}].image.reference`,
                        code: 'image_missing',
                        params: {name: typeof value.name === 'string' ? value.name : id}
                    });
                else if (
                    pixels &&
                    Array.isArray(value.image.size) &&
                    value.image.size.length === 2 &&
                    value.image.size.every(entry => isFiniteNumber(entry) && entry > 0)
                ) {
                    const fit = Math.min(value.image.size[0] / pixels[0], value.image.size[1] / pixels[1]);
                    if (Math.fround(pixels[0] * fit) <= 0 || Math.fround(pixels[1] * fit) <= 0)
                        problems.push({path: `placedModels[${index}].image.size`, code: 'image_size', params: {}});
                }
            }
        }
    }
    return problems;
}

export function placedModelProblemText(problem: PlacedModelProblem, locale?: string): string {
    return t(
        problem.code.startsWith('sign_')
            ? 'mapMedia.problem.' + problem.code
            : problem.code.startsWith('image_')
              ? 'customImage.problem.' + problem.code
              : problem.code.startsWith('style')
                ? 'mapInspector.placedModel.' + problem.code
                : 'mapPlacedModel.problem.' + problem.code,
        problem.params,
        locale
    );
}

const mapPlacedModelDocumentPath = mapPluginFolder + '/forge/placed-models.forge';
const mapComposedModelDocumentPath = mapPluginFolder + '/forge/composed-models.forge';
interface PlacedModelLevel {
    id: string;
    reference: string;
    rooms: ReadonlyMap<string, PlacementRoom>;
    project: {
        id?: string;
        behaviors?: MapProject['behaviors'];
        mounts?: MapProject['mounts'];
        placedModels?: readonly MapPlacedModel[];
        placedModelRules?: readonly MapPlacedModelRule[];
        images?: readonly CustomImage[];
        interactionPoints?: MapProject['interactionPoints'];
    };
}
interface PlacedModelRowFields {
    id: string;
    level: string;
    room: RuntimeRoomLocator;
    position: [number, number, number];
    rotation: [number, number, number, number];
    scale: [number, number, number];
    collider: MapPlacedModel['collider'];
    shotCollider: PlacedModelShotCollider;
    text?: string;
    textStyle?: PlacedModelTextStyle;
    group?: string;
}
type PlacedModelPackageRow = PlacedModelRowFields & {
    model?: {sourcePrefab: string; sourcePath: string};
    image?: PlacedModelImage & {pngSha256: string};
    sign?: PlacedModelSign;
};
type ComposedPlacedModelPackageRow = PlacedModelRowFields & {content: CompiledModelContent};

/** The host placement and the inner assembly TRS are both in Unity space. */
export function placedModelAttachment(value: MapPlacedModel): MapModelAttachment {
    if (!value.source) throw Error('Placed model has no model-library source');
    return readModelAttachments([{id: value.id, host: {kind: 'map'}, source: value.source, transform: identityModelTransform}], 'map')[0]!;
}

/** A placed object with no look yet (no vanilla model, library source, appearance, image or sign): the caller adds the one it shows. */
function blankPlacedModel(id: string, name: string, roomId: string, overrides: Partial<MapPlacedModel>) {
    const {
        model: _model,
        source: _source,
        appearance: _appearance,
        image: _image,
        sign: _sign,
        ...fields
    } = createPlacedModel(id, name, roomId, undefined, overrides);
    return fields;
}

/** Appearance only by default: ForgeMap refuses a solid box on a model-library or workshop model. */
export function createSourcePlacedModel(
    id: string,
    name: string,
    roomId: string,
    source: ModelAttachmentSource,
    position: [number, number, number] = [0, 0, 0]
): MapPlacedModel {
    const fields = blankPlacedModel(id, name, roomId, {position, collider: {center: [0, 0, 0], size: [0, 0, 0]}});
    const attachment = readModelAttachments([{id, host: {kind: 'map'}, source, transform: identityModelTransform}], 'map')[0]!;
    return {...fields, source: attachment.source};
}

export function createImageBoard(
    id: string,
    name: string,
    roomId: string,
    image: PlacedModelImage,
    position: [number, number, number] = [0, 0, 0]
): MapPlacedModel {
    return {
        ...blankPlacedModel(id, name, roomId, {position}),
        image: deepCopyForgeJson(image),
        collider: {center: [0, 0, 0], size: [image.size[0], image.size[1], 0.05]}
    };
}

export function createTextSign(
    id: string,
    name: string,
    roomId: string,
    text: TextResourceContract,
    size: [number, number] = [2, 1],
    position: [number, number, number] = [0, 0, 0]
): MapPlacedModel {
    return {
        ...blankPlacedModel(id, name, roomId, {position}),
        sign: {size: [...size]},
        text: readTextResource(text),
        textStyle: {...defaultPlacedModelTextStyle, backgroundOpacity: 1},
        collider: {center: [0, 0, 0], size: [size[0], size[1], 0.05]}
    };
}

/** What export reads about one native model source: its library name, how its category may be used and its load route. */
interface PlacedModelPartFacts {
    name: string;
    use: ModelCategoryUse;
    binding: NativeModelBinding | null;
}
export type PlacedModelPartCatalog = (source: NativeModelSource) => PlacedModelPartFacts | undefined;

/** The model library's own data: the native parts projection and the library categories
 *  (`modelCategoryUse`, the one rule every picker uses). A source shared by several library entries is usable when
 *  any of them is a freely usable category. */
let placedModelParts: Promise<PlacedModelPartCatalog> | undefined;
export function loadPlacedModelPartCatalog(): Promise<PlacedModelPartCatalog> {
    return (placedModelParts ??= readPlacedModelPartCatalog().catch(error => {
        placedModelParts = undefined;
        throw error;
    }));
}
async function readPlacedModelPartCatalog(): Promise<PlacedModelPartCatalog> {
    const [library, cards] = await Promise.all([import('../model-parts-library.ts'), import('../library-cards.ts')]);
    const [, families] = await Promise.all([library.loadNativeModelParts(), cards.loadLibraryCards()]);
    const categories = new Map(families.flatMap(card => (card.preview ? [[card.id, card.category] as const] : [])));
    const facts = new Map<string, PlacedModelPartFacts>();
    for (const part of library.listModelLibraryParts()) {
        const category = categories.get(part.id);
        if (category === undefined) continue;
        const key = canonicalResourceJson(part.source),
            use = modelCategoryUse(category),
            prior = facts.get(key);
        const binding = part.runtimeReady && part.runtimeBinding ? part.runtimeBinding : null;
        if (!prior) facts.set(key, {name: library.modelLibrarySourcePart(part.source)?.name ?? part.name, use, binding});
        else facts.set(key, {name: prior.name, use: prior.use === 'free' || use === 'free' ? 'free' : prior.use, binding: prior.binding ?? binding});
    }
    return source => facts.get(canonicalResourceJson(source));
}

/** The load route of each model library part, for other compiled model assemblies (custom mission items). */
export async function placedModelBindingResolver(): Promise<NativeModelBindingResolver> {
    const parts = await loadPlacedModelPartCatalog();
    return source => parts(source)?.binding ?? null;
}

/** Every native leaf of a placed model, a workshop model expanded through its locked snapshot. */
async function placedModelLeaves(source: ModelAttachmentSource): Promise<NativeModelSource[]> {
    if (source.kind === 'native') return [source];
    return flattenComposedModel(await verifyComposedModel(source.snapshot)).parts.map(part => ({
        kind: 'native' as const,
        resource: part.resource,
        locator: part.locator,
        selection: part.selection
    }));
}

/** Each leaf is judged on its own; the first unusable leaf of each kind is named, never skipped. */
async function placedModelPartProblems(value: MapPlacedModel, catalog: PlacedModelPartCatalog): Promise<PlacedModelProblem[]> {
    if (!value.source) return [];
    const problems = leafProblems(await placedModelLeaves(value.source), catalog);
    if (value.source.kind === 'composed')
        for (const part of flattenComposedModel(await verifyComposedModel(value.source.snapshot)).roomParts)
            problems.push({path: 'source', code: 'part_not_ready', params: {part: part.locator.selection.childPath.at(-1)!}});
    return problems;
}
/** How a room decoration may go into the game, by the same per-leaf rule export applies: `appearance` (every part has an admitted
 *  load route; placed models are appearance-only), `unbound` (some part has no runtime binding yet) or `unusable` (a part is not a free
 *  model library part). Synchronous: the composed snapshot is flattened without re-verifying its hash, which export still does. */
export function roomDecorationUse(
    attachment: RoomModelAttachment,
    catalog: PlacedModelPartCatalog
): {state: 'appearance' | 'unbound' | 'unusable'; parts: string[]} {
    const flat = attachment.source.kind === 'native' ? null : flattenComposedModel(attachment.source.snapshot);
    const leaves: NativeModelSource[] = flat
        ? flat.parts.map(part => ({kind: 'native' as const, resource: part.resource, locator: part.locator, selection: part.selection}))
        : [attachment.source as NativeModelSource];
    const problems = leafProblems(leaves, catalog);
    // A part taken from a vanilla room has no admitted load route yet: it is not ready, never silently dropped.
    for (const part of flat?.roomParts ?? []) problems.push({path: 'source', code: 'part_not_ready', params: {part: part.locator.selection.childPath.at(-1)!}});
    return {
        state: !problems.length ? 'appearance' : problems.some(row => row.code !== 'part_not_ready') ? 'unusable' : 'unbound',
        parts: problems.map(row => String(row.params.part))
    };
}
function leafProblems(leaves: readonly NativeModelSource[], catalog: PlacedModelPartCatalog): PlacedModelProblem[] {
    const problems: PlacedModelProblem[] = [],
        named = new Set<string>();
    for (const leaf of leaves) {
        const facts = catalog(leaf),
            part = facts?.name ?? leaf.locator.resourceName.split('/').at(-1)!;
        const code = !facts ? 'part_unknown' : facts.use !== 'free' ? 'part_unusable' : !facts.binding ? 'part_not_ready' : null;
        if (code && !named.has(code + '\u0000' + part)) {
            named.add(code + '\u0000' + part);
            problems.push({path: 'source', code, params: {part}});
        }
    }
    return problems;
}

/** Where a placement sits in its prefab root, as the game reads it: the stored game coordinates, rotation as a quaternion. */
function placedModelPose(value: MapPlacedModel, shot: PlacedModelShotCollider) {
    return {
        position: [...value.position] as [number, number, number],
        rotation: unityQuaternion(value.rotation),
        scale: [...value.scale] as [number, number, number],
        collider: {center: [...value.collider.center] as [number, number, number], size: [...value.collider.size] as [number, number, number]},
        shotCollider: {enabled: shot.enabled, center: [...shot.center] as [number, number, number], size: [...shot.size] as [number, number, number]}
    };
}
async function composedPlacedModelContent(value: MapPlacedModel, parts: PlacedModelPartCatalog): Promise<CompiledModelContent> {
    return withPlacementAppearance(
        await compileModelAttachments([placedModelAttachment(value)], 'map', source => parts(source)?.binding ?? null),
        value.appearance
    );
}

/** Short stable id for one model attachment of a room, within the placed-model id grammar (at most 128 characters, no /).
 *  A map room scopes it by the map's room id. */
export function roomModelId(roomId: string, attachmentId: string): string {
    let a = 0x811c9dc5,
        b = 0x01000193;
    for (const char of roomId + '\n' + attachmentId) {
        const code = char.codePointAt(0)!;
        a = Math.imul(a ^ code, 0x01000193) >>> 0;
        b = Math.imul(b ^ code, 0x5bd1e995) >>> 0;
    }
    return 'room-model-' + a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
}
/** A room's model attachment as an appearance-only placement. The room editor poses it in game coordinates like the map, so the pose is
 *  copied; only the rotation is written as Unity Euler degrees. */
export function roomAttachmentPlacedModel(roomScope: string, roomName: string, roomId: string, attachment: RoomModelAttachment): MapPlacedModel {
    const {
        position,
        rotation: [qx, qy, qz, qw],
        scale
    } = attachment.transform;
    const model = createSourcePlacedModel(roomModelId(roomScope, attachment.id), roomName, roomId, attachment.source, [position[0], position[1], position[2]]);
    const {model: _model, source: _source, appearance: _appearance, image: _image, sign: _sign, ...fields} = model;
    return {
        ...fields,
        source: deepCopyForgeJson(attachment.source),
        rotation: unityEulerDegrees([qx, qy, qz, qw]),
        scale: [scale[0]!, scale[1]!, scale[2]!],
        ...(attachment.appearance ? {appearance: deepCopyForgeJson(attachment.appearance)} : {})
    };
}
/** The decorations every map room gets from its room definition, as placements. Map 3D and the checks read this; export builds the same
 *  rows through `roomAttachmentPlacedModel`, so what the author sees is what is exported. */
export function roomDecorationModels(
    rooms: readonly {id: string; name: string; reference?: ResourceReference}[],
    attachmentsOf: (reference: ResourceReference) => readonly RoomModelAttachment[] | undefined
): MapPlacedModel[] {
    return rooms.flatMap(room =>
        (room.reference ? (attachmentsOf(room.reference) ?? []) : []).map(attachment => roomAttachmentPlacedModel(room.id, room.name, room.id, attachment))
    );
}
/** A placed map room whose room definition carries models: its map room id, the room work and that work's model attachments. */
export interface FurnishedRoom {
    roomId: string;
    work: {id: string; name: string};
    attachments: readonly RoomModelAttachment[];
}
export const roomFurnishingDocumentPath = mapPluginFolder + '/forge/room-furnishings.forge';
/** Room furnishings (I-RESOLVE): each room definition's models are one file named by the SHA-256 of its bytes
 *  (`forge/resources/<sha256>.furnishing.forge`: the room work's id and name, per model its id, room-local pose, flattened content and, for a solid model, `collision: 'native'`),
 *  so a room two maps use is one file. `room-furnishings.forge` names per placed room its id, level, room and furnishing hash;
 *  ForgeMap places each model as `<model id>@<row id>`. Every part passes the same per-leaf check as a placed model. */
export async function collectRoomFurnishingFiles(
    levels: readonly {reference: string; rooms: ReadonlyMap<string, PlacementRoom>; furnished: readonly FurnishedRoom[]}[],
    catalog?: PlacedModelPartCatalog
): Promise<Record<string, string>> {
    const files: Record<string, string> = {},
        rows: {id: string; level: string; room: RuntimeRoomLocator; sha256: string}[] = [];
    const shot = {...defaultPlacedModelShotCollider};
    let parts = catalog;
    for (const level of levels)
        for (const room of level.furnished) {
            const placed = level.rooms.get(room.roomId);
            if (!placed || !room.attachments.length) continue;
            parts ??= await loadPlacedModelPartCatalog();
            const models = [];
            for (const attachment of room.attachments) {
                const model = {...roomAttachmentPlacedModel(room.roomId, room.work.name, room.roomId, attachment), id: attachment.id};
                const problems = await placedModelPartProblems(model, parts);
                if (problems.length)
                    throw Error(
                        t('mapPlacedModel.exportInvalid', {level: level.reference, problems: problems.map(row => placedModelProblemText(row)).join('; ')})
                    );
                const {position, rotation, scale} = placedModelPose(model, shot);
                models.push({
                    id: attachment.id,
                    position,
                    rotation,
                    scale,
                    content: await composedPlacedModelContent(model, parts),
                    ...(attachment.collision ? {collision: attachment.collision} : {})
                });
            }
            const text = JSON.stringify({schemaVersion: formatVersion, id: room.work.id, name: room.work.name, models}) + '\n',
                sha256 = sha256Text(text);
            files[`${mapPluginFolder}/forge/resources/${sha256}${furnishingFileExtension}`] = text;
            rows.push({id: roomModelId(level.reference, room.roomId), level: level.reference, room: deepCopyForgeJson(placed.locator), sha256});
        }
    if (rows.length) files[roomFurnishingDocumentPath] = JSON.stringify({schemaVersion: formatVersion, rooms: rows}) + '\n';
    return files;
}
/** The placement's colour and glow cover every part; a part's own look stays only where the placement leaves it unset. */
function withPlacementAppearance(content: CompiledModelContent, appearance: ModelPartAppearance | undefined): CompiledModelContent {
    if (!appearance) return content;
    const painted = <P extends {appearance?: ModelPartAppearance}>(part: P): P => {
        const look = nestedModelAppearance(appearance, part.appearance);
        return {...part, ...(look ? {appearance: look} : {})};
    };
    return {
        ...content,
        modelAssemblies: content.modelAssemblies.map(assembly => ({
            ...assembly,
            parts: assembly.parts.map(painted),
            ...(assembly.importedParts ? {importedParts: assembly.importedParts.map(painted)} : {})
        }))
    };
}

function invalid(level: PlacedModelLevel, problems: readonly PlacedModelProblem[]): Error {
    return Error(t('mapPlacedModel.exportInvalid', {level: level.id, problems: problems.map(row => placedModelProblemText(row)).join('; ')}));
}

/** Game export of every placed object. Room parts, images and signs go to placed-models.forge; model-library parts and
 *  workshop models are flattened to admitted native parts in composed-models.forge, which every peer loads the
 *  same way from the installed package. */
export async function collectPlacedModelDocuments(
    levels: readonly PlacedModelLevel[],
    imageHashes?: ReadonlyMap<string, string>,
    catalog?: PlacedModelPartCatalog
): Promise<Record<string, string>> {
    const models: PlacedModelPackageRow[] = [],
        composed: ComposedPlacedModelPackageRow[] = [],
        seen = new Set<string>();
    let parts = catalog;
    for (const level of levels) {
        // Export already owns the compiled room locators. Validate against that proven identity instead of
        // expecting the saved MapRoom to carry the compile-only zone coordinates.
        const rooms = [...level.rooms.entries()].map(([id, {locator}]) => ({
            id,
            zoneId: locator.zoneAuthorId,
            reference: locator.room,
            sourcePrefab: locator.sourcePrefab,
            nativeZone: locator
        }));
        const problems = placedModelIssues({rooms, placedModels: level.project.placedModels, images: level.project.images});
        if (problems.length) throw invalid(level, problems);
        const ruleProblems = placedModelRuleIssues({
            zones: [...new Set(rooms.map(row => row.zoneId))].map(id => ({id})),
            placedModelRules: level.project.placedModelRules
        });
        if (ruleProblems.length) throw invalid(level, ruleProblems);
        const shotModels = placedModelsWithShotBehavior({id: level.project.id ?? level.id, behaviors: level.project.behaviors, mounts: level.project.mounts});
        for (const value of level.project.placedModels ?? []) {
            if (seen.has(value.id)) throw Error(t('mapPlacedModel.exportDuplicate', {id: value.id}));
            seen.add(value.id);
            const room = level.rooms.get(value.roomId);
            if (!room) throw Error(`Placed model room is unavailable: ${value.roomId}`);
            const text = value.text ? readTextResource(value.text) : undefined;
            const head = {id: value.id, level: level.reference, room: deepCopyForgeJson(room.locator)};
            const shot = effectivePlacedModelShotCollider(value, shotModels);
            const pose = placedModelPose(value, shot);
            const tail = {
                ...(text ? {text: textResourceLiteral(text)} : {}),
                ...(value.textStyle ? {textStyle: deepCopyForgeJson(value.textStyle)} : {}),
                ...(value.group ? {group: value.group} : {})
            };
            if (value.source) {
                parts ??= await loadPlacedModelPartCatalog();
                const partProblems = await placedModelPartProblems(value, parts);
                if (partProblems.length) throw invalid(level, partProblems);
                composed.push({...head, ...pose, content: await composedPlacedModelContent(value, parts), ...tail});
                continue;
            }
            const pngSha256 = value.image ? imageHashes?.get(customImageKey(value.image.reference)) : undefined;
            if (value.image && !pngSha256) continue; // A deleted picture has no file: the board is an empty spot, listed by the export; assertBehaviorTargetsSurvive stops the one case that cannot run.
            // The package row is the same shape for every picture source; how a preview was made stays in the work.
            models.push({
                ...head,
                ...(value.sign
                    ? {sign: deepCopyForgeJson(value.sign)}
                    : value.image
                      ? {image: {reference: deepCopyForgeJson(value.image.reference), size: [...value.image.size], pngSha256: pngSha256!}}
                      : {model: {...value.model!}}),
                ...pose,
                ...tail
            });
        }
        // A random model rule exports one instance slot per piece it may place. Each slot is a composed placement of its
        // own (the assembly id is the slot id); the room is only a valid locator for the document, because ForgeMap decides
        // the real spot from the zone's big-item points once the level has generated.
        for (const rule of level.project.placedModelRules ?? []) {
            const [roomId, room] =
                [...level.rooms.entries()].find(([, row]) => rule.zoneIds.includes(row.locator.zoneAuthorId)) ??
                (() => {
                    throw Error(t('mapPlacedModel.exportRuleNoRoom', {level: level.id, name: rule.name}));
                })();
            parts ??= await loadPlacedModelPartCatalog();
            for (let slot = 0; slot < rule.count; slot++) {
                const id = placedModelRuleSlotId(rule.id, slot);
                if (seen.has(id)) throw Error(t('mapPlacedModel.exportDuplicate', {id}));
                seen.add(id);
                // The slot's own pose is a placeholder (ForgeMap moves it to the spot it picks): the room centre.
                const model = createSourcePlacedModel(id, rule.name, roomId, rule.source, [...room.center]);
                if (rule.appearance) (model as PlacedSourceModel).appearance = deepCopyForgeJson(rule.appearance);
                if (slot === 0) {
                    const partProblems = await placedModelPartProblems(model, parts);
                    if (partProblems.length) throw invalid(level, partProblems);
                }
                composed.push({
                    id,
                    level: level.reference,
                    room: deepCopyForgeJson(room.locator),
                    ...placedModelPose(model, effectivePlacedModelShotCollider(model, new Set(shotModels.has(rule.id) ? [id] : []))),
                    content: await composedPlacedModelContent(model, parts)
                });
            }
        }
    }
    return {
        [mapPlacedModelDocumentPath]: jsonFileText({schemaVersion: formatVersion, models}),
        ...(composed.length ? {[mapComposedModelDocumentPath]: jsonFileText({schemaVersion: formatVersion, models: composed})} : {})
    };
}
/** The files of every imported model the package uses, through the one shared writer (`importedModelUseFiles`): the level placements and
 *  random-model rules, `models` (the compiled model attachments of the authored enemy variants the package carries) and `attachments` (the
 *  model attachments of the weapons it owns). A deleted model stays out; its placement stays in the documents and the game skips what has no file. */
export async function collectImportedModelFiles(
    levels: readonly PlacedModelLevel[],
    pluginFolder: string,
    resources?: ExportResources,
    models: readonly CompiledModelContent[] = [],
    attachments: readonly {source: ModelAttachmentSource}[] = []
): Promise<Record<string, string | Uint8Array>> {
    const uses = compiledImportedModelUses(models);
    const add = (source: ModelAttachmentSource | undefined, name?: string) => {
        if (source?.kind !== 'composed') return;
        for (const part of flattenComposedModel(source.snapshot).importedParts)
            uses.push({reference: part.resource, snapshot: part.snapshot ?? (name ? {name} : undefined)});
    };
    for (const level of levels) {
        for (const value of level.project.placedModels ?? []) add(value.source, value.name);
        for (const rule of level.project.placedModelRules ?? []) add(rule.source, rule.name);
    }
    for (const attachment of attachments) add(attachment.source);
    return importedModelUseFiles(uses, pluginFolder, resources);
}
/** The rule's one refusal: a behavior points at an object that only consisted of deleted resources, so the work really cannot run.
 *  Everything else with a deleted resource is an empty spot and exports. */
export function assertBehaviorTargetsSurvive(levels: readonly PlacedModelLevel[], ledger: ResourceLedger): void {
    const problems = behaviorTargetPlacements(levels)
        .filter(row => row.sets.some(set => set.every(id => ledger.isGone(id))))
        .map(row => t('mapPlacedModel.behaviorTargetRemoved', {name: row.name}));
    if (problems.length) throw Error(problems.join('\n'));
}
/** The placements a behavior or task points at whose look is only imported resources: each `sets` entry is a group of resource ids that,
 *  all gone, leave nothing to show. Which ids are gone is known only when the export reads the bytes (`ResourceLedger`), so the export asks
 *  `assertBehaviorTargetsSurvive` and the check only lists these. */
export function behaviorTargetPlacements(levels: readonly Pick<PlacedModelLevel, 'id' | 'project'>[]): {name: string; sets: string[][]}[] {
    const rows: {name: string; sets: string[][]}[] = [];
    const importedOnly = (source: ModelAttachmentSource | undefined): string[] => {
        if (source?.kind !== 'composed') return [];
        const flat = flattenComposedModel(source.snapshot);
        return !flat.parts.length && !flat.roomParts.length ? flat.importedParts.map(part => part.resource.id) : [];
    };
    for (const level of levels) {
        const targets = placedModelsWithShotBehavior({id: level.project.id ?? level.id, behaviors: level.project.behaviors, mounts: level.project.mounts});
        for (const point of level.project.interactionPoints ?? []) if (point.appearance?.placedModelId) targets.add(point.appearance.placedModelId);
        for (const value of level.project.placedModels ?? []) {
            if (!targets.has(value.id)) continue;
            const sets = [importedOnly(value.source), value.image && !value.image.preview ? [value.image.reference.id] : []].filter(set => set.length);
            if (sets.length) rows.push({name: value.name, sets});
        }
        for (const rule of level.project.placedModelRules ?? []) {
            const set = importedOnly(rule.source);
            if (targets.has(rule.id) && set.length) rows.push({name: rule.name, sets: [set]});
        }
    }
    return rows;
}
