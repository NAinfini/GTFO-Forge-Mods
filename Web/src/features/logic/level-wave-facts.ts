import {deepCopyForgeJson} from '../../forge/json.ts';
import type {MapProject} from '../../forge/map/map-types.ts';
import type {MapRundown} from '../../forge/map/map-document.ts';
import {mapWaveResources, listedMapWaveResources} from '../../forge/map/map-wave-resources.ts';
import {namedWaveSpawnLabel} from '../../forge/map/map-wave-spawn.ts';
import {loadEditorGameData} from '../../forge/map/editor-game-data.ts';
import {loadNativeSchema} from '../../forge/map/native-schema.ts';
import {mainThreadBudget} from '../../forge/lib/main-thread-budget.ts';
import type {ResourceCatalogEntry} from './resource-data.ts';

/** 一关实际生成的波次表与选择器条目：只有这几行小数据离开读取，不带工程或可编辑的原生视图。 */
export interface LevelWaveFacts {
    entries: readonly ResourceCatalogEntry[];
    waves: readonly {id: string; authorWaveId?: string}[];
}
/** 读一关波次表要的全部输入：关卡身份、这一关的工程（它自己的房间档案不读）、Rundown 的房间档案和文案语言。 */
export interface LevelWaveFactsRequest {
    levelId: string;
    project: MapProject;
    library: MapRundown['roomLibrary'];
    language: string;
}
/** 页面把读取交给后台线程时用的入口；没有时在本线程读。 */
export type LevelWaveFactsReader = (request: LevelWaveFactsRequest) => Promise<LevelWaveFacts>;

async function loadWaveContext() {
    const {nativeRoomCatalog} = await import('../../forge/map/map-catalog.ts');
    const {loadRoomSources} = await import('../../forge/room/room-library-sources.ts');
    const {catalog, data} = await loadEditorGameData();
    await loadNativeSchema();
    // One page-lifetime verified source snapshot covers both native tables and room evidence.
    // Do not mix a cached native result with a freshly fetched room manifest on an undo read.
    const [rooms, roomSources] = await Promise.all([nativeRoomCatalog.load(), loadRoomSources()]);
    return {catalog, data, templates: rooms.templates, roomSources};
}
export type LevelWaveContext = Awaited<ReturnType<typeof loadWaveContext>>;
let wavesContext: Promise<LevelWaveContext> | undefined;
/** 这个线程里一份原生表、房间模板与房间来源；读失败不留下，下次重读。 */
export function levelWaveContext(): Promise<LevelWaveContext> {
    return (wavesContext ??= loadWaveContext().catch(error => {
        wavesContext = undefined;
        throw error;
    }));
}

/** 一关的波次表：解析这一关锁定的房间、按读资源的口径编原生规则、列出波次。页面与后台线程走同一个函数。 */
export async function computeLevelWaveFacts({levelId, project, library, language}: LevelWaveFactsRequest, context: LevelWaveContext): Promise<LevelWaveFacts> {
    const {resolveMapRoomParts} = await import('../../forge/map/map-room-library.ts');
    const {compileNativeRules} = await import('../../forge/map/map-native-rules.ts');
    // Resolve only this level's locked rooms, once for both readers. A sibling level cannot
    // make this level's authoring resource list unavailable. An edited document is frozen and
    // resolving writes the room parts into the rooms, so the level resolves on its own editable copy.
    // The room archive is only read: it stays the shared frozen snapshot, whose rows are then proven once, not copied per level.
    const {roomLibrary: _own, ...fields} = project;
    // 在页面线程读时三步之间让出线程，几关的读取不连成一段几秒的卡顿。
    const page = mainThreadBudget();
    const opened = (await resolveMapRoomParts({...deepCopyForgeJson(fields), roomLibrary: library}, context.roomSources)).value;
    await page.yield();
    const game = await compileNativeRules(opened, context.data, context.catalog, context.templates, language, 'resource-read');
    await page.yield();
    const resources = await mapWaveResources(levelId, opened, game, context.data, {origins: 'all'});
    return {
        waves: resources.map(row => ({id: row.address, ...(row.composition ? {authorWaveId: row.composition.id} : {})})),
        entries: listedMapWaveResources(opened, resources).map(row => {
            const spawn = row.composition?.spawn;
            const en = namedWaveSpawnLabel(spawn, 'en'),
                zh = namedWaveSpawnLabel(spawn, 'zh');
            return {
                id: row.address,
                revision: row.revision,
                name: row.name + (en ? ' · ' + en : ''),
                nameZh: row.nameZh + (zh ? ' · ' + zh : ''),
                ...(row.unreadable ? {unreadable: row.unreadable} : {})
            };
        })
    };
}
