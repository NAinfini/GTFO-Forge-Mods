/** 扫描覆盖（合同 §4.2.9）：覆盖、大小与移动路线挂在**作者克隆的** ChainedPuzzle 块上，一个宿主一个副本：
 *  原版或共用预设先经 `ownScan` 复制并改写这一个宿主，改一个宿主不影响别的宿主。覆盖按作者块 id 存在
 *  `MapProject.scanCoverage`（`{puzzle, rows}`），不挂在块上、也不进原生 `fields`。导出写
 *  `forge/scan-coverage.forge`，形状照模组 `ScanCoverageDocument.cs`。
 *
 *  行身份是块 + 组件序号（`ChainedPuzzleInstance.Data.persistentID` + 展开后的组件序号），不是宿主；
 *  带路线的块在导出时必须恰好被一个宿主引用，否则拒绝。`puzzle` 是作者块 id，数值编号每次编译从
 *  `game.bindings.blocks[puzzle].id` 现取。 */
import {formatVersion} from '../forge-version.ts';
import {jsonEqual, jsonFileText, deepCopyForgeJson} from '../json.ts';
import {mapPluginFolder} from './map-plugin-folder.ts';
import {finiteSingle} from './map-room-point.ts';
import {blockFor, nativeDataBlock} from './map-native-lookup.ts';
import {editNativeBlock} from './map-native-document.ts';
import {visitGameBlocks, walkReferences} from './map-native-references.ts';
import {nativeNumber, nativeObject, nativeObjects} from './map-native-values.ts';
import {extractionExit} from './map-extraction.ts';
import type {NativeEditingDocument, NativeGameData, NativeGameDocument} from './map-native-types.ts';
import {copyNativeAuthoredValue, decodeNativeFields} from './map-native-codec.ts';
import {isExclusiveNativeBlock} from './map-native-block-use.ts';
import {sceneScan} from './map-native-scene-scan.ts';
import {collectScanPlacementDocuments} from './map-scan-placement.ts';
import type {PlacementRoom} from './map-room-locators.ts';
import type {RuntimeRoomLocator} from './map-balance-report.ts';
import type {MapProject, MapScanCoverage, MapScanMovement, MapScanPlayers, NativeBlock} from './map-types.ts';
import {mapObjectFixedItemAddress} from './map-object-address.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {scanAppearanceProblems, hasScanSettings} from './map-scan-appearance.ts';
import {nativeScanFacts} from './map-scan-preview.ts';

const mapScanCoverageMaximumRows = 512;
export const mapScanCoverageDocumentPath = mapPluginFolder + '/forge/scan-coverage.forge';
/** 移动型预设（合同 §4.2.9）：只有这些 ChainedPuzzleType 能画路线，运行时以 `CP_Bioscan_Core.IsMovable`
 *  为准，网站先按这份清单拒绝。 */
export const scanCoverageMovableTypes: readonly number[] = Object.freeze([21, 22, 24, 31, 38, 42, 43, 52, 60]);
/** CP_BasicMovable.IsMoveConfigured requires more than one position (RVA 0x1861A60). */
export const scanCoverageMinimumRoutePoints = 2;
/** 移动方式（原版 `ChainedPuzzles.MovementType` 的三个值，dump.cs 610266），写 `CP_BasicMovable.m_typeOfMovement`。 */
export const scanMovementTypes: readonly MapScanMovement[] = Object.freeze(['None', 'Directional', 'Circular']);
export const scanTeamSpeedsValid = (value: unknown): value is [number, number, number, number] =>
    Array.isArray(value) && value.length === 4 && value.every(finiteSingle);
/** CP_PlayerScanner stores both the radius and its squared value as Singles. */
export const scanRadiusValid = (value: unknown): value is number => finiteSingle(value) && Number.isFinite(Math.fround(Math.fround(value) ** 2));
/** 一组同时扫描最多几个点，与模组 `ScanCoverage.MaximumGroupPoints` 同值。 */
export const scanGroupMaximumPoints = 64;
/** 同一个扫描最多几件必须带的物品：原版复制状态只有 8 位。 */
export const scanRequiredItemLimit = 8;
const vector3 = (value: unknown): value is [number, number, number] => Array.isArray(value) && value.length === 3 && value.every(finiteSingle);

/** 一关写覆盖文档要读到的全部事实：关卡槽位、能换算位姿的房间、工程、编译出的原生文档，以及这一关自己的
 *  导出重编号（`nativeExportNumbering(data).forLevel(game).ids`）。编号按关卡取，不能在关卡之间共用一张表：
 *  同一个视图编号在两关会导出成不同的数。 */
export interface ScanCoverageLevel {
    id: string;
    reference: string;
    rooms: ReadonlyMap<string, PlacementRoom>;
    project: MapProject;
    game: NativeGameDocument;
    data: NativeGameData;
    exportedIds: ReadonlyMap<string, number>;
}

/** 扫描宿主（合同 §4.2.9）：门的扫描组件归门宿主，场景扫描归世界事件对象宿主。 */
export type ObjectiveScanField = 'ChainedPuzzleToActive' | 'ChainedPuzzleMidObjective' | 'ChainedPuzzleAtExit';
export type ScanCoverageHost =
    | {kind: 'door'; layoutId: number; zoneIndex: number}
    | {kind: 'scene'; placementId: string}
    | {kind: 'objective'; objectiveId: number; field: ObjectiveScanField};

/** 主要目标的撤离扫描（`ChainedPuzzleAtExit`）在编译出的原版数据里的编号；没有撤离扫描时为 `undefined`。 */
function exitScanViewId(game: NativeGameDocument): number | undefined {
    const objectiveId = nativeNumber(nativeObject(nativeObject(game.level.MainLayerData)?.ObjectiveData)?.DataBlockId);
    const id = nativeNumber(game.blocks.WardenObjective?.find(block => block.persistentID === objectiveId)?.ChainedPuzzleAtExit);
    return id !== undefined && id > 0 ? id : undefined;
}

/** Resolve the scan on its real owner; all source and wave editors use this address. */
export function scanForHost(game: NativeEditingDocument, data: NativeGameData, host: ScanCoverageHost): number | undefined {
    if (host.kind === 'objective') return nativeNumber(blockFor(game, data, 'WardenObjective', host.objectiveId)?.[host.field]);
    if (host.kind === 'scene') return nativeNumber(sceneScan(game, data, host.placementId).placement.ChainedPuzzle);
    return nativeNumber(
        nativeObjects(blockFor(game, data, 'LevelLayout', host.layoutId)?.Zones).find(zone => nativeNumber(zone.LocalIndex) === host.zoneIndex)
            ?.ChainedPuzzleToEnter
    );
}

/** 作者块 id → 视图编号；解析不到就是 `undefined`。 */
export function scanViewId(game: NativeGameDocument, authorId: string): number | undefined {
    const binding = game.bindings?.blocks?.[authorId];
    return binding?.type === 'ChainedPuzzle' ? binding.id : undefined;
}
/** 视图编号写着的块属于哪个作者块 id。 */
function scanAuthorId(game: NativeGameDocument, viewId: number): string | undefined {
    for (const [authorId, binding] of Object.entries(game.bindings?.blocks ?? {}))
        if (binding.type === 'ChainedPuzzle' && binding.id === viewId) return authorId;
    return undefined;
}

/** 作者克隆的 ChainedPuzzle 块（`ownScan` 的产物）：原版或共用预设先复制，且只被一个宿主引用。
 *  返回作者块 id。 */
export function ownScan(project: MapProject, game: NativeEditingDocument, data: NativeGameData, host: ScanCoverageHost): string {
    if (host.kind === 'objective') {
        const sourceId = scanForHost(game, data, host);
        if (!sourceId) throw Error(t('map.changedProject'));
        const id = ownScanBlock(game, data, sourceId);
        if (scanViewId(game, id) !== sourceId)
            editNativeBlock(game, data, 'WardenObjective', host.objectiveId, row => {
                row[host.field] = scanViewId(game, id)!;
            });
        return id;
    }
    if (host.kind === 'door') {
        const layout = blockFor(game, data, 'LevelLayout', host.layoutId);
        const zone = nativeObjects(layout?.Zones).find(row => nativeNumber(row.LocalIndex) === host.zoneIndex);
        const sourceId = nativeNumber(zone?.ChainedPuzzleToEnter);
        if (!sourceId) throw Error(t('mapProject.scan_coverage_host', {host: `door:${host.layoutId}:${host.zoneIndex}`}));
        const id = ownScanBlock(game, data, sourceId);
        if (scanViewId(game, id) !== sourceId)
            editNativeBlock(game, data, 'LevelLayout', host.layoutId, root => {
                const target = nativeObjects(root.Zones).find(row => nativeNumber(row.LocalIndex) === host.zoneIndex);
                if (!target) throw Error(t('mapProject.scan_coverage_host', {host: `door:${host.layoutId}:${host.zoneIndex}`}));
                target.ChainedPuzzleToEnter = scanViewId(game, id)!;
            });
        return id;
    }
    if (host.kind !== 'scene') throw Error(t('mapProject.scan_coverage_host', {host: String((host as {kind: string}).kind)}));
    const row = sceneScan(game, data, host.placementId);
    const sourceId = nativeNumber(row.placement.ChainedPuzzle);
    if (!sourceId) throw Error(t('mapProject.scan_coverage_host', {host: `scene:${host.placementId}`}));
    const id = ownScanBlock(game, data, sourceId);
    if (scanViewId(game, id) !== sourceId)
        editNativeBlock(game, data, 'LevelLayout', row.layoutId, root => {
            const zone = nativeObjects(root.Zones).find(candidate => nativeNumber(candidate.LocalIndex) === row.zoneIndex);
            const target = zone && nativeObjects(zone.WorldEventChainedPuzzleDatas).find(candidate => candidate.authorId === host.placementId);
            if (!target) throw Error(t('mapProject.scan_coverage_host', {host: `scene:${host.placementId}`}));
            target.ChainedPuzzle = scanViewId(game, id)!;
        });
    return id;
}

/** 宿主本来就指向本工程独占的作者块时返回它；原版或共用块按 3 000 000 起的第一个空号复制一份并登记
 *  `block:<uuid>` binding（与波次库同一条身份规则），返回新作者块 id。 */
function ownScanBlock(game: NativeEditingDocument, data: NativeGameData, sourceId: number): string {
    const existing = scanAuthorId(game, sourceId);
    if (existing && isExclusiveNativeBlock(game, data, 'ChainedPuzzle', sourceId)) return existing;
    const source = blockFor(game, data, 'ChainedPuzzle', sourceId);
    if (!source) throw Error(t('mapProject.scan_coverage_block', {id: sourceId}));
    let id = 3_000_000;
    while (blockFor(game, data, 'ChainedPuzzle', id)) id++;
    const decoded = decodeNativeFields(source, 'ChainedPuzzle', game.bindings);
    (game.blocks.ChainedPuzzle ??= []).push({
        ...copyNativeAuthoredValue(decoded),
        persistentID: id,
        name: `${typeof source.name === 'string' ? source.name : sourceId} · scan copy`
    });
    const key = `block:${crypto.randomUUID()}`;
    game.bindings.blocks[key] = {type: 'ChainedPuzzle', id, ...(nativeDataBlock(data, 'ChainedPuzzle', sourceId) ? {sourceId} : {})};
    return key;
}

/** 写扫描覆盖：先按块自己的组件清单与预设类型校验，再落到工程级列表；`rows` 为空就删掉整条。 */
export function setScanCoverage(project: MapProject, game: NativeGameDocument, data: NativeGameData, puzzle: string, rows: MapScanCoverage[]): void {
    const viewId = scanViewId(game, puzzle),
        block = viewId === undefined ? undefined : game.blocks.ChainedPuzzle?.find(candidate => candidate.persistentID === viewId);
    if (!block) throw Error(t('mapProject.scan_coverage_not_owned', {id: puzzle}));
    if (viewId === exitScanViewId(game)) throw Error(t('mapExtraction.exitScanRows'));
    const problems = scanCoverageBlockProblems(block, rows, puzzle);
    if (problems.length) throw Error(problems.join('\n'));
    project.scanCoverage = [
        ...(project.scanCoverage ?? []).filter(entry => entry.puzzle !== puzzle),
        ...(rows.length ? [{puzzle, rows: deepCopyForgeJson(rows)}] : [])
    ];
}

interface ScanRound {
    authorId: unknown;
    type: number;
    first: number;
    count: number;
    group: boolean;
}
/** Group sizes come from the native prefab's serialized m_amountOfPuzzles, never its name, unless the author set `points`
 *  on the group's first scan. `pointsOf` answers that from the round and its first ordinal. */
function scanRoundsBy(block: NativeBlock, pointsOf: (authorId: unknown, first: number) => number | undefined): ScanRound[] {
    let first = 0;
    return nativeObjects(block.ChainedPuzzle).map(round => {
        const type = nativeNumber(round.PuzzleType) ?? -1,
            native = nativeScanFacts.get().presets.find(row => row.id === type)?.clusterCount ?? 1;
        const group = native > 1,
            count = group ? (pointsOf(round.authorId, first) ?? native) : native;
        const row = {authorId: round.authorId, type, first, count, group};
        first += count;
        return row;
    });
}
export const scanRounds = (block: NativeBlock, rows: readonly MapScanCoverage[] = []) =>
    scanRoundsBy(block, (_, first) => rows.find(row => row.component === first)?.points);
export function scanExpandedTypes(block: NativeBlock, rows: readonly MapScanCoverage[] = []): number[] {
    return scanRounds(block, rows).flatMap(round => Array.from({length: round.count}, () => round.type));
}
/** The player rule a scan type carries natively (CP_PlayerScanner.m_playerRequirement: None=0, All=1, Solo=2).
 *  A row the author did not give a rule keeps this one; writing `any` would clear a RequireAll scan's full-team rule. */
export function nativeScanPlayers(type: number | undefined): MapScanPlayers {
    const requirement = nativeScanFacts.get().presets.find(p => p.id === type)?.scanners[0]?.players;
    return requirement === 1 ? {rule: 'team'} : requirement === 2 ? {rule: 'range', min: 1, max: 1} : {rule: 'any'};
}
/** 改一组的点数：这组多出来的点的设置删掉，后面各轮的序号跟着挪，别的行原样。 */
export function withScanGroupPoints(rows: readonly MapScanCoverage[], round: Pick<ScanRound, 'first' | 'count'>, points: number): MapScanCoverage[] {
    const end = round.first + round.count,
        delta = points - round.count,
        first = rows.find(row => row.component === round.first);
    return [
        ...rows.flatMap(row =>
            row.component === round.first
                ? []
                : row.component >= round.first + points && row.component < end
                  ? []
                  : [row.component >= end ? {...row, component: row.component + delta} : row]
        ),
        {...(first ?? {component: round.first, coverage: 'preset' as const}), points}
    ].sort((a, b) => a.component - b.component);
}
/** Preserve the scan row's native component address when an author moves/removes a round. The existing round
 * authorId is already canonical; only the derived flat ordinal changes, including cluster children. */
export function reconcileScanCoverageRows(project: MapProject, before: NativeEditingDocument, after: NativeEditingDocument): void {
    const slots = (rounds: readonly ScanRound[]) => rounds.flatMap(round => Array.from({length: round.count}, (_, child) => ({round: round.authorId, child})));
    for (const entry of project.scanCoverage ?? []) {
        const fromId = scanViewId(before, entry.puzzle),
            toId = scanViewId(after, entry.puzzle);
        const from = before.blocks.ChainedPuzzle?.find(b => b.persistentID === fromId),
            to = after.blocks.ChainedPuzzle?.find(b => b.persistentID === toId);
        if (!from || !to) continue; // Newly owned or deleted blocks are handled by the host's existing ownership path.
        if (jsonEqual(from.ChainedPuzzle, to.ChainedPuzzle)) continue;
        // A round keeps its authored size across a move; only the flat ordinals change.
        const before_ = scanRounds(from, entry.rows),
            sizes = new Map(
                before_.flatMap(round => {
                    const points = entry.rows.find(row => row.component === round.first)?.points;
                    return points === undefined ? [] : [[round.authorId, points] as const];
                })
            );
        const after_ = scanRoundsBy(to, authorId => sizes.get(authorId)),
            previous = slots(before_),
            next = slots(after_);
        entry.rows = entry.rows
            .flatMap(row => {
                const source = previous[row.component];
                if (!source || typeof source.round !== 'string')
                    throw Error(t('mapProject.scan_coverage_component', {path: entry.puzzle, component: row.component}));
                const component = next.findIndex(target => target.round === source.round && target.child === source.child);
                if (component < 0) return [];
                const {points, ...rest} = row;
                return [{...rest, component, ...(points !== undefined && after_.some(round => round.group && round.first === component) ? {points} : {})}];
            })
            .sort((a, b) => a.component - b.component);
    }
    if (project.scanCoverage) project.scanCoverage = project.scanCoverage.filter(entry => entry.rows.length);
}

/** 一份覆盖的毛病（作者级文案）。`path` 只用于把话说清楚。 */
function scanCoverageBlockProblems(block: NativeBlock, coverage: MapScanCoverage[], path: string): string[] {
    const problems: string[] = [],
        types = scanExpandedTypes(block, coverage),
        rounds = scanRounds(block, coverage);
    for (const [index, row] of coverage.entries()) {
        const at = `${path}.scanCoverage[${index}]`;
        if (!Number.isInteger(row.component) || row.component < 0)
            problems.push(t('mapProject.scan_coverage_component', {path: at, component: String(row.component)}));
        else if (row.component >= types.length) problems.push(t('mapProject.scan_coverage_component', {path: at, component: row.component}));
        if (row.coverage === 'radius') {
            if (!scanRadiusValid(row.radius)) problems.push(t('mapProject.scan_coverage_radius', {path: at}));
        } else if (row.radius !== undefined) problems.push(t('mapProject.scan_coverage_radius', {path: at}));
        if (!hasScanSettings(row)) problems.push(t('mapProject.scan_coverage_preset', {path: at}));
        for (const part of scanAppearanceProblems(row))
            problems.push(t('mapProject.scan_coverage_appearance', {n: row.component + 1, part: t('mapInspector.scanAppearance.' + part)}));
        if (row.teamSpeeds !== undefined && !scanTeamSpeedsValid(row.teamSpeeds)) problems.push(t('mapProject.scan_coverage_team_speeds', {path: at}));
        if (row.position !== undefined && !vector3(row.position?.position)) problems.push(t('mapProject.scan_coverage_position', {path: at}));
        if (
            row.points !== undefined &&
            (!Number.isInteger(row.points) ||
                row.points < 1 ||
                row.points > scanGroupMaximumPoints ||
                !rounds.some(round => round.group && round.first === row.component))
        )
            problems.push(t('mapProject.scan_coverage_points', {path: at, max: scanGroupMaximumPoints}));
        if (
            row.requiredItems !== undefined &&
            (!Array.isArray(row.requiredItems) || !row.requiredItems.length || row.requiredItems.length > scanRequiredItemLimit)
        )
            problems.push(t('mapProject.scan_coverage_required_items', {path: at, max: scanRequiredItemLimit}));
        if (row.reduceSpeed !== undefined && (!finiteSingle(row.reduceSpeed) || row.reduceSpeed < 0))
            problems.push(t('mapProject.scan_coverage_reduce_speed', {path: at}));
        const type = types[row.component];
        if (row.movement !== undefined) {
            if (!scanMovementTypes.includes(row.movement)) problems.push(t('mapProject.scan_coverage_movement', {path: at}));
            // 只有移动型预设带 CP_BasicMovable：别的预设写了移动方式也没有组件可写，明确拒绝。
            if (!scanCoverageMovableTypes.includes(type)) problems.push(t('mapProject.scan_coverage_movable', {path: at, type: String(type)}));
        }
        if (row.route === undefined) continue;
        if (!scanCoverageMovableTypes.includes(type)) problems.push(t('mapProject.scan_coverage_movable', {path: at, type: String(type)}));
        if (!Array.isArray(row.route.points) || row.route.points.length < scanCoverageMinimumRoutePoints)
            problems.push(t('mapProject.scan_coverage_route_points', {path: at, min: scanCoverageMinimumRoutePoints}));
        if (Array.isArray(row.route.points) && row.route.points.some(point => !vector3(point?.position)))
            problems.push(t('mapProject.scan_coverage_route_point', {block: path}));
        if (!finiteSingle(row.route.speed)) problems.push(t('mapProject.scan_coverage_route_speed', {path: at}));
    }
    return problems;
}

/** 引用这个 ChainedPuzzle 块的宿主数（合同 §4.2.9）：带路线的块导出时必须恰好一个。 */
function chainedPuzzleHostCount(game: NativeGameDocument, data: NativeGameData, puzzleId: number): number {
    let count = 0;
    const visit = (value: NativeBlock, owner: string): void =>
        walkReferences(value, owner, (type, id) => type === 'ChainedPuzzle' && id === puzzleId && count++);
    visit(game.level, 'Rundown');
    visitGameBlocks(game, data, (type, block) => visit(block, type));
    return count;
}

/** 一关里所有已持久化的覆盖行的毛病：作者块在编译视图里解析得到、组件序号、半径、路线类型与路线宿主唯一性。 */
function scanCoverageProblems(level: ScanCoverageLevel): string[] {
    const problems: string[] = [],
        exitScan = exitScanViewId(level.game);
    for (const entry of level.project.scanCoverage ?? []) {
        const viewId = scanViewId(level.game, entry.puzzle),
            block = viewId === undefined ? undefined : level.game.blocks.ChainedPuzzle?.find(candidate => candidate.persistentID === viewId);
        if (!block) {
            problems.push(t('mapProject.scan_coverage_unresolved', {block: entry.puzzle}));
            continue;
        }
        // 撤离扫描只开放半径和颜色，二者存在撤离点上，不走覆盖行。
        if (viewId === exitScan) {
            problems.push(t('mapExtraction.exitScanRows'));
            continue;
        }
        problems.push(...scanCoverageBlockProblems(block, entry.rows, entry.puzzle));
        if (entry.rows.some(row => row.route !== undefined) && chainedPuzzleHostCount(level.game, level.data, viewId!) !== 1)
            problems.push(t('mapProject.scan_coverage_route_shared', {block: entry.puzzle}));
    }
    return problems;
}

interface ScanCoveragePackageRow {
    level: string;
    chainedPuzzleId: number;
    component: number;
    coverage: 'radius' | 'room' | 'zone' | 'preset';
    radius?: number;
    route?: {points: {locator: RuntimeRoomLocator; p_u: number[]}[]; speed: number};
    teamSpeeds?: [number, number, number, number];
    movement?: MapScanMovement;
    players?: MapScanCoverage['players'];
    colors?: MapScanCoverage['colors'];
    shape?: MapScanCoverage['shape'];
    position?: {locator: RuntimeRoomLocator; p_u: number[]};
    points?: number;
    requiredItems?: string[];
    reduceSpeed?: number;
    text?: string;
}
interface ScanCoveragePackageDocument {
    schemaVersion: string;
    scans: ScanCoveragePackageRow[];
}

/** 撤离（撤离点或房间自带撤离）上的半径与颜色写成这一关撤离扫描每个有扫描圈的组件一行（合同 §4.5 M13）：只有 `radius`
 *  （没有半径时是 `preset`）、任何人数都算在内的玩家规则和颜色，没有房间 / 区域、形状、路线与人数倍率。
 *  编译已经把撤离扫描换成本关自己的一份，所以这些行只落在撤离用的块上。 */
function extractionScanRows(level: ScanCoverageLevel): ScanCoveragePackageRow[] {
    const point = extractionExit(level.project);
    if (!point || (point.radius === undefined && !point.colors)) return [];
    const viewId = exitScanViewId(level.game),
        block = viewId === undefined ? undefined : level.game.blocks.ChainedPuzzle?.find(candidate => candidate.persistentID === viewId);
    if (viewId === undefined || !block) throw Error(t('mapExtraction.exitScanMissing', {level: level.project.name || level.id}));
    const chainedPuzzleId = level.exportedIds.get(`ChainedPuzzle:${viewId}`) ?? viewId,
        rows: ScanCoveragePackageRow[] = [];
    scanExpandedTypes(block).forEach((type, component) => {
        if (nativeScanFacts.get().presets.find(p => p.id === type)?.scanners.length === 0) return;
        rows.push({
            level: level.reference,
            chainedPuzzleId,
            component,
            coverage: point.radius === undefined ? 'preset' : 'radius',
            ...(point.radius === undefined ? {} : {radius: point.radius}),
            players: {rule: 'any'},
            ...(point.colors ? {colors: deepCopyForgeJson(point.colors)} : {})
        });
    });
    return rows;
}

/** 整包一份扫描覆盖文档：每个作者 ChainedPuzzle 块的每条覆盖一行，`chainedPuzzleId` 取**这一关**重编号
 *  之后写进包的 id（同一视图编号在两关导出成不同的数，所以编号只能从关卡自己取）。 */
function scanCoverageDocument(levels: readonly ScanCoverageLevel[]): ScanCoveragePackageDocument {
    const scans: ScanCoveragePackageRow[] = [];
    for (const level of levels) {
        const problems = scanCoverageProblems(level);
        if (problems.length) throw Error(t('mapProject.scan_coverage_refused', {level: level.project.name || level.id, problems: problems.join('; ')}));
        const entries = deepCopyForgeJson(level.project.scanCoverage ?? []);
        const exitPuzzles = new Set((level.game.blocks.WardenObjective ?? []).map(block => nativeNumber(block.ChainedPuzzleAtExit)));
        // Every custom scan has an explicit unlimited default, including newly added rounds with no other overrides.
        for (const authored of level.project.native?.blocks ?? []) {
            if (authored.type !== 'ChainedPuzzle') continue;
            const puzzle = authored.id,
                binding = level.game.bindings?.blocks[puzzle];
            if (!binding || binding.type !== 'ChainedPuzzle' || nativeDataBlock(level.data, 'ChainedPuzzle', binding.id)) continue;
            // Expedition completion owns the native exit scan. Cloning its block does not
            // author an override; do not invent an unlimited-players row for that sole host.
            if (exitPuzzles.has(binding.id) && chainedPuzzleHostCount(level.game, level.data, binding.id) === 1) continue;
            const block = level.game.blocks.ChainedPuzzle?.find(b => b.persistentID === binding.id);
            if (!block || !chainedPuzzleHostCount(level.game, level.data, binding.id)) continue;
            let entry = entries.find(e => e.puzzle === puzzle);
            if (!entry) {
                entry = {puzzle, rows: []};
                entries.push(entry);
            }
            const types = scanExpandedTypes(block, entry.rows);
            types.forEach((type, component) => {
                if (nativeScanFacts.get().presets.find(p => p.id === type)?.scanners.length === 0) return;
                if (!entry!.rows.some(row => row.component === component)) entry!.rows.push({component, coverage: 'preset', players: nativeScanPlayers(type)});
            });
            entry.rows.sort((a, b) => a.component - b.component);
        }
        for (const entry of entries) {
            const viewId = scanViewId(level.game, entry.puzzle);
            if (viewId === undefined) throw Error(t('mapProject.scan_coverage_unresolved', {block: entry.puzzle}));
            const chainedPuzzleId = level.exportedIds.get(`ChainedPuzzle:${viewId}`) ?? viewId;
            const block = level.game.blocks.ChainedPuzzle?.find(b => b.persistentID === viewId),
                types = block ? scanExpandedTypes(block, entry.rows) : [];
            const placed = (point: {roomId: string; position: unknown}, code: string) => {
                if (!vector3(point.position)) throw Error(t(code, {block: entry.puzzle}));
                const pose = level.rooms.get(point.roomId);
                if (!pose) throw Error(t('mapProject.scan_coverage_route_room', {block: entry.puzzle, room: point.roomId}));
                const p_u = [...point.position] as [number, number, number];
                return {locator: deepCopyForgeJson(pose.locator), p_u};
            };
            for (const row of entry.rows) {
                if (scans.length >= mapScanCoverageMaximumRows) throw Error(t('mapProject.scan_coverage_limit', {limit: mapScanCoverageMaximumRows}));
                scans.push({
                    level: level.reference,
                    chainedPuzzleId,
                    component: row.component,
                    coverage: row.coverage,
                    ...(row.radius === undefined ? {} : {radius: row.radius}),
                    ...(row.route === undefined
                        ? {}
                        : {route: {points: row.route.points.map(point => placed(point, 'mapProject.scan_coverage_route_point')), speed: row.route.speed}}),
                    ...(row.position === undefined || row.route !== undefined ? {} : {position: placed(row.position, 'mapProject.scan_coverage_position')}),
                    ...(row.points === undefined ? {} : {points: row.points}),
                    ...(row.requiredItems === undefined
                        ? {}
                        : {
                              requiredItems: row.requiredItems.map(id =>
                                  mapObjectFixedItemAddress({project: level.project, bindings: level.game.bindings!, exportedIds: level.exportedIds}, id)
                              )
                          }),
                    ...(row.reduceSpeed === undefined ? {} : {reduceSpeed: row.reduceSpeed}),
                    ...(row.text === undefined ? {} : {text: row.text}),
                    ...(row.teamSpeeds === undefined ? {} : {teamSpeeds: [...row.teamSpeeds] as [number, number, number, number]}),
                    ...(row.movement === undefined ? {} : {movement: row.movement}),
                    players: deepCopyForgeJson(row.players ?? nativeScanPlayers(types[row.component])),
                    ...(row.colors === undefined ? {} : {colors: deepCopyForgeJson(row.colors)}),
                    ...(row.shape === undefined ? {} : {shape: {...row.shape}})
                });
            }
        }
        scans.push(...extractionScanRows(level));
    }
    return {schemaVersion: formatVersion, scans};
}

/** 包里要写的覆盖文件；一行都没有时不写文件。每关的编号从该关自己的 `exportedIds` 取。 */
export function collectScanCoverageDocuments(levels: readonly ScanCoverageLevel[]): Record<string, string> {
    const document = scanCoverageDocument(levels);
    return {
        ...collectScanPlacementDocuments(levels),
        ...(document.scans.length ? {[mapScanCoverageDocumentPath]: jsonFileText(document)} : {})
    };
}
