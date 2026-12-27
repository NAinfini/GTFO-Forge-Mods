import type {MapRundown} from '../../../forge/map/map-document.ts';
import {rundownLevelProject} from '../../../forge/map/map-rundown.ts';
import {mapCarryItemIds} from '../../../forge/map/map-carry-items.ts';
import {lowModelCatalog, nativeRoomCatalog} from '../../../forge/map/map-catalog.ts';
import {loadNativeGameData} from '../state/native-game-load.ts';
import type {NativeRoomTemplate} from '../../../forge/map/map-types.ts';
import type {EditorProblem} from '../../../shared/editor/problems.tsx';
import {t} from '../../../shared/i18n/i18n.ts';
import {behaviorInspectionSchemaVersion} from '../../../forge/behavior-library.ts';
import {mapProblemRows, mapProblemsFromRows, type MapProblemRow} from './map-problems.ts';
import {mapEquipmentProblems, type MapEquipmentLibrary} from './map-equipment-check.ts';
import type {EnemyMapLibraryState} from '../../enemy-editor/enemy-map-library.ts';
import type {MapSentryToolLibraryState} from './map-sentry-tool-problems.ts';
import type {LevelResourceScope} from '../../logic/level-resource-problems.ts';
import {nativeWaveExportProblems, createNativeWavePreparationCache} from './map-native-wave-problems.ts';
import type {NativeWaveCheckContext, MapReadProblem} from './map-native-wave-check.ts';
import {roomIdentity} from '../../../forge/room/room-library-model.ts';
import {mergeMapProblems} from './map-problem-presentation.ts';
import {errorMessage, isImmutableForgeJson} from '../../../forge/json.ts';
import {loadLandingFloors} from '../../../forge/map/map-dimension-landings.ts';
import {settled} from '../../../forge/storage/transaction-settle.ts';
import {MapExportCompiler} from '../../../forge/map/map-export-compiler.ts';
import {mtfoLayoutIssue} from '../../../forge/map/map-room-generation.ts';
import {encodeSelection} from '../state/map-selection.ts';
import type {DocumentVerification} from '../../../shared/storage/document-store.ts';

export interface MapCheckTaskInput {
    rundown: MapRundown;
    /** 打开这件作品时的完整读取核对还没回来，或核不过（原因）；核过了就不带。 */
    stored?: Exclude<DocumentVerification, 'passed'>;
    language: string;
    enemyLibrary?: EnemyMapLibraryState;
    sentryTools?: MapSentryToolLibraryState;
    equipment: MapEquipmentLibrary;
    resources: Omit<LevelResourceScope, 'project'>[];
    /** Present when the editor has native game data; the worker reads the data itself. */
    native?: {packageIdentity?: string};
    partsRevision: number;
    readAttempt?: number;
}
/** Preserve undefined, non-finite values, sparse properties, Maps and Errors in transport keys.
 * No lossy JSON coercion can alias a changed malformed input with an earlier valid one.
 * A deeply frozen branch (`isImmutableForgeJson`: the worker keeps every branch the page shared frozen, under the same object
 * from request to request) cannot change, so it is keyed by its identity number instead of its text: the retained keys stay
 * small instead of holding a copy of every level and its room archive as text. */
export function mapCheckContentKey(value: unknown): string {
    const tag = '__forge_check_key__',
        wrappers = new WeakSet<object>();
    const wrap = (kind: string, data: unknown) => {
        const row = {[tag]: kind, data};
        wrappers.add(row);
        return row;
    };
    return JSON.stringify(value, function (key, item) {
        if (item === undefined) return wrap(Object.hasOwn(this, key) ? 'undefined' : 'hole', null);
        if (typeof item === 'number' && (!Number.isFinite(item) || Object.is(item, -0)))
            return wrap('number', String(item) + (Object.is(item, -0) ? '-0' : ''));
        if (['function', 'symbol', 'bigint'].includes(typeof item)) throw Error('Unsupported check input');
        if (!item || typeof item !== 'object' || wrappers.has(item)) return item;
        if (isImmutableForgeJson(item)) return wrap('frozen', sharedId(item));
        if (item instanceof Map) return wrap('map', [...item]);
        if (item instanceof Error) return wrap('error', [item.name, item.message, Object.entries(item)]);
        if (Array.isArray(item) && Object.keys(item).some(key => !/^(0|[1-9][0-9]*)$/.test(key) || Number(key) >= item.length))
            return wrap('array', [item.length, Object.entries(item)]);
        // Escape authored marker-shaped records, so no author value can alias an encoded exception.
        if (Object.hasOwn(item, tag)) return wrap('object', Object.entries(item));
        return item;
    });
}
/** 页面按版本整份共享的库（`SharedSender.share`）在工作线程里同一版本就是同一个对象：缓存键只带它的编号，不序列化几 MB 的内容。 */
const sharedIds = new WeakMap<object, number>();
let nextShared = 0;
function sharedId(value: object): number {
    let id = sharedIds.get(value);
    if (id === undefined) sharedIds.set(value, (id = ++nextShared));
    return id;
}
function sharedKey(value: unknown): unknown {
    return value && typeof value === 'object' ? {shared: sharedId(value)} : value;
}
const libraryKey = <T extends {library?: unknown}>(state: T | undefined) => state && {...state, library: sharedKey(state.library)};
/** 一次检查请求的缓存键：作品库、哨塔工具和装备目录按共享编号，其余按内容。 */
export function mapCheckInputKey(input: MapCheckTaskInput): string {
    return mapCheckContentKey([
        behaviorInspectionSchemaVersion(),
        {
            ...input,
            enemyLibrary: libraryKey(input.enemyLibrary),
            sentryTools: libraryKey(input.sentryTools),
            equipment: input.equipment && {...input.equipment, catalog: sharedKey(input.equipment.catalog), items: sharedKey(input.equipment.items)}
        }
    ]);
}
/** The build-locked room catalog and game data, read once per worker lifetime by the worker itself. */
let nativeSource: Promise<{context: Omit<NativeWaveCheckContext, 'signal'>; preflightTemplates: NativeRoomTemplate[]}> | undefined;
function workerNativeSource() {
    return (nativeSource ??= (async () => {
        const [{data, catalog}, rooms] = await Promise.all([loadNativeGameData(), nativeRoomCatalog.load()]);
        return {context: {data, catalog, templates: rooms.templates}, preflightTemplates: [...rooms.templates, ...rooms.subrooms]};
    })().catch(error => {
        nativeSource = undefined;
        throw error;
    }));
}
const yieldCheck = () => new Promise<void>(resolve => setTimeout(resolve, 0));
/** One worker lifetime. Content-keyed level facts survive edits to other levels.
 * Each level keeps its last two contexts: a library read that flips to loading and back (opening a level refetches the author's enemies)
 * finds the rows of the context it returns to instead of checking every level again.
 * Resource reads and the package-wide allocation still use the ordinary validators. */
export class MapCheckComputation {
    private levels = new Map<string, {context: string; content: string; rows: EditorProblem[]}[]>();
    private preparation = createNativeWavePreparationCache();
    private compiler = new MapExportCompiler();
    constructor(private readonly computeLevel = mapProblemRows) {}
    async check(input: MapCheckTaskInput, signal: AbortSignal): Promise<EditorProblem[]> {
        const schemaVersion = behaviorInspectionSchemaVersion();
        let source: Awaited<ReturnType<typeof workerNativeSource>> | undefined, nativeFailure: string | undefined;
        try {
            source = await workerNativeSource();
        } catch (error) {
            nativeFailure = errorMessage(error);
        }
        signal.throwIfAborted();
        const templates = source?.preflightTemplates ?? [];
        const context = mapCheckContentKey([
            schemaVersion,
            'preflight',
            input.language,
            source !== undefined,
            libraryKey(input.enemyLibrary),
            libraryKey(input.sentryTools),
            input.rundown.carryItems
        ]);
        const result: EditorProblem[] = [],
            authored = new Map<string, EditorProblem[]>();
        for (const level of input.rundown.expeditions) {
            await yieldCheck();
            signal.throwIfAborted();
            const project = level.project,
                resource = input.resources.find(row => row.id === level.id);
            const references = project.rooms.flatMap(room => (room.reference ? [room.reference] : []));
            const archive = input.rundown.roomLibrary;
            const dependencySlice = (source: typeof archive) => {
                if (!source) return;
                const needed = new Set(references.map(roomIdentity));
                return {
                    ...source,
                    rooms: source.rooms.filter(row => needed.has(roomIdentity(row.reference))),
                    heads: source.heads.filter(row => needed.has(roomIdentity(row)))
                };
            };
            const relevantArchive = [dependencySlice(archive), dependencySlice(project.roomLibrary)];
            const {roomLibrary: _library, ...fields} = project;
            const content = mapCheckContentKey([fields, relevantArchive, resource]);
            const kept = this.levels.get(level.id) ?? [];
            let retained = kept.find(row => row.context === context && row.content === content);
            if (!retained) {
                const sources = new Set<MapProblemRow>(),
                    projected = rundownLevelProject(input.rundown, level);
                // 落点能不能落脚要读场地可落脚数据或房间地面：这一关有落点的房间先读进来。
                // 读不出时这一批落点不判（与检查器同一口径），导出读不出会拒绝。
                await settled(lowModelCatalog.load().then(models => loadLandingFloors(projected, templates, models)));
                signal.throwIfAborted();
                const rows = this.computeLevel(
                    projected,
                    templates,
                    input.language,
                    archive,
                    input.enemyLibrary,
                    input.sentryTools,
                    resource ? {...resource, project: projected} : {id: level.id, project: projected},
                    sources,
                    mapCarryItemIds(input.rundown.carryItems)
                );
                retained = {context, content, rows: mapProblemsFromRows(projected, rows, templates, sources)};
            }
            this.levels.set(level.id, [retained, ...kept.filter(row => row !== retained)].slice(0, 2));
            authored.set(level.id, retained.rows);
            if (input.rundown.packageSettings?.menuMode === 'mtfo') {
                const issue = mtfoLayoutIssue(project, input.language);
                if (issue) {
                    const zone = issue.missingZoneId;
                    result.push({
                        id: level.id + ':mtfo-layout',
                        severity: 'blocker',
                        message: issue.message,
                        ...(zone ? {field: {object: encodeSelection({type: 'zone', id: zone}), page: 'settings', field: ''}} : {})
                    });
                }
            }
            result.push(...retained.rows.map(row => ({...structuredClone(row), id: level.id + ':' + row.id})));
        }
        const current = new Set(input.rundown.expeditions.map(level => level.id));
        for (const id of this.levels.keys()) if (!current.has(id)) this.levels.delete(id);
        await yieldCheck();
        signal.throwIfAborted();
        result.push(...mapEquipmentProblems(input.rundown, input.equipment));
        if (input.stored)
            result.push(
                input.stored === 'checking'
                    ? {id: 'document:checking', severity: 'blocker', message: t('mapExport.documentChecking', {}, input.language)}
                    : {
                          id: 'document:unreadable',
                          severity: 'blocker',
                          message: t('mapExport.documentUnreadable', {detail: input.stored.failed}, input.language)
                      }
            );
        if (input.native && source) {
            result.push(
                ...(await nativeWaveExportProblems(
                    input.rundown,
                    source.context.data,
                    input.language,
                    undefined,
                    {...source.context, packageIdentity: input.native.packageIdentity, signal},
                    {cache: this.preparation, partsRevision: input.partsRevision, itemData: null, compiler: this.compiler},
                    authored
                ))
            );
        } else
            for (const level of input.rundown.expeditions)
                result.push({
                    id: level.id + ':wave:data-unavailable',
                    severity: 'blocker',
                    readState: 'failed',
                    message: t('mapNativeChecks.failed.waves', {}, input.language),
                    diagnostics: [{source: 'native-read', detail: nativeFailure ?? t('mapExport.nativeUnavailable', {}, input.language)}]
                } as MapReadProblem);
        signal.throwIfAborted();
        return mergeMapProblems(result);
    }
}
