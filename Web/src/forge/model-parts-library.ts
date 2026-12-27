import {validateNativeModelSource, type NativeModelSource} from './composed-model.ts';
import type {ResourceNativeSelection} from './resource-offline-contracts.ts';
import type {NativeModelBinding} from './native-model-binding.ts';
import {assertForgeJson, isRecord, canonicalResourceJson} from './json.ts';
import {modelFile} from './asset-paths.ts';
import {modelCategoryUse} from './review-catalog.ts';
import {thumbnailFile, type ThumbnailAliases} from './thumbnail-path.ts';
import {loadLibraryCards, type LibraryCard} from './library-cards.ts';
import {defineDataResource, preloadDataResources} from './lib/data-resource.ts';
import {thumbnailAliasesPath} from './lib/data-resource-paths.ts';

export interface ModelPartRuntimeBlocker {
    code: string;
    reason: string;
    evidence: readonly string[];
}

interface ModelPartPreview {
    id: string;
    revision: string;
    level: string;
    model: string;
    thumbnail: string;
}

/** One native family the model library can present to every model consumer. */
export interface ModelLibraryPart {
    /** Existing model-library family identity, shared by cards and editor pickers. */
    id: string;
    name: string;
    category: string;
    source: NativeModelSource;
    preview: ModelPartPreview;
    /** True when the part has a spawn entry (exact native name, shard and child selection) and nothing known blocks it. */
    runtimeReady: boolean;
    /** A dangling selection or a recorded in-game failure. Being unprobed is never a blocker. */
    runtimeBlockers: readonly ModelPartRuntimeBlocker[];
    /** The load route of a ready part. */
    runtimeBinding: NativeModelBinding | null;
}

export type ModelLibraryAvailability = 'game-ready' | 'preview-only' | 'unavailable';
/** Display eligibility uses the same spawn-entry admission as model-assembly's export. */
export function modelLibraryAvailability(previewAvailable: boolean, native?: ModelLibraryPart): ModelLibraryAvailability {
    if (native?.runtimeReady && native.runtimeBinding && !native.runtimeBlockers.length) return 'game-ready';
    return previewAvailable ? 'preview-only' : 'unavailable';
}

/** Work admission shared by the detail page's 「用于作品」 and the /models 「可加入」 filter. */
export function modelLibraryCanCompose(category: string, status: ModelLibraryAvailability, part: ModelLibraryPart | undefined): boolean {
    return modelCategoryUse(category) === 'free' && !!part && status !== 'unavailable';
}

/** Full vanilla preview catalogue row. Missing exact native identity stays visible but unselectable. */
export interface ModelLibraryEntry extends Omit<ModelLibraryPart, 'source' | 'runtimeReady' | 'runtimeBlockers' | 'runtimeBinding'> {
    source: NativeModelSource | null;
    runtimeReady: boolean;
    runtimeBlockers: readonly ModelPartRuntimeBlocker[];
    runtimeBinding: NativeModelBinding | null;
    selectable: boolean;
    availability: ModelLibraryAvailability;
}

const projectionPath = 'data/catalogs/model-parts.json';

const requiredString = (value: unknown, at: string): string => {
    if (typeof value !== 'string' || !value) throw Error(`Invalid model parts projection: ${at}`);
    return value;
};
const sourceObject = (value: unknown, at: string): {file: string; pathId: string} => {
    if (!isRecord(value) || Object.keys(value).length !== 2) return requiredSourceObjectError(at);
    return {file: requiredString(value.file, at + '.file'), pathId: requiredString(value.pathId, at + '.pathId')};
};
function requiredSourceObjectError(at: string): never {
    throw Error(`Invalid model parts projection: ${at}`);
}

/** `aliases`: the thumbnail alias table; pages read the published one, build tools pass the one they read from its source. */
export function readModelPartsProjection(value: unknown, aliases?: ThumbnailAliases) {
    assertForgeJson(value, 'model parts projection');
    if (!isRecord(value) || value.format !== 'forge-model-parts/1' || !Array.isArray(value.resources) || !Array.isArray(value.parts))
        throw Error('Invalid model parts projection: root');
    const roots = value.resources.map((input, index) => {
        if (!Array.isArray(input) || input.length !== 6) throw Error(`Invalid model parts projection: resources[${index}]`);
        const [id, revision, namespace, loader, bundle, resourceName] = input;
        if (typeof bundle !== 'string' && bundle !== null) throw Error(`Invalid model parts projection: resources[${index}].bundle`);
        const reference = {id: requiredString(id, `resources[${index}].id`), revision: requiredString(revision, `resources[${index}].revision`)};
        if (!/^[a-f0-9]{64}$/.test(reference.revision)) throw Error(`Invalid model parts projection: resources[${index}].revision`);
        return {
            reference,
            locator: {
                namespace: requiredString(namespace, `resources[${index}].namespace`),
                loader: requiredString(loader, `resources[${index}].loader`),
                bundle,
                resourceName: requiredString(resourceName, `resources[${index}].resourceName`)
            }
        };
    });
    const entries = new Map<string, ModelLibraryPart>(),
        ordered: ModelLibraryPart[] = [];
    for (const [index, input] of value.parts.entries()) {
        if (!Array.isArray(input) || input.length !== 10) throw Error(`Invalid model parts projection: parts[${index}]`);
        const [idValue, nameValue, categoryValue, rootIndex, selectionValue, previewIdValue, previewRevisionValue, readyValue, blockersValue, bindingValue] =
            input;
        const id = requiredString(idValue, `parts[${index}].id`),
            root = Number.isSafeInteger(rootIndex) ? roots[rootIndex as number] : undefined;
        if (!root) throw Error(`Invalid model parts projection: ${id}.root`);
        let selection: ResourceNativeSelection | null = null;
        if (selectionValue !== null) {
            if (!Array.isArray(selectionValue) || selectionValue.length !== 5) throw Error(`Invalid model parts projection: ${id}.selection`);
            const [sourceRevision, pathValue, indicesValue, objectValue, slotsValue] = selectionValue;
            if (
                sourceRevision !== root.reference.revision ||
                !Array.isArray(pathValue) ||
                !pathValue.every((segment): segment is string => typeof segment === 'string' && segment.length > 0) ||
                (indicesValue !== null &&
                    (!Array.isArray(indicesValue) ||
                        indicesValue.length !== pathValue.length ||
                        !indicesValue.every(
                            (index): index is number => typeof index === 'number' && Number.isSafeInteger(index) && index >= 0 && index <= 2147483647
                        ))) ||
                !Array.isArray(slotsValue)
            )
                throw Error(`Invalid model parts projection: ${id}.selection`);
            selection = {
                sourceRevision,
                childPath: [...pathValue],
                ...(indicesValue === null ? {} : {childIndices: [...indicesValue]}),
                object: objectValue === null ? null : sourceObject(objectValue, `${id}.selection.object`),
                materialSlots: slotsValue.map((slot, slotIndex) => sourceObject(slot, `${id}.selection.materialSlots[${slotIndex}]`))
            };
        }
        if (typeof readyValue !== 'boolean' || !Array.isArray(blockersValue)) throw Error(`Invalid model parts projection: ${id}.availability`);
        const runtimeBlockers = blockersValue.map((blocker, blockerIndex): ModelPartRuntimeBlocker => {
            if (!Array.isArray(blocker) || blocker.length !== 3 || !Array.isArray(blocker[2]))
                throw Error(`Invalid model parts projection: ${id}.runtimeBlockers[${blockerIndex}]`);
            return {
                code: requiredString(blocker[0], `${id}.runtimeBlockers[${blockerIndex}].code`),
                reason: requiredString(blocker[1], `${id}.runtimeBlockers[${blockerIndex}].reason`),
                evidence: blocker[2].map((evidence, evidenceIndex) =>
                    requiredString(evidence, `${id}.runtimeBlockers[${blockerIndex}].evidence[${evidenceIndex}]`)
                )
            };
        });
        let runtimeBinding: NativeModelBinding | null = null;
        if (bindingValue !== null) {
            if (!Array.isArray(bindingValue) || bindingValue.length !== 2) throw Error(`Invalid model parts projection: ${id}.runtimeBinding`);
            const [shardValue, gameBuildValue] = bindingValue;
            runtimeBinding = {
                resource: root.reference,
                shard: requiredString(shardValue, `${id}.runtimeBinding.shard`),
                gameBuild: requiredString(gameBuildValue, `${id}.runtimeBinding.gameBuild`)
            };
        }
        const previewId = requiredString(previewIdValue, `${id}.preview.id`),
            previewRevision = requiredString(previewRevisionValue, `${id}.preview.revision`);
        const source: NativeModelSource = {kind: 'native', resource: root.reference, locator: root.locator, selection};
        validateNativeModelSource(source);
        if (readyValue !== !!runtimeBinding || (readyValue && runtimeBlockers.length)) throw Error(`Invalid model parts projection: ${id}.admission`);
        if (modelCategoryUse(requiredString(categoryValue, `${id}.category`)) !== 'free') throw Error(`Invalid model parts projection: ${id}.category`);
        const part: ModelLibraryPart = {
            id,
            name: requiredString(nameValue, `${id}.name`),
            category: requiredString(categoryValue, `${id}.category`),
            source,
            preview: {
                id: previewId,
                revision: previewRevision,
                level: 'low',
                model: modelFile(previewId),
                thumbnail: thumbnailFile({id: previewId, revision: previewRevision}, aliases)
            },
            runtimeReady: readyValue,
            runtimeBlockers,
            runtimeBinding
        };
        if (entries.has(id)) throw Error(`Duplicate native model family: ${id}`);
        entries.set(id, part);
        ordered.push(part);
    }
    const preferredBySource = new Map<string, ModelLibraryPart>();
    // The smallest family ID represents a native source, independent of projection order.
    for (const part of [...ordered].sort((left, right) => left.id.localeCompare(right.id, 'en'))) {
        const key = canonicalResourceJson(part.source);
        if (!preferredBySource.has(key)) preferredBySource.set(key, part);
    }
    return {partsById: entries, partsBySource: preferredBySource, library: ordered};
}

const projection = defineDataResource(projectionPath, value => readModelPartsProjection(value));

/** Fetch the compact exact-identity projection once; a failed request may be retried. */
export function loadNativeModelParts(signal?: AbortSignal): Promise<readonly ModelLibraryPart[]> {
    // The projection names each part's thumbnail, so the alias table is read with it.
    return preloadDataResources([projectionPath, thumbnailAliasesPath], signal).then(() => projection.get().library);
}

function loadedParts(): ReadonlyMap<string, ModelLibraryPart> {
    return projection.get().partsById;
}

/**
 * The shared native picker source. It contains only vanilla entries with exact native identity;
 * third-party previews never enter this list. Callers may show unavailable rows, but must not
 * export or claim runtime support unless `runtimeReady` comes from the admitted native catalog.
 */
export function listModelLibraryParts(): readonly ModelLibraryPart[] {
    return projection.get().library;
}

export function modelLibraryPart(id: string): ModelLibraryPart | undefined {
    return loadedParts().get(id);
}

const simplified = (value: string) => value.toLocaleLowerCase().replace(/[^a-z\d]+/g, '');
/** A family named after its own native object (extracted without a human name) rather than given a readable name. */
function nativeNamed(part: ModelLibraryPart): boolean {
    const native =
        part.source.selection?.childPath.at(-1) ??
        part.source.locator.resourceName
            .split('/')
            .at(-1)!
            .replace(/\.[^.]*$/, '');
    return simplified(part.name) === simplified(native);
}

/** A stable library name for aliases that resolve to the same native source. A family that already has a readable
 *  name keeps it: the native part name is only the label of families that have no other name. */
export function modelLibrarySourceName(id: string, fallback: string, catalog = projection.get()): string {
    const part = catalog.partsById.get(id);
    return part && nativeNamed(part) ? modelLibrarySourcePart(part.source, catalog)!.name : fallback;
}

/** The one representative used by both catalogue names and source-only saved parts. */
export function modelLibrarySourcePart(source: NativeModelSource, catalog = projection.get()): ModelLibraryPart | undefined {
    return catalog.partsBySource.get(canonicalResourceJson(source));
}

/** The entries a model picker may offer. Technical assets stay in the full library (saved parts
 *  still resolve through it and the model library page lists them) but no picker lets them be used. */
export const pickableModelEntries = <T extends Pick<ModelLibraryEntry, 'category'>>(library: readonly T[]): T[] =>
    library.filter(entry => modelCategoryUse(entry.category) === 'free');

/** Load the model library's family cards, then overlay only exact native identities from the native catalog. */
export async function loadModelPartsLibrary(signal?: AbortSignal): Promise<readonly ModelLibraryEntry[]> {
    const [cards] = await Promise.all([loadLibraryCards(signal), loadNativeModelParts(signal)]);
    const exact = loadedParts();
    return cards
        .filter((card): card is LibraryCard & Required<Pick<LibraryCard, 'preview'>> => !!card.preview)
        .map(family => {
            const native = exact.get(family.id),
                preview = family.preview,
                availability = modelLibraryAvailability(family.available, native);
            const thumbnail = thumbnailFile(preview);
            return {
                id: family.id,
                name: family.name,
                category: family.category,
                get source() {
                    return native?.source ?? null;
                },
                get preview() {
                    return {id: preview.id, revision: preview.revision, level: preview.level, model: modelFile(preview.id), thumbnail};
                },
                runtimeReady: native?.runtimeReady ?? false,
                runtimeBlockers: native?.runtimeBlockers ?? [],
                get runtimeBinding() {
                    return native?.runtimeBinding ?? null;
                },
                selectable: modelCategoryUse(family.category) === 'free' && !!native && availability !== 'unavailable',
                availability
            };
        })
        .sort((left, right) => left.name.localeCompare(right.name, 'en') || left.id.localeCompare(right.id, 'en'));
}
