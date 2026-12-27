import {analyzeRundownExpedition} from './map-balance.ts';
import {readyLanguage, setLanguage as switchLanguage} from '../../../shared/i18n/i18n.ts';
import {allNamespacesForPage} from '../../../shared/i18n/namespace-routes.ts';
import {loadNativeSchema} from '../../../forge/map/native-schema.ts';
import {preloadDataResources} from '../../../forge/lib/data-resource.ts';
import {mapEditorDataResources} from '../../../forge/lib/data-resource-paths.ts';
import type {BalanceAnalysisInput} from './map-balance-task.ts';
import {validateRundown} from '../../../forge/map/map-rundown.ts';
import {validateNativeGameData} from '../../../forge/map/map-native-document.ts';
import {type NativeGameData} from '../../../forge/map/map-native-types.ts';
import {readWorkshopCatalog} from '../../../forge/equipment/workshop-data.ts';
import {validateWeaponReferences, type WorkshopEquipmentItem} from '../../../forge/rundown-equipment-reference.ts';
import {assertForgeJson, isRecord} from '../../../forge/json.ts';
import {compileNativeRules} from '../../../forge/map/map-native-rules.ts';
import {createNativePopulationPlan} from '../../../forge/map/map-native-population-plan.ts';
import {nativeRoomCatalog} from '../../../forge/map/map-catalog.ts';
import type {NativeRoomTemplate} from '../../../forge/map/map-types.ts';
import {MapCheckComputation, mapCheckInputKey, type MapCheckTaskInput} from './map-check-task.ts';
import type {MapRundown} from '../../../forge/map/map-document.ts';
import type {NativeIssue} from '../../../forge/map/map-native-checks.ts';
import {nativeContentIssues, validateNativeExpedition} from '../../../forge/map/map-game.ts';
import type {CompiledMapGeneration} from '../../../forge/map/map-generation-compile.ts';
import {compiledGenerationIssues} from '../../../forge/map/map-generation-checks.ts';
import {loadNativeGameData} from '../state/native-game-load.ts';
import {evictOnFailure, serialQueue} from '../../../forge/storage/transaction-settle.ts';
import {computeLevelWaveFacts, levelWaveContext, type LevelWaveFactsRequest} from '../../logic/level-wave-facts.ts';

/**
 * Shared map computations; map-check-worker is the only entry and loads this module after resource verification.
 * Callers still start one worker per analysis, so a long balance run never delays validation.
 */
export type MapAnalysisInput = (
    | {kind: 'balance'; input: BalanceAnalysisInput}
    /** The level's game-generation preflight. `items` are the item rows the page's data adds to the game data (carry items, consumables). */
    | {kind: 'preflight'; rundown: MapRundown; expeditionId: string; items: readonly unknown[]; language: string}
    | {kind: 'authoring-check'; input: MapCheckTaskInput}
    /** 一关的波次表（资源选择器与关卡检查读的那一份），在这里读而不是在页面线程编原生规则。 */
    | ({kind: 'wave-facts'} & LevelWaveFactsRequest)
    | {kind: 'abort-authoring-check'}
) &
    /** The document revision the input was taken from; the reply carries it back so the page can drop a stale answer. */
    {revision?: number};
export type MapAnalysisRequest = MapAnalysisInput & {id: number};
export type MapAnalysisResponse = {
    id: number;
    kind: MapAnalysisRequest['kind'] | 'ready' | 'startup-error' | 'protocol-error';
    result?: unknown;
    error?: string;
    revision?: number;
};
/** What the preflight answers: the same three parts the inspector's game-generation checks show. */
export interface MapPreflightResult {
    problems: string[];
    checks: NativeIssue[];
    generation?: CompiledMapGeneration;
}

/** The worker has its own i18n instance: every analysis reads its messages in the page's language, with every namespace the map page reads. */
const setLanguage = (code: string) => readyLanguage(code, allNamespacesForPage('/map')).then(() => switchLanguage(code));
function readLanguage(value: unknown): string {
    if (typeof value !== 'string') throw Error('Invalid map analysis request language');
    return value;
}

function readEquipment(value: unknown): WorkshopEquipmentItem[] {
    if (!Array.isArray(value)) throw Error('Invalid balance worker equipment');
    return value.map(item => {
        if (
            !isRecord(item) ||
            typeof item.name !== 'string' ||
            !['native', 'mod', 'user'].includes(String(item.source)) ||
            (item.error !== undefined && typeof item.error !== 'string')
        )
            throw Error('Invalid balance worker equipment item');
        const references: unknown[] = [item.reference];
        validateWeaponReferences(references);
        const reference = references[0];
        if (!reference) throw Error('Invalid balance worker equipment reference');
        const source = item.source;
        if (source !== 'native' && source !== 'mod' && source !== 'user') throw Error('Invalid balance worker equipment source');
        return {reference, source, name: item.name, state: item.state ?? null, ...(typeof item.error === 'string' ? {error: item.error} : {})};
    });
}
function readBalanceInput(value: unknown): BalanceAnalysisInput {
    assertForgeJson(value, 'balance worker request');
    if (!isRecord(value) || typeof value.expeditionId !== 'string' || typeof value.language !== 'string') throw Error('Invalid balance worker request');
    const rundown = validateRundown(value.rundown),
        rawData = value.data,
        rawCatalog = value.catalog;
    let data: NativeGameData;
    if (isRecord(rawData) && Object.keys(rawData).length === 0) data = {Rundown: {Blocks: []}};
    else {
        validateNativeGameData(rawData);
        data = rawData;
    }
    const catalog =
        isRecord(rawCatalog) && Object.keys(rawCatalog).length === 1 && Array.isArray(rawCatalog.templates) && rawCatalog.templates.length === 0
            ? null
            : readWorkshopCatalog(rawCatalog);
    const assumptions = isRecord(value.assumptions) ? value.assumptions : {},
        distance = assumptions.distance;
    if (distance !== undefined && (typeof distance !== 'number' || !Number.isFinite(distance))) throw Error('Invalid balance worker assumptions');
    return {
        rundown,
        expeditionId: value.expeditionId,
        data,
        catalog,
        language: value.language,
        assumptions: {...(typeof distance === 'number' ? {distance} : {}), equipment: readEquipment(assumptions.equipment ?? [])}
    };
}

// A worker has its own module table: the dictionary and the native schema the main thread loaded are
// not here until this thread loads them, and the analyses read them.
export async function analyzeMapRequest(request: unknown): Promise<unknown> {
    if (!isRecord(request)) throw Error('Invalid map analysis request');
    if (request.kind === 'abort-authoring-check') {
        if (request.id === authoringId) authoringAbort?.abort();
        return null;
    }
    await preloadDataResources(mapEditorDataResources);
    if (request.kind === 'authoring-check') {
        const input = request.input as MapCheckTaskInput,
            key = mapCheckInputKey(input);
        authoringId = request.id;
        if (authoringJob?.key !== key) {
            authoringAbort?.abort();
            const controller = new AbortController();
            authoringAbort = controller;
            const promise = authoringQueue(async () => {
                controller.signal.throwIfAborted();
                await Promise.all([setLanguage(readLanguage(input.language)), loadNativeSchema()]);
                return authoringCheck.check(input, controller.signal);
            });
            authoringJob = {key, promise};
            void evictOnFailure(promise, () => {
                if (authoringJob?.promise === promise) authoringJob = undefined;
            });
        }
        return authoringJob.promise;
    }
    if (request.kind === 'wave-facts') {
        const {levelId, project, library, language} = request as unknown as Extract<MapAnalysisInput, {kind: 'wave-facts'}>;
        const [context] = await Promise.all([levelWaveContext(), setLanguage(readLanguage(language))]);
        return computeLevelWaveFacts({levelId, project, library, language}, context);
    }
    if (request.kind === 'balance') {
        const input = readBalanceInput(request.input);
        await Promise.all([setLanguage(input.language), loadNativeSchema()]);
        return analyzeRundownExpedition(input.rundown, input.expeditionId, input.data, input.catalog, input.assumptions);
    }
    if (request.kind === 'preflight') {
        const {rundown, expeditionId, items, language} = request as unknown as Extract<MapAnalysisInput, {kind: 'preflight'}>;
        const level = rundown.expeditions.find(level => level.id === expeditionId);
        if (!level) throw Error('Native expedition is missing');
        latestPreflight = request.id;
        const [{data, catalog, templates}] = await Promise.all([preflightSource(items), setLanguage(readLanguage(language)), loadNativeSchema()]);
        // A newer preflight arrived while this one waited: only the latest revision is ever shown, so skip the compile.
        if (latestPreflight !== request.id) return null;
        const plan = await createNativePopulationPlan(rundown, data, language);
        if (latestPreflight !== request.id) return null;
        const compiled = await compileNativeRules({...level.project, roomLibrary: rundown.roomLibrary}, data, catalog, templates, language, 'check', {
            plan,
            levelId: level.id
        });
        const generationIssues = compiledGenerationIssues(level.project, compiled, templates, language);
        return {
            problems: validateNativeExpedition(compiled, data),
            checks: [...nativeContentIssues(compiled, data), ...generationIssues.map(issue => ({...issue, severity: issue.severity ?? ('error' as const)}))],
            generation: compiled.rules?.generation
        } satisfies MapPreflightResult;
    }
    throw Error('Unknown map analysis request');
}
let latestPreflight: unknown;
/** The game data, catalog and room templates the page's native editor reads, loaded by this worker from the same files.
 *  The page's item data is this game data with item rows appended; only those rows travel. */
let preflightNative:
    | Promise<{
          data: NativeGameData;
          catalog: Awaited<ReturnType<typeof loadNativeGameData>>['catalog'];
          templates: NativeRoomTemplate[];
      }>
    | undefined;
let preflightItems: {key: string; data: NativeGameData} | undefined;
async function preflightSource(items: readonly unknown[]) {
    const native = await (preflightNative ??= (async () => {
        const [{data, catalog}, rooms] = await Promise.all([loadNativeGameData(), nativeRoomCatalog.load()]);
        return {data, catalog, templates: rooms.templates};
    })().catch(error => {
        preflightNative = undefined;
        throw error;
    }));
    if (!items.length) return native;
    const key = JSON.stringify(items);
    if (preflightItems?.key !== key) {
        const base = native.data;
        preflightItems = {
            key,
            data: {...base, Item: {...base.Item!, Blocks: [...base.Item!.Blocks, ...(items as NonNullable<NativeGameData['Item']>['Blocks'])]}}
        };
    }
    return {...native, data: preflightItems.data};
}
const authoringCheck = new MapCheckComputation();
let authoringAbort: AbortController | undefined;
const authoringQueue = serialQueue();
let authoringJob: {key: string; promise: Promise<unknown>} | undefined;
let authoringId: unknown;
