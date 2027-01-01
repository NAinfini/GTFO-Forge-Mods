/** 撤离（合同 §4.5 M13）：关卡结束的位置只有一个，三选一：
 *  - `elevator`：玩家回到起始电梯撤离（原版 GoToElevator，`WinCondition` 0）；
 *  - `room`：用这间房自带的原版撤离（原版 GoToExitGeo，`WinCondition` 1）。只有预制体根上带原版出口组件
 *    `LG_LevelExitGeo` 的原版房可选（`nativeExitRooms`，即原版出口 geomorph 资源表 `CustomGeomorphs_Exit_1x1`）；
 *    包里只带房间定位符，扫描位置与所属 Area 全用游戏自己的，不写坐标；
 *  - `point`：玩家去这个点撤离（原版 GoToExitGeo，`WinCondition` 1）。ForgeMap 在该点建本关唯一的原生
 *    `LG_LevelExitGeo` 宿主，所以包里带房间定位符和房间局部位置。
 *  后两种都写进 `forge/extraction-point.forge`，每关一行。
 *
 *  撤离扫描只开放半径和颜色，二者存在撤离（`room` 或 `point`）上，导出时同时写进撤离文档和该关撤离扫描的覆盖行
 *  （`map-scan-coverage.ts`），所以半径只有这一份来源。撤离默认放主要层，次要层与附加层也能放。 */
import {formatVersion} from '../forge-version.ts';
import {mapPluginFolder} from './map-plugin-folder.ts';
import {finiteSingle} from './map-room-point.ts';
import {nativeSingleMax} from '../native-single.ts';
import {scanColorsValid} from './map-scan-appearance.ts';
import type {RuntimeRoomLocator} from './map-balance-report.ts';
import {placementRoomLocatable, type PlacementRoom, type PlacementRoomFacts} from './map-room-locators.ts';
import {authoredWaveAreas} from './map-wave-spawn.ts';
import type {RoomLibraryArchive} from '../room/room-library-model.ts';
import {blankRoomDesignForRoom} from '../room/blank-room-recipe.ts';
import {placementPose} from '../room/room-placement.ts';
import {isExtractionRoom} from './map-placement.ts';
import type {MapProject, MapScanColor} from './map-types.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {isRecord, jsonFileText, deepCopyForgeJson} from '../json.ts';

/** 画布与导出共用房间身份检查；点可在空中或井内，Area 由作者身份决定。 */
export function extractionRoomLocatable(rooms: readonly PlacementRoomFacts[], roomId: string): boolean {
    return placementRoomLocatable(rooms.find(room => room.id === roomId));
}

/** 撤离点可选的稳定 Area 身份；与波次 Area 选择共用房间版本里的同一份身份表。 */
export function extractionAreas(
    project: Pick<MapProject, 'rooms' | 'roomLibrary'>,
    roomId: string,
    roomLibrary: RoomLibraryArchive | undefined = project.roomLibrary
) {
    return authoredWaveAreas(roomLibrary === project.roomLibrary ? project : {...project, roomLibrary}, roomId);
}

export interface MapExtractionPoint {
    kind: 'point';
    /** `MapProject.rooms[].id`；Area 身份只在这间房的锁定版本中解释。 */
    roomId: string;
    areaId: string;
    /** 游戏坐标：房间预制体根的 Unity 局部（米）。 */
    position: [number, number, number];
    /** 绕 +Y 的朝向（Unity 度数）。 */
    yaw: number;
    /** 撤离扫描的半径（米）。不写就沿用扫描预设自己的圈。 */
    radius?: number;
    /** 撤离扫描的颜色（原生扫描颜色模式 1 到 6）。不写就沿用扫描预设自己的颜色。 */
    colors?: MapScanColor[];
}
/** 用这间房自带的原版撤离：房间必须带原版出口组件（`nativeExitRooms`）。没有坐标，扫描半径与颜色同撤离点。 */
export interface MapExtractionRoom {
    kind: 'room';
    roomId: string;
    radius?: number;
    colors?: MapScanColor[];
}
/** 走出口宿主的撤离（原版 GoToExitGeo）：房间自带的原版撤离或作者放的撤离点。 */
export type MapExtractionExit = MapExtractionPoint | MapExtractionRoom;
export type MapExtraction = {kind: 'elevator'} | MapExtractionExit;

const mapExtractionDocumentFile = 'extraction-point.forge';
export const mapExtractionDocumentPath = mapPluginFolder + '/forge/' + mapExtractionDocumentFile;

export const elevatorExtraction = (): MapExtraction => ({kind: 'elevator'});

/** 撤离的原生终点与所在房间：电梯撤离是起始房的电梯，另两种是出口宿主所在的房间；没设就是 `null`。 */
export function extractionEndpoint(project: {
    entryRoomId?: string | null;
    extraction?: MapExtraction | null;
}): {endpoint: 'elevator' | 'exit'; roomId: string | null} | null {
    const extraction = project.extraction;
    if (!extraction) return null;
    return extraction.kind === 'elevator' ? {endpoint: 'elevator', roomId: project.entryRoomId ?? null} : {endpoint: 'exit', roomId: extraction.roomId};
}
export function extractionRoomId(project: Pick<MapProject, 'entryRoomId' | 'extraction'>): string | null {
    return extractionEndpoint(project)?.roomId ?? null;
}
export function extractionPoint(project: {extraction?: MapExtraction | null}): MapExtractionPoint | null {
    return project.extraction?.kind === 'point' ? project.extraction : null;
}
/** 走出口宿主的撤离（房间自带或撤离点），撤离扫描的半径与颜色存在它上面；电梯撤离或没设是 `null`。 */
export function extractionExit(project: {extraction?: MapExtraction | null}): MapExtractionExit | null {
    const extraction = project.extraction;
    return extraction && extraction.kind !== 'elevator' ? extraction : null;
}
/** 能用自带原版撤离的房间：原版出口 geomorph（预制体根上带 `LG_LevelExitGeo`）。自建房和复制来的房间没有这个组件。 */
export function nativeExitRooms<Room extends {sourcePrefab?: string | null}>(project: {rooms: readonly Room[]}): Room[] {
    return project.rooms.filter(room => isExtractionRoom(room));
}
/** 改用这间房自带的原版撤离；撤离扫描的半径与颜色留着。 */
export function setRoomExtraction(project: Pick<MapProject, 'extraction'>, roomId: string): void {
    const previous = extractionExit(project);
    project.extraction = {
        kind: 'room',
        roomId,
        ...(previous?.radius === undefined ? {} : {radius: previous.radius}),
        ...(previous?.colors ? {colors: previous.colors} : {})
    };
}

/** 撤离点在选择与摆放里的固定编号：一关只有一个。 */
export const extractionPointId = 'extraction';

/** 把撤离放到某房间的这个点（游戏坐标，米）。自建房的 Area 按点落在哪块地面推出（与摆放位同一条 `placementPose`）；
 *  原版房没有 Area 的范围数据：同房间保留 Area，换房间取该房间第一项供作者继续选择。 */
export function moveExtractionPoint(
    project: Pick<MapProject, 'extraction' | 'rooms' | 'roomLibrary'>,
    roomId: string,
    position: readonly number[],
    yaw?: number,
    roomLibrary?: RoomLibraryArchive
): void {
    const previous = extractionPoint(project),
        scan = extractionExit(project);
    const areas = extractionAreas(project, roomId, roomLibrary),
        room = project.rooms.find(row => row.id === roomId),
        design = room && blankRoomDesignForRoom(room, roomLibrary ?? project.roomLibrary),
        located = design && placementPose(design, position)?.area,
        areaId =
            located && areas.some(area => area.id === located)
                ? located
                : previous?.roomId === roomId && areas.some(area => area.id === previous.areaId)
                  ? previous.areaId
                  : areas[0]?.id;
    if (!areaId) throw Error(t('mapExtraction.areaUnlocatable', {room: roomId}));
    const facing = yaw ?? previous?.yaw ?? 0;
    if (unityYawDegrees(facing) === null) throw Error(t('mapExtraction.facingInvalid'));
    project.extraction = {
        kind: 'point',
        roomId,
        areaId,
        position: [position[0] ?? 0, position[1] ?? 0, position[2] ?? 0],
        yaw: facing,
        ...(scan?.radius === undefined ? {} : {radius: scan.radius}),
        ...(scan?.colors ? {colors: scan.colors} : {})
    };
}

/** 一句话说清撤离在哪（导出摘要与关卡列表用）；还没设就是 `null`。 */
export function extractionSummary(
    project: Pick<MapProject, 'rooms' | 'extraction'>,
    language?: string,
    roomName?: (room: MapProject['rooms'][number]) => string
): string | null {
    const extraction = project.extraction;
    if (!extraction) return null;
    if (extraction.kind === 'elevator') return t('mapExtraction.summaryElevator', {}, language);
    const found = project.rooms.find(row => row.id === extraction.roomId);
    // 作者看的界面传入玩家能看懂的房间名（模板只有英文资源名）；导出与存档用的是房间自己的名字。
    const room = found ? (roomName ? roomName(found) : found.name) : extraction.roomId;
    const key = extraction.kind === 'room' ? 'mapExtraction.summaryRoom' : 'mapExtraction.summaryPoint';
    return t(extraction.radius === undefined ? key : key + 'Radius', {room, radius: extraction.radius ?? 0}, language);
}

/** CP_PlayerScanner stores both the radius and its squared value as Singles. */
export const extractionRadiusValid = (value: unknown): value is number =>
    finiteSingle(value) && value > 0 && Number.isFinite(Math.fround(Math.fround(value) ** 2));

/** 存着的 yaw 就是包里的 Unity 度数；放不进 Single 的不算。 */
function unityYawDegrees(yaw: unknown): number | null {
    return finiteSingle(yaw) ? yaw + 0 : null;
}

interface ExtractionShapeProblem {
    code:
        | 'extraction_shape'
        | 'extraction_kind'
        | 'extraction_room'
        | 'extraction_area'
        | 'extraction_position'
        | 'extraction_yaw'
        | 'extraction_radius'
        | 'extraction_colors';
    path: string;
    params: Record<string, unknown>;
}

/** 保存与读取时的结构检查：只认当前格式，认不出的字段与取值一律拒绝。 */
export function extractionShapeProblems(value: unknown, roomIds: ReadonlySet<string>): ExtractionShapeProblem[] {
    if (value === null) return [];
    if (!isRecord(value)) return [{code: 'extraction_shape', path: 'extraction', params: {}}];
    if (value.kind === 'elevator') {
        return Object.keys(value)
            .filter(key => key !== 'kind')
            .map(key => ({code: 'extraction_shape' as const, path: 'extraction.' + key, params: {field: key}}));
    }
    if (value.kind !== 'point' && value.kind !== 'room') return [{code: 'extraction_kind', path: 'extraction.kind', params: {value: String(value.kind)}}];
    const problems: ExtractionShapeProblem[] = [];
    const fields = value.kind === 'room' ? ['kind', 'roomId', 'radius', 'colors'] : ['kind', 'roomId', 'areaId', 'position', 'yaw', 'radius', 'colors'];
    for (const key of Object.keys(value)) if (!fields.includes(key)) problems.push({code: 'extraction_shape', path: 'extraction.' + key, params: {field: key}});
    if (typeof value.roomId !== 'string' || !roomIds.has(value.roomId))
        problems.push({code: 'extraction_room', path: 'extraction.roomId', params: {room: String(value.roomId)}});
    if (value.radius !== undefined && !extractionRadiusValid(value.radius)) problems.push({code: 'extraction_radius', path: 'extraction.radius', params: {}});
    if (value.colors !== undefined && !scanColorsValid(value.colors)) problems.push({code: 'extraction_colors', path: 'extraction.colors', params: {}});
    if (value.kind === 'room') return problems;
    if (typeof value.areaId !== 'string' || value.areaId.length === 0 || value.areaId.length > 2048)
        problems.push({code: 'extraction_area', path: 'extraction.areaId', params: {}});
    const position = value.position;
    if (!Array.isArray(position) || position.length !== 3 || !position.every(axis => finiteSingle(axis)))
        problems.push({code: 'extraction_position', path: 'extraction.position', params: {}});
    if (unityYawDegrees(value.yaw) === null) problems.push({code: 'extraction_yaw', path: 'extraction.yaw', params: {}});
    return problems;
}

interface ExtractionPointRow {
    level: string;
    room: RuntimeRoomLocator;
    areaId: string;
    position: [number, number, number];
    yaw_u: number;
    radius?: number;
}
/** 房间自带的原版撤离：只有房间定位符和 `mode`，扫描位置与 Area 用这间房原版出口组件自己的。 */
interface ExtractionRoomRow {
    level: string;
    room: RuntimeRoomLocator;
    mode: 'room';
    radius?: number;
}
type ExtractionPackageRow = ExtractionPointRow | ExtractionRoomRow;
interface ExtractionPackageDocument {
    schemaVersion: string;
    points: ExtractionPackageRow[];
}
interface ExtractionLevel {
    id: string;
    reference: string;
    rooms: ReadonlyMap<string, PlacementRoom>;
    project: Pick<MapProject, 'extraction' | 'rooms' | 'roomLibrary'>;
}

/** 撤离文档：每关至多一行。撤离点行的 `position` 与 `yaw_u` 是房间预制体根的 Unity 局部位姿（与定点放置同一换算），
 *  `areaId` 是锁定房间版本内的稳定 Area 身份；房间自带撤离的行是 `mode: "room"`，不带位置。
 *  `radius` 与同一关撤离扫描覆盖行来自同一个数。格式只增：没有 `mode` 的行就是撤离点。 */
export function extractionDocument(levels: readonly ExtractionLevel[]): ExtractionPackageDocument {
    const points: ExtractionPackageRow[] = [];
    for (const level of levels) {
        const exit = extractionExit(level.project);
        if (!exit) continue;
        const room = level.rooms.get(exit.roomId);
        if (!room) throw Error(t('mapExtraction.roomUnlocatable', {room: exit.roomId, level: level.id}));
        if (exit.kind === 'room') {
            const found = level.project.rooms.find(row => row.id === exit.roomId);
            if (!found || !isExtractionRoom(found)) throw Error(t('mapExtraction.roomNoNativeExit', {room: found?.name ?? exit.roomId}));
            points.push({
                level: level.reference,
                room: deepCopyForgeJson(room.locator),
                mode: 'room',
                ...(exit.radius === undefined ? {} : {radius: exit.radius})
            });
            continue;
        }
        const point = exit;
        const areaId = point.areaId;
        if (typeof areaId !== 'string' || !extractionAreas(level.project, point.roomId).some(area => area.id === areaId))
            throw Error(t('mapExtraction.areaUnlocatable', {room: point.roomId}));
        const yaw = unityYawDegrees(point.yaw);
        if (yaw === null) throw Error(t('mapExtraction.facingInvalid'));
        if (point.position.some(axis => Math.abs(axis) > nativeSingleMax)) throw Error(t('mapProject.extraction_position'));
        points.push({
            level: level.reference,
            room: deepCopyForgeJson(room.locator),
            areaId,
            position: [...point.position],
            yaw_u: yaw,
            ...(point.radius === undefined ? {} : {radius: point.radius})
        });
    }
    return {schemaVersion: formatVersion, points};
}

/** 包里要写的撤离点文件；没有任何撤离点时不写。 */
export function collectExtractionDocuments(levels: readonly ExtractionLevel[]): Record<string, string> {
    const document = extractionDocument(levels);
    return document.points.length ? {[mapExtractionDocumentPath]: jsonFileText(document)} : {};
}
