import {sha256Bytes} from '../lib/hash.ts';
import {settled} from '../storage/transaction-settle.ts';
import {formatVersion} from '../forge-version.ts';
import {assertForgeJson, isImmutableForgeJson, isRecord} from '../json.ts';
import type {MapProject, NativeBlock, NativeRoomTemplate} from './map-types.ts';
import type {NativeEditingDocument, NativeGameCatalog, NativeGameData} from './map-native-types.ts';
import {compileNativeRules} from './map-native-rules.ts';
import {nativeViewResourceBase, registerNativeView} from './map-native-authoring.ts';
import {validateGameDocument} from './map-native-document.ts';
import {roomIdentity, validateRoomArchiveShape} from '../room/room-library-model.ts';
import {
    budgetGroups,
    nativePopulationCompilationFields,
    restoreNativePopulationCompilationFields,
    type NativePopulationCompilationField,
    type NativePopulationCompileContext,
    type NativePopulationPlan
} from './map-native-population-plan.ts';

export interface MapLevelCompileInput {
    project: MapProject;
    data: NativeGameData;
    catalog: NativeGameCatalog | null;
    templates: NativeRoomTemplate[];
    language: string;
    purpose: 'check' | 'resource-read';
    population: NativePopulationCompileContext;
}
export interface MapLevelCompilation {
    schemaVersion: string;
    game: NativeEditingDocument;
    resourceBase?: NativeBlock;
    populationFields: NativePopulationCompilationField[];
}
export const populationPlanTransfer = (plan: NativePopulationPlan) => ({
    groups: plan.groups,
    spawningGroups: plan.spawningGroups,
    levelIds: plan.levelIds,
    allocation: plan.allocation.entries
});
export function populationPlanFromTransfer(value: ReturnType<typeof populationPlanTransfer>): NativePopulationPlan {
    const allocation = new Map(value.allocation.map(row => [row.identity, row]));
    return {
        ...value,
        allocation: {entries: value.allocation, get: identity => allocation.get(identity)},
        budget: (levelId, budgetId) => budgetGroups(value.groups, levelId, budgetId)
    };
}
export async function compileMapLevel(input: MapLevelCompileInput): Promise<MapLevelCompilation> {
    const game = await compileNativeRules(input.project, input.data, input.catalog, input.templates, input.language, input.purpose, input.population);
    const resourceBase = nativeViewResourceBase(game);
    return {schemaVersion: formatVersion, game, ...(resourceBase ? {resourceBase} : {}), populationFields: nativePopulationCompilationFields(game)};
}
function validateCompilation(value: MapLevelCompilation): void {
    if (
        value.schemaVersion !== formatVersion ||
        !value.game?.bindings ||
        !Array.isArray(value.populationFields) ||
        Object.keys(value).some(key => !['schemaVersion', 'game', 'resourceBase', 'populationFields'].includes(key))
    )
        throw Error('Invalid cached level compilation');
    validateGameDocument(value.game);
    if (
        !isRecord(value.game.bindings) ||
        (value.resourceBase !== undefined && !isRecord(value.resourceBase)) ||
        value.populationFields.some(
            field =>
                !isRecord(field) ||
                Object.keys(field).some(key => !['type', 'id', 'path', 'sourceIdentity', 'difficulty'].includes(key)) ||
                typeof field.type !== 'string' ||
                !Number.isSafeInteger(field.id) ||
                field.id <= 0 ||
                !Array.isArray(field.path) ||
                !field.path.length ||
                !field.path.every(part => typeof part === 'string' || Number.isSafeInteger(part)) ||
                typeof field.sourceIdentity !== 'string' ||
                !Number.isInteger(field.difficulty)
        )
    )
        throw Error('Invalid cached level compilation fields');
    if (value.resourceBase !== undefined) assertForgeJson(value.resourceBase, 'cached native resources');
}
async function restoreCompilation(input: MapLevelCompileInput, payload: string): Promise<NativeEditingDocument> {
    const value = JSON.parse(payload) as MapLevelCompilation;
    validateCompilation(value);
    restoreNativePopulationCompilationFields(value.game, input.population, input.data, value.populationFields);
    return registerNativeView(input.project, value.game, value.resourceBase);
}
const digest = (text: string) => sha256Bytes(new TextEncoder().encode(text));
/** Optional undefined stays distinct from a missing/unknown field; non-JSON values
 * must never alias a previously accepted cache entry through JSON.stringify. */
function projectCacheKey(value: unknown, ancestors = new Set<object>(), immutableKey?: (value: object) => string): string {
    if (value === undefined) return 'u';
    if (value === null) return 'n';
    if (typeof value === 'string') return 's' + JSON.stringify(value);
    if (typeof value === 'boolean') return value ? 't' : 'f';
    if (typeof value === 'number') return 'd' + (Object.is(value, -0) ? '-0' : String(value));
    if (typeof value !== 'object' || ancestors.has(value) || ancestors.size >= 64) throw Error('Invalid level compilation cache input');
    // These subtrees already passed the JSON, accessor, depth and cycle gates.
    // A separate type tag keeps their encoding disjoint from editable objects.
    if (isImmutableForgeJson(value)) {
        assertForgeJson(value, 'compile input', ancestors);
        return immutableKey ? 'h' + immutableKey(value as object) : 'j' + JSON.stringify(value);
    }
    const prototype = Object.getPrototypeOf(value);
    if ((!Array.isArray(value) && prototype !== Object.prototype && prototype !== null) || Object.getOwnPropertySymbols(value).length)
        throw Error('Invalid level compilation cache object');
    ancestors.add(value);
    const fields = Object.keys(value).map(key => {
        const descriptor = Object.getOwnPropertyDescriptor(value, key);
        if (!descriptor || !('value' in descriptor)) throw Error('Invalid level compilation cache accessor');
        return JSON.stringify(key) + ':' + projectCacheKey(descriptor.value, ancestors, immutableKey);
    });
    ancestors.delete(value);
    return (Array.isArray(value) ? 'a' + value.length : 'o') + '{' + fields.join(',') + '}';
}
/** All callers use this compiler; the platform supplies only execution. */
export class MapExportCompiler {
    // UTF-8 bytes, not the string: JSON with any CJK text is a two-byte string, about twice the size of its UTF-8 form, and every level stays here until close().
    private readonly compiled = new Map<string, Promise<Uint8Array>>();
    /** Keys asked for since the last `forgetUnused`. */
    private readonly used = new Set<string>();
    private readonly immutableHashes = new WeakMap<object, Promise<string>>();
    private serial: Promise<unknown> = Promise.resolve();
    private disposal: Promise<void> | undefined;
    constructor(
        private readonly options: {
            execute?: (input: MapLevelCompileInput) => Promise<MapLevelCompilation>;
            dispose?: () => Promise<void>;
            onCache?: (levelId: string, status: 'hit' | 'miss') => void;
        } = {}
    ) {}
    /** A long-lived owner (the map check worker) calls this after each pass over the Rundown: only the compilations that pass asked for
     *  stay, so an edited level's earlier versions do not pile up. */
    forgetUnused(): void {
        for (const key of this.compiled.keys()) if (!this.used.has(key)) this.compiled.delete(key);
        this.used.clear();
    }
    async close(): Promise<void> {
        this.compiled.clear();
        this.used.clear();
        this.disposal ??= (async () => {
            await this.options.dispose?.();
        })();
        await this.disposal;
    }
    private hash(value: unknown): Promise<string> {
        if (value === undefined) return digest('undefined');
        if (!isImmutableForgeJson(value)) {
            assertForgeJson(value, 'compile dependency');
            return digest(JSON.stringify(value));
        }
        const object = value as object,
            cached = this.immutableHashes.get(object);
        if (cached) return cached;
        const result = digest(JSON.stringify(value));
        this.immutableHashes.set(object, result);
        return result;
    }
    async compile(input: MapLevelCompileInput): Promise<NativeEditingDocument> {
        const {roomLibrary, ...project} = input.project;
        const references = new Set(project.rooms.flatMap(room => (room.reference ? [roomIdentity(room.reference)] : [])));
        if (roomLibrary) {
            validateRoomArchiveShape(roomLibrary);
            const definitions = new Map([
                ...roomLibrary.resources.map(row => [roomIdentity(row.resource.reference), row.resource] as const),
                ...roomLibrary.rooms.map(row => [roomIdentity(row.reference), row.resource] as const)
            ]);
            // A saved archive can contain unrelated works. Follow only the room,
            // part and source locks reachable from this level, including ancestors.
            for (const key of references) {
                const resource = definitions.get(key);
                if (!resource) continue;
                for (const part of resource.composition?.instances ?? []) references.add(roomIdentity(part.resource));
            }
        }
        const roomDependencies = roomLibrary
            ? await Promise.all([
                  ...roomLibrary.resources.filter(row => references.has(roomIdentity(row.resource.reference))).map(row => this.hash(row)),
                  ...roomLibrary.rooms.filter(row => references.has(roomIdentity(row.reference))).map(row => this.hash(row))
              ])
            : [];
        const dependencies = await digest(
            JSON.stringify(await Promise.all(Object.entries(input.data).map(async ([type, value]) => [type, await this.hash(value)])))
        );
        const plan = input.population.plan,
            ownGroups = [...plan.groups, ...plan.spawningGroups].filter(row => row.levelId === input.population.levelId);
        const populationKey = {
            groups: ownGroups,
            allocation: ownGroups.map(row => {
                const allocation = plan.allocation.get(row.identity);
                return (
                    allocation && {
                        identity: allocation.identity,
                        revision: allocation.revision,
                        definition: allocation.definition,
                        difficulty: allocation.difficulty
                    }
                );
            }),
            otherSelectors: [...plan.groups, ...plan.spawningGroups]
                .filter(row => row.levelId !== input.population.levelId)
                .map(row => ({identity: row.identity, type: row.groupFields.Type, difficulty: plan.allocation.get(row.identity)?.difficulty}))
        };
        // Hash each validated immutable subtree once. Repeated compile stages
        // carry its digest, rather than materializing and double-escaping every
        // room part's JSON again in every level cache key. Editable fields retain
        // the complete structural encoding, including optional undefined values.
        const subtrees: Promise<string>[] = [];
        const encoded = projectCacheKey(project, new Set(), value => String(subtrees.push(this.hash(value)) - 1));
        const key = await digest(
            JSON.stringify([
                dependencies,
                encoded,
                await Promise.all(subtrees),
                roomDependencies,
                await this.hash(input.catalog),
                await this.hash(input.templates),
                input.language,
                input.purpose,
                populationKey,
                input.population.levelId
            ])
        );
        this.used.add(key);
        const existing = this.compiled.get(key);
        if (existing) {
            this.options.onCache?.(input.population.levelId, 'hit');
            return restoreCompilation(input, new TextDecoder().decode(await existing));
        }
        let restored: NativeEditingDocument | undefined;
        const work = (async () => {
            this.options.onCache?.(input.population.levelId, 'miss');
            const local = () => compileMapLevel(input);
            const execution = this.options.execute ? this.options.execute(input) : this.serial.then(local);
            if (!this.options.execute) this.serial = settled(execution);
            const result = await execution,
                payload = JSON.stringify(result);
            // The local compiler already registered this fresh view's native and
            // population provenance. Check the same result contract, but keep
            // that owned view instead of serializing/parsing/registering it twice.
            if (!this.options.execute) {
                validateCompilation(result);
                restored = result.game;
            }
            return payload;
        })();
        const stored = work.then(payload => new TextEncoder().encode(payload));
        void settled(stored); // 失败由下面 await work 报给调用方并清掉缓存；这里只防未处理的拒绝
        this.compiled.set(key, stored);
        try {
            const payload = await work;
            return restored ?? (await restoreCompilation(input, payload));
        } catch (error) {
            this.compiled.delete(key);
            throw error;
        }
    }
}
