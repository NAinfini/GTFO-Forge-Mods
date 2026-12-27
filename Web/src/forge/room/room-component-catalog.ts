import {formatVersion} from '../forge-version.ts';
import english from '../../../locales/en/roomEditorPage.json' with {type: 'json'};
import chinese from '../../../locales/zh/roomEditorPage.json' with {type: 'json'};
import {isRecord, isFiniteNumber} from '../json.ts';
import {defineDataResource, getCurrentDataResourceLoader} from '../lib/data-resource.ts';

export type RoomComponentClass = 'functional' | 'appearance' | 'unknown';
export type RoomComponentTagGroup = 'class' | 'region' | 'use' | 'size' | 'collision';
interface RoomComponentTagDefinition {
    id: string;
    group: RoomComponentTagGroup;
    nameKey: string;
    nativeName?: string;
}
type RoomComponentSource = {kind: 'recipe'; recipeId: string; sourcePaths: string[]} | {kind: 'native'; assetId: string} | {kind: 'prefab'; prefabRoot: string};
export interface RoomComponentBounds {
    minimum: [number, number, number];
    maximum: [number, number, number];
    largestSide: number;
}
/** The vanilla `LG_PrefabSpawner` a blank room clones for this component: `prefab` is the geomorph holding it, `spawner` its
 *  hierarchy path there, `natural` its transform in that geomorph (Unity Euler degrees) and `bounds` the prefab root's own
 *  render and collision boxes. */
interface RoomComponentBinding {
    prefab: string;
    spawner: string;
    /** Set when `prefab` is a marker prefab: the room in the same shard whose resource set loads it with the level. */
    loadedWith?: string;
    /** Published room model asset ids whose meshes this prefab renders (its preview); may be empty. */
    models: string[];
    natural: {position: [number, number, number]; rotation: [number, number, number]; scale: [number, number, number]};
    bounds: {render: RoomComponentBounds | null; collision: RoomComponentBounds | null};
    /** The spawned prefab root: names its drawn meshes' resource (room-component-draws.ts). */
    prefabRoot: string;
    /** The one entry listed for this spawner. The game clones the whole prefab, so every other entry bound to it is one of its meshes. */
    component: string;
}
export interface RoomComponentEntry {
    id: string;
    source: RoomComponentSource;
    class: RoomComponentClass;
    tagIds: string[];
    nameKey?: string;
    nativeName?: string;
    aliasKeys: string[];
    addability: {blank: boolean; native: boolean; reasonKey?: string};
    bounds?: RoomComponentBounds;
    category?: string;
    binding?: RoomComponentBinding;
    /** Floor, platform or stairs with collision: players and enemies can stand on it. */
    walkable: boolean;
    /** A native component's mesh is stored in the model library as the renderer's raw vertices (the game's centimetre units, no node
     *  transform). `geometry` is the row-major 3x4 matrix, from the prefab's own hierarchy, that takes them into the prefab root's space in
     *  metres; pass it as the part's `geometryTransform`. Native components only. */
    geometry?: readonly number[];
    /** How many renderers the game draws for the component's spawned prefab have a mesh the library publishes, and the first one's model (its
     *  card picture). The rows themselves load on demand (room-component-draws.ts). Set for a prefab component, and for a native component whose
     *  prefab draws more than its own mesh; absent when none is published. */
    drawCount?: number;
    drawPreview?: string;
    /** A native mesh's own bounds (its raw vertices, in Unity's frame). A vanilla node that is the renderer itself draws the mesh in its own frame
     *  (the part's `geometry`), and is measured by these. */
    meshBounds?: RoomComponentBounds;
    /** The only side a one-sided mesh is drawn from, a unit axis in the component's own frame; absent when it is drawn from both. */
    front?: [number, number, number];
}
/** One renderer a prefab draws: the library model and its matrix (as `geometry`), in hierarchy order; a mesh used twice is listed twice. */
export interface RoomComponentDraw {
    assetId: string;
    geometry: readonly number[];
}
interface RoomComponentFilter {
    query?: string;
    tagIds?: readonly string[];
}
interface RoomComponentSizeThresholds {
    metric: string;
    small: {maximumExclusive: number};
    medium: {minimumInclusive: number; maximumInclusive: number};
    large: {minimumExclusive: number};
}
interface RoomComponentCoverage {
    nativeModels: number;
    nativeUnknownClass: number;
    nativeUnknownCollision: number;
    nativeWithoutRegion: number;
    recipeRows: number;
    detailColliderStatuses: string[];
}

const projectionPath = 'data/catalogs/room-components.json';
const catalogTarget: RoomComponentEntry[] = [],
    tagsTarget: RoomComponentTagDefinition[] = [];
const assetTarget = new Map<string, RoomComponentEntry>(),
    idTarget = new Map<string, RoomComponentEntry>();
const locatorTarget = new Map<string, RoomComponentEntry>(),
    loadedWithTarget = new Map<string, string>();
const tagsById = new Map<string, RoomComponentTagDefinition>();
interface RoomComponentProjection {
    entries: RoomComponentEntry[];
    tags: RoomComponentTagDefinition[];
    sizeThresholds: RoomComponentSizeThresholds;
    coverage: RoomComponentCoverage;
}
let activeProjection: RoomComponentProjection | undefined;
const initializedContexts = new WeakSet<object>();

function requireLoaded(): void {
    activateProjection(projection.get());
}
const guardedArray = <T>(target: T[]): readonly T[] =>
    new Proxy(target, {
        get(value, key, receiver) {
            requireLoaded();
            return Reflect.get(value, key, receiver);
        }
    });
const guardedMap = <K, V>(target: Map<K, V>): ReadonlyMap<K, V> =>
    new Proxy(target, {
        get(value, key) {
            requireLoaded();
            const member = Reflect.get(value, key, value);
            return typeof member === 'function' ? member.bind(value) : member;
        }
    });

export const roomComponentCatalog = guardedArray(catalogTarget);
export const roomComponentTags = guardedArray(tagsTarget);
export const roomComponentByAssetId = guardedMap(assetTarget);
export const roomComponentById = guardedMap(idTarget);

const locatorKey = (prefab: string, spawner: string) => prefab.toLowerCase() + '\n' + spawner;
/** The published room whose resource set brings this marker prefab into a level; undefined for a prefab that loads itself. */
export function roomPrefabLoadedWith(prefab: string): string | undefined {
    requireLoaded();
    return loadedWithTarget.get(prefab.toLowerCase());
}
/** The catalog component listed for this vanilla spawner. */
export function roomComponentByLocator(prefab: string, spawner: string): RoomComponentEntry | undefined {
    requireLoaded();
    return locatorTarget.get(locatorKey(prefab, spawner));
}

const invalid = (at: string) => Error('Invalid room component projection: ' + at);
const requiredString = (value: unknown, at: string): string => {
    if (typeof value !== 'string' || !value) throw invalid(at);
    return value;
};
const stringList = (value: unknown, at: string): string[] => {
    if (!Array.isArray(value) || !value.every(item => typeof item === 'string' && item.length > 0)) throw invalid(at);
    return value;
};
const finite = (value: unknown, at: string): number => {
    if (typeof value !== 'number' || !Number.isFinite(value)) throw invalid(at);
    return value;
};
const vector = (value: unknown, at: string): [number, number, number] => {
    if (!Array.isArray(value) || value.length !== 3) throw invalid(at);
    return [finite(value[0], at), finite(value[1], at), finite(value[2], at)];
};
function packedBounds(value: unknown, at: string): RoomComponentBounds | null {
    if (value === null) return null;
    if (!Array.isArray(value) || value.length !== 7 || !value.every(item => isFiniteNumber(item))) throw invalid(at);
    return {minimum: [value[0], value[1], value[2]], maximum: [value[3], value[4], value[5]], largestSide: value[6]};
}
function packedGeometry(value: unknown, at: string): readonly number[] {
    if (!Array.isArray(value) || value.length !== 12 || !value.every(item => isFiniteNumber(item))) throw invalid(at);
    return value;
}
function readSizeThresholds(value: unknown): RoomComponentSizeThresholds {
    if (!isRecord(value) || !isRecord(value.small) || !isRecord(value.medium) || !isRecord(value.large)) throw invalid('sizeThresholds');
    return {
        metric: requiredString(value.metric, 'sizeThresholds.metric'),
        small: {maximumExclusive: finite(value.small.maximumExclusive, 'sizeThresholds.small.maximumExclusive')},
        medium: {
            minimumInclusive: finite(value.medium.minimumInclusive, 'sizeThresholds.medium.minimumInclusive'),
            maximumInclusive: finite(value.medium.maximumInclusive, 'sizeThresholds.medium.maximumInclusive')
        },
        large: {minimumExclusive: finite(value.large.minimumExclusive, 'sizeThresholds.large.minimumExclusive')}
    };
}
function count(value: unknown, at: string): number {
    if (!Number.isSafeInteger(value) || Number(value) < 0) throw invalid(at);
    return Number(value);
}
function readCoverage(value: unknown): RoomComponentCoverage {
    if (!isRecord(value)) throw invalid('coverage');
    return {
        nativeModels: count(value.nativeModels, 'coverage.nativeModels'),
        nativeUnknownClass: count(value.nativeUnknownClass, 'coverage.nativeUnknownClass'),
        nativeUnknownCollision: count(value.nativeUnknownCollision, 'coverage.nativeUnknownCollision'),
        nativeWithoutRegion: count(value.nativeWithoutRegion, 'coverage.nativeWithoutRegion'),
        recipeRows: count(value.recipeRows, 'coverage.recipeRows'),
        detailColliderStatuses: stringList(value.detailColliderStatuses, 'coverage.detailColliderStatuses')
    };
}

/** Reads `forge-room-components`. `entries[i]` is `[source, class, tags, name, nativeName, aliases, addability, reason, bounds,
 *  category, part, walkable, geometry, front, meshBounds, draws]`; `source` is a model asset id, `[recipeId, sourcePaths]` or `{prefabRoot}`;
 *  `draws` is a prefab's `[drawn mesh count, first drawn model asset id]` or null. `part` indexes `parts`, whose
 *  rows are `[sourcePrefabs index, spawner path, position, rotation, scale, render bounds, collision bounds, models, loadedWith index or -1,
 *  prefab root, listed entry id]`.
 *  Installing replaces the whole catalog. */
function readRoomComponentProjection(value: unknown): RoomComponentProjection {
    if (
        !isRecord(value) ||
        value.format !== 'forge-room-components' ||
        value.formatVersion !== formatVersion ||
        !Number.isSafeInteger(value.gameRevision) ||
        !Array.isArray(value.tags) ||
        !Array.isArray(value.entries) ||
        !Array.isArray(value.parts)
    )
        throw invalid('root');
    const aliases = stringList(value.aliases, 'aliases'),
        categories = stringList(value.categories, 'categories'),
        reasons = stringList(value.reasons, 'reasons');
    const prefabs = Array.isArray(value.sourcePrefabs) && value.sourcePrefabs.length === 0 ? [] : stringList(value.sourcePrefabs, 'sourcePrefabs');
    const tagIds = new Set<string>(),
        tags = value.tags.map((input, index): RoomComponentTagDefinition => {
            if (!isRecord(input)) throw invalid(`tags[${index}]`);
            const id = requiredString(input.id, `tags[${index}].id`),
                group = input.group;
            if (!['class', 'region', 'use', 'size', 'collision'].includes(String(group)) || tagIds.has(id)) throw invalid('tag ' + id);
            tagIds.add(id);
            return {
                id,
                group: group as RoomComponentTagGroup,
                nameKey: requiredString(input.nameKey, `${id}.nameKey`),
                ...(input.nativeName === undefined ? {} : {nativeName: requiredString(input.nativeName, `${id}.nativeName`)})
            };
        });
    const bindings = value.parts.map((input, index): RoomComponentBinding => {
        const at = `parts[${index}]`;
        if (!Array.isArray(input) || input.length !== 11 || !Number.isSafeInteger(input[0]) || prefabs[Number(input[0])] === undefined) throw invalid(at);
        const models = input[7],
            loader = input[8];
        if (!Array.isArray(models) || !models.every(model => typeof model === 'string' && model.length > 0)) throw invalid(at + '.models');
        if (!Number.isSafeInteger(loader) || Number(loader) < -1 || Number(loader) >= prefabs.length) throw invalid(at + '.loadedWith');
        return {
            prefab: prefabs[Number(input[0])]!,
            spawner: requiredString(input[1], at + '.spawner'),
            models: models as string[],
            ...(Number(loader) < 0 ? {} : {loadedWith: prefabs[Number(loader)]!}),
            natural: {position: vector(input[2], at + '.position'), rotation: vector(input[3], at + '.rotation'), scale: vector(input[4], at + '.scale')},
            bounds: {render: packedBounds(input[5], at + '.render'), collision: packedBounds(input[6], at + '.collision')},
            prefabRoot: requiredString(input[9], at + '.prefabRoot'),
            component: requiredString(input[10], at + '.component')
        };
    });
    const classes: RoomComponentClass[] = ['functional', 'appearance', 'unknown'],
        entries: RoomComponentEntry[] = [],
        ids = new Set<string>();
    for (const [index, input] of value.entries.entries()) {
        if (!Array.isArray(input) || input.length !== 16) throw invalid(`entries[${index}]`);
        const [
            sourceValue,
            classValue,
            tagValue,
            nameValue,
            nativeNameValue,
            aliasValue,
            addabilityValue,
            reasonValue,
            boundsValue,
            categoryValue,
            partValue,
            walkableValue,
            geometryValue,
            frontValue,
            meshBoundsValue,
            drawsValue
        ] = input;
        const componentClass = Number.isSafeInteger(classValue) ? classes[Number(classValue)] : undefined;
        if (
            !componentClass ||
            !Array.isArray(tagValue) ||
            !Array.isArray(aliasValue) ||
            !Number.isSafeInteger(addabilityValue) ||
            Number(addabilityValue) < 0 ||
            Number(addabilityValue) > 3 ||
            !Number.isSafeInteger(partValue) ||
            Number(partValue) < -1 ||
            Number(partValue) >= bindings.length ||
            (walkableValue !== 0 && walkableValue !== 1)
        )
            throw invalid(`entries[${index}]`);
        let id: string, source: RoomComponentSource;
        if (typeof sourceValue === 'string' && sourceValue) {
            id = 'native:' + sourceValue;
            source = {kind: 'native', assetId: sourceValue};
        } else if (Array.isArray(sourceValue) && sourceValue.length === 2) {
            const recipeId = requiredString(sourceValue[0], `entries[${index}].recipeId`),
                paths = stringList(sourceValue[1], `entries[${index}].sourcePaths`);
            id = recipeId;
            source = {kind: 'recipe', recipeId, sourcePaths: paths};
        } else if (isRecord(sourceValue)) {
            const prefabRoot = requiredString(sourceValue.prefabRoot, `entries[${index}].prefabRoot`);
            id = 'prefab:' + prefabRoot;
            source = {kind: 'prefab', prefabRoot};
        } else throw invalid(`entries[${index}].source`);
        if (ids.has(id)) throw Error('Duplicate room component: ' + id);
        ids.add(id);
        const tagIdsForEntry = tagValue.map((tag, tagIndex) => {
            if (!Number.isSafeInteger(tag) || !tags[Number(tag)]) throw invalid(`${id}.tagIds[${tagIndex}]`);
            return tags[Number(tag)]!.id;
        });
        const aliasKeys = aliasValue.map((alias, aliasIndex) => {
            if (!Number.isSafeInteger(alias) || aliases[Number(alias)] === undefined) throw invalid(`${id}.aliasKeys[${aliasIndex}]`);
            return aliases[Number(alias)]!;
        });
        if ((nameValue !== null && typeof nameValue !== 'string') || (nativeNameValue !== null && typeof nativeNameValue !== 'string'))
            throw invalid('name ' + id);
        const reason = Number(reasonValue),
            category = Number(categoryValue);
        if (
            !Number.isSafeInteger(reason) ||
            reason < -1 ||
            reason >= reasons.length ||
            !Number.isSafeInteger(category) ||
            category < -1 ||
            category >= categories.length
        )
            throw invalid('dictionary reference ' + id);
        // A component that cannot go into some kind of room says why; one that goes everywhere carries no reason.
        if ((Number(addabilityValue) === 3) !== reason < 0)
            throw invalid(id + (reason < 0 ? ' is not addable everywhere but gives no reason' : ' is addable everywhere but gives a reason'));
        const bounds = packedBounds(boundsValue, id + '.bounds'),
            meshBounds = packedBounds(meshBoundsValue, id + '.meshBounds'),
            part = Number(partValue);
        if (meshBounds && source.kind !== 'native') throw invalid(id + ' only a native mesh has bounds of its own');
        if (part >= 0 && source.kind === 'recipe') throw invalid(id + ' recipe rows carry no spawner');
        if (part < 0 && source.kind === 'prefab') throw invalid(id + ' prefab rows are spawner bound');
        if (geometryValue !== null && source.kind !== 'native') throw invalid(id + ' only a native mesh has a geometry matrix');
        if (
            drawsValue !== null &&
            (part < 0 || !Array.isArray(drawsValue) || drawsValue.length !== 2 || !Number.isSafeInteger(drawsValue[0]) || Number(drawsValue[0]) < 1)
        )
            throw invalid(id + ' only a spawner-bound component lists drawn meshes');
        const draws = drawsValue === null ? {} : {drawCount: Number(drawsValue[0]), drawPreview: requiredString(drawsValue[1], id + '.drawPreview')};
        entries.push({
            id,
            source,
            class: componentClass,
            tagIds: tagIdsForEntry,
            ...(nameValue === null ? {} : {nameKey: nameValue}),
            ...(nativeNameValue === null ? {} : {nativeName: nativeNameValue}),
            aliasKeys,
            addability: {
                blank: (Number(addabilityValue) & 1) !== 0,
                native: (Number(addabilityValue) & 2) !== 0,
                ...(reason < 0 ? {} : {reasonKey: reasons[reason]})
            },
            ...(bounds ? {bounds} : {}),
            ...(category < 0 ? {} : {category: categories[category]}),
            ...(part < 0 ? {} : {binding: bindings[part]}),
            walkable: walkableValue === 1,
            ...(geometryValue === null ? {} : {geometry: packedGeometry(geometryValue, id + '.geometry')}),
            ...(frontValue === null ? {} : {front: vector(frontValue, id + '.front')}),
            ...(meshBounds ? {meshBounds} : {}),
            ...draws
        });
    }
    const sizeThresholds = readSizeThresholds(value.sizeThresholds),
        coverage = readCoverage(value.coverage);
    return {entries, tags, sizeThresholds, coverage};
}

function activateProjection(value: RoomComponentProjection): void {
    if (activeProjection === value) return;
    const {entries, tags} = value;
    catalogTarget.splice(0, catalogTarget.length, ...entries);
    tagsTarget.splice(0, tagsTarget.length, ...tags);
    assetTarget.clear();
    idTarget.clear();
    locatorTarget.clear();
    loadedWithTarget.clear();
    for (const entry of entries) {
        idTarget.set(entry.id, entry);
        if (entry.source.kind === 'native') assetTarget.set(entry.source.assetId, entry);
        if (entry.binding?.component === entry.id) locatorTarget.set(locatorKey(entry.binding.prefab, entry.binding.spawner), entry);
        if (entry.binding?.loadedWith) loadedWithTarget.set(entry.binding.prefab.toLowerCase(), entry.binding.loadedWith);
    }
    tagsById.clear();
    for (const tag of tags) tagsById.set(tag.id, tag);
    activeProjection = value;
    initializedContexts.add(getCurrentDataResourceLoader());
}

const projection = defineDataResource(projectionPath, readRoomComponentProjection);

/** Fetch the page projection once. Failed or aborted requests remain retryable. */
export function loadRoomComponentCatalog(signal?: AbortSignal): Promise<readonly RoomComponentEntry[]> {
    return projection.load(signal).then(value => {
        activateProjection(value);
        return roomComponentCatalog;
    });
}

const locale = (messages: Record<string, string>, key: string | undefined) =>
    key?.startsWith('roomEditorPage.') ? (messages[key.slice('roomEditorPage.'.length)] ?? '') : '';
const normalize = (value: string) =>
    value
        .normalize('NFKC')
        .toLocaleLowerCase()
        .replace(/[_./-]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

/** Both shipped languages participate regardless of the currently active UI language. */
export function roomComponentSearchTerms(entry: RoomComponentEntry): string[] {
    requireLoaded();
    const keys = [entry.nameKey, ...entry.aliasKeys],
        tagRows = entry.tagIds.map(id => tagsById.get(id)).filter((value): value is RoomComponentTagDefinition => !!value);
    return [
        ...new Set(
            [
                entry.nativeName ?? '',
                entry.id,
                entry.binding?.spawner.split('/').at(-1) ?? '',
                ...keys.flatMap(key => [locale(english, key), locale(chinese, key)]),
                ...tagRows.flatMap(row => [row.nativeName ?? '', locale(english, row.nameKey), locale(chinese, row.nameKey)])
            ]
                .map(normalize)
                .filter(Boolean)
        )
    ];
}

function matchesRoomComponent(entry: RoomComponentEntry, filter: RoomComponentFilter): boolean {
    requireLoaded();
    if (filter.tagIds?.some(id => !entry.tagIds.includes(id))) return false;
    const query = normalize(filter.query ?? '');
    if (!query) return true;
    const corpus = roomComponentSearchTerms(entry).join(' ');
    return query.split(' ').every(term => corpus.includes(term));
}

export function filterRoomComponents(entries: readonly RoomComponentEntry[], filter: RoomComponentFilter): RoomComponentEntry[] {
    requireLoaded();
    return entries.filter(entry => matchesRoomComponent(entry, filter));
}
