import {t as englishErrorText} from '../shared/i18n/i18n.ts';
import type {NativeRoomTemplate} from './map/map-types.ts';
import {assertForgeJson, isRecord, isFiniteNumber} from './json.ts';

export interface ReviewActionSource {
    name: string;
    category: string;
    file: string;
    revision: string;
    duration: number;
    /** Keyframes in the action file; `duration` is the time of the last one. */
    frames: number;
    label?: string;
    /** A meme action's own clip for a prisoner other than the default one (a body-volume fit per prisoner). */
    characters?: Record<string, {file: string; revision: string}>;
    /** Published by the player controller's layer masks: the only joints the game plays (a hand layer's fingers). */
    joints?: string[];
    /** With `joints`: the full-body weapon-holding idle whose first frame holds every other joint. */
    base?: string;
    /** Set when the clip has no pose of its own, e.g. an additive first-person layer; full-body models do not list it. */
    excluded?: string;
}
interface ReviewActionLibraryReference {
    file: string;
    revision: string;
    count: number;
}
interface ReviewModelIdentity {
    id: string;
    name: string;
    actorId?: string;
    assetId?: string;
    category?: string;
    group?: string;
    primaryRenderPurpose?: string;
    aliases?: unknown;
    itemIds?: unknown;
}
export interface ReviewModel extends ReviewModelIdentity {
    revision: string;
    level: string;
    status: string;
    available: boolean;
    bytes: number;
    /** The Low file's size as served for previews. */
    previewBytes?: number;
    triangles: number;
    drawParts?: number;
    materials?: number;
    skins?: number;
    joints?: number;
    textureCount?: number;
    textureMax?: number;
    textureBytes?: number;
    decodedTextureBytes?: number;
    gpuTextureBytes?: number;
    animations?: string[];
    thumbnail?: string;
    textures?: string[];
    sourceActions?: ReviewActionSource[];
    sourceActionLibrary?: ReviewActionLibraryReference;
    sourceAnimationPresets?: Record<string, string>;
    sourceAnimationDefault?: string;
    roomTemplate?: never;
}
interface ReviewRoomTemplate extends NativeRoomTemplate {
    geometryHash: string;
    detail: string;
}
export interface ReviewRoomModel extends ReviewModelIdentity {
    category: 'grouped-room' | 'room';
    available: true;
    thumbnail?: string;
    roomTemplate: ReviewRoomTemplate;
}
export interface ReviewFamily<T extends ReviewModelIdentity = ReviewModelIdentity> {
    id: string;
    name: string;
    model: T;
    variants: T[];
    levels: Record<string, T | undefined>;
    available: boolean;
}
const stringArray = (value: unknown): value is string[] => Array.isArray(value) && value.every(item => typeof item === 'string');
const optionalString = (value: unknown): boolean => value === undefined || typeof value === 'string';
const optionalNumber = (value: unknown): boolean => value === undefined || isFiniteNumber(value);
export const reviewAction = (value: unknown): value is ReviewActionSource =>
    isRecord(value) &&
    ['name', 'category', 'file', 'revision'].every(key => typeof value[key] === 'string') &&
    ['duration', 'frames'].every(key => typeof value[key] === 'number' && Number.isFinite(value[key])) &&
    (value.characters === undefined ||
        (isRecord(value.characters) &&
            Object.values(value.characters).every(entry => isRecord(entry) && typeof entry.file === 'string' && typeof entry.revision === 'string'))) &&
    optionalString(value.label) &&
    optionalString(value.excluded) &&
    (value.joints === undefined ? value.base === undefined : stringArray(value.joints) && typeof value.base === 'string');
const reviewModel = (value: unknown): value is ReviewModel => {
    if (
        !isRecord(value) ||
        !['id', 'name', 'revision', 'level', 'status', 'group', 'category'].every(key => typeof value[key] === 'string') ||
        typeof value.available !== 'boolean' ||
        !['bytes', 'triangles'].every(key => typeof value[key] === 'number' && Number.isFinite(value[key]))
    )
        return false;
    if (!['actorId', 'assetId', 'primaryRenderPurpose', 'thumbnail', 'sourceAnimationDefault'].every(key => optionalString(value[key]))) return false;
    if (
        !['drawParts', 'materials', 'skins', 'joints', 'textureCount', 'textureMax', 'textureBytes', 'decodedTextureBytes', 'gpuTextureBytes'].every(key =>
            optionalNumber(value[key])
        )
    )
        return false;
    if ((value.animations !== undefined && !stringArray(value.animations)) || (value.textures !== undefined && !stringArray(value.textures))) return false;
    if (value.sourceActions !== undefined && (!Array.isArray(value.sourceActions) || !value.sourceActions.every(reviewAction))) return false;
    if (
        value.sourceActionLibrary !== undefined &&
        (!isRecord(value.sourceActionLibrary) ||
            typeof value.sourceActionLibrary.file !== 'string' ||
            typeof value.sourceActionLibrary.revision !== 'string' ||
            typeof value.sourceActionLibrary.count !== 'number')
    )
        return false;
    if (
        value.sourceAnimationPresets !== undefined &&
        (!isRecord(value.sourceAnimationPresets) || !Object.values(value.sourceAnimationPresets).every(entry => typeof entry === 'string'))
    )
        return false;
    return true;
};
export function parseReviewModels(value: unknown): ReviewModel[] {
    if (!Array.isArray(value) || !value.every(reviewModel)) throw Error(englishErrorText('authoringMessages.englisherrors.cardReferenceData'));
    assertForgeJson(value, 'review model catalog');
    return value;
}

// Insertion order is shared by category navigation and the virtualized collection.
export const categories = {
    characters: 'review.category.characters',
    sleepers: 'review.category.sleepers',
    scouts: 'review.category.scouts',
    chargers: 'review.category.chargers',
    shadows: 'review.category.shadows',
    nightmares: 'review.category.nightmares',
    crawlers: 'review.category.crawlers',
    airborne: 'review.category.airborne',
    objectives: 'review.category.objectives',
    keys: 'review.category.keys',
    weapons: 'review.category.weapons',
    tools: 'review.category.tools',
    supplies: 'review.category.supplies',
    consumables: 'review.category.consumables',
    components: 'review.category.components',
    'item-components': 'review.category.itemComponents',
    'character-parts': 'review.category.characterParts',
    'enemy-parts': 'review.category.enemyParts',
    'grouped-room': 'review.category.groupedRoom',
    room: 'review.category.room',
    prefabs: 'review.category.prefabs',
    fixtures: 'review.category.fixtures',
    storage: 'review.category.storage',
    doors: 'review.category.doors',
    hazards: 'review.category.hazards',
    'deformable-props': 'review.category.deformableProps',
    environment: 'review.category.environment',
    'shadow-geometry': 'review.category.shadowGeometry',
    'inactive-models': 'review.category.inactiveModels',
    'generation-only-prefabs': 'review.category.generationOnlyPrefabs',
    collision: 'review.category.collision',
    particles: 'review.category.particles',
    unreferenced: 'review.category.unreferenced',
    'architecture-props': 'review.category.architectureProps',
    'architecture-structure': 'review.category.architectureStructure',
    'architecture-pipes': 'review.category.architecturePipes',
    'architecture-frames': 'review.category.architectureFrames',
    'architecture-stairs': 'review.category.architectureStairs',
    'architecture-platforms': 'review.category.architecturePlatforms',
    'architecture-walls': 'review.category.architectureWalls',
    'architecture-ceilings': 'review.category.architectureCeilings',
    'architecture-floors': 'review.category.architectureFloors',
    floors: 'review.category.floors',
    terrain: 'review.category.terrain',
    'architecture-terrain': 'review.category.architectureTerrain'
};
/** Return the existing category's key without fixing a language or duplicating its copy table. */
export function reviewCategoryTranslationKey(category: keyof typeof categories) {
    return categories[category as keyof typeof categories];
}
/** Categories of technical assets that can never enter the game: shadow helpers, natively disabled models, whole prefabs whose look only level generation builds,
 *  collision and particle meshes, and models nothing references. */
const technicalCategories: readonly string[] = ['shadow-geometry', 'inactive-models', 'generation-only-prefabs', 'collision', 'particles', 'unreferenced'];
/** How a model category may be used: freely (enemy parts and enemy shapes included, as static decoration with no AI, damage or
 *  movement) or as a technical asset (never usable). */
export type ModelCategoryUse = 'free' | 'technical';
/** The one rule behind every model picker, the model library page and every count: technical assets are not offered for use
 *  anywhere; callers decide only how to show them, not whether they may be added. */
export const modelCategoryUse = (category: string): ModelCategoryUse => (technicalCategories.includes(category) ? 'technical' : 'free');
export const categoryGroups = [
    {
        label: 'review.categoryGroup.charactersEnemies',
        ids: ['characters', 'sleepers', 'scouts', 'chargers', 'shadows', 'nightmares', 'crawlers', 'airborne', 'character-parts', 'enemy-parts']
    },
    {label: 'review.categoryGroup.equipmentItems', ids: ['objectives', 'keys', 'weapons', 'tools', 'supplies', 'consumables', 'components', 'item-components']},
    {
        label: 'review.categoryGroup.roomsEnvironment',
        ids: [
            'grouped-room',
            'room',
            'prefabs',
            'fixtures',
            'storage',
            'doors',
            'hazards',
            'deformable-props',
            'environment',
            'architecture-props',
            'architecture-structure',
            'architecture-pipes',
            'architecture-frames',
            'architecture-stairs',
            'architecture-platforms',
            'architecture-walls',
            'architecture-ceilings',
            'architecture-floors',
            'floors',
            'terrain',
            'architecture-terrain'
        ]
    },
    {label: 'review.categoryGroup.technicalSourceAssets', ids: [...technicalCategories]}
];
// Idle samples used by the corresponding playback animation handles.
export const idleClips: Record<string, string> = {
    mother: 'CF_Idle_A',
    'big-mother': 'CF_Idle_A',
    'mega-mother': 'CF_Idle_A',
    tank: 'Idle_Active',
    'immortal-tank': 'Enemy_Exploader_Idle_A'
};
export function categoryOf(model: ReviewModelIdentity) {
    const id = familyId(model);
    if (model.primaryRenderPurpose === 'shadow-only') return 'shadow-geometry';
    if (model.primaryRenderPurpose === 'disabled') return 'inactive-models';
    if (model.category && Object.hasOwn(categories, model.category)) return model.category;
    if (model.group === 'characters') return 'characters';
    if (['flyer', 'big-flyer', 'squid'].includes(id)) return 'airborne';
    if (/mother|tank|snatcher/.test(id)) return 'crawlers';
    if (id.startsWith('nightmare')) return 'nightmares';
    if (id.includes('shadow')) return 'shadows';
    if (id.includes('charger')) return 'chargers';
    if (id.includes('scout')) return 'scouts';
    return 'sleepers';
}
export const familyId = (model: ReviewModelIdentity) => model.actorId || model.assetId || model.id;
export const detailLevels = {low: 'review.detail.low', original: 'review.detail.original'};
// Complete furnished geomorphs share the workshop's structural-family identity.
// Area subsets are not additional complete-room choices.
export function roomFamilies(value: unknown): ReviewFamily<ReviewRoomModel>[] {
    if (!isRecord(value) || !Array.isArray(value.templates)) throw Error(englishErrorText('authoringMessages.englisherrors.cardReferenceData'));
    const templates = value.templates.filter(
        (template): template is ReviewRoomTemplate =>
            isRecord(template) &&
            typeof template.id === 'string' &&
            typeof template.name === 'string' &&
            typeof template.kind === 'string' &&
            typeof template.geometryHash === 'string' &&
            typeof template.detail === 'string' &&
            optionalString(template.familyId) &&
            optionalString(template.libraryCategory) &&
            (template.thumbnail === undefined || template.thumbnail === null || typeof template.thumbnail === 'string')
    );
    if (templates.length !== value.templates.length) throw Error(englishErrorText('authoringMessages.englisherrors.cardReferenceData'));
    assertForgeJson(value, 'review room catalog');
    const representatives = new Map<string, ReviewRoomTemplate>();
    for (const template of templates) {
        const key = template.familyId || template.id;
        if (!representatives.has(key)) representatives.set(key, template);
    }
    return [...representatives.values()].map(template => {
        const model: ReviewRoomModel = {
            id: template.id,
            name: template.name,
            category: template.libraryCategory === 'module' ? 'grouped-room' : 'room',
            available: true,
            ...(template.thumbnail ? {thumbnail: template.thumbnail} : {}),
            roomTemplate: template
        };
        return {id: model.id, name: model.name, model, variants: [model], levels: {}, available: true};
    });
}
export function modelFamilies<T extends ReviewModelIdentity & {revision: string; level: string; available: boolean}>(models: readonly T[]): ReviewFamily<T>[] {
    const grouped = new Map<string, {id: string; variants: T[]}>();
    for (const model of models) {
        const id = familyId(model);
        if (!grouped.has(id)) grouped.set(id, {id, variants: []});
        grouped.get(id)!.variants.push(model);
    }
    return [...grouped.values()].map(family => {
        const name = family.variants[0].name.replace(/\s+[·路]\s+(?:\d+K\s+)?(?:low|original).*$/i, '');
        const levels: Record<string, T | undefined> = {};
        for (const model of family.variants) {
            if (!model.available) continue;
            if (!Object.hasOwn(detailLevels, model.level)) throw Error(englishErrorText('authoringMessages.englisherrors.cardReferenceData'));
            if (levels[model.level]) throw Error(englishErrorText('authoringMessages.englisherrors.cardReferenceData'));
            levels[model.level] = model;
        }
        const model = levels.low || levels.original || family.variants[0];
        return {id: family.id, name, variants: family.variants, levels, model, available: family.variants.some(value => value.available)};
    });
}
