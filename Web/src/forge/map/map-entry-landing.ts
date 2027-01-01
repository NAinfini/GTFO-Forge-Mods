/** 降落位置（合同 §4.5 M13）：玩家开局坐电梯降落时，队伍离座站在哪个房间的哪个位姿。
 *  - 没设（`entryLanding` 缺省）：沿用进入房间原生的降落位置，行为与不设时完全一样；
 *  - 设了：某个房间里的一个三维点（游戏坐标）加一个朝向（绕 +Y 的 Unity 度数），可悬空也可在井内，不要求地面，
 *    不吸附、不投影、不改点。身份缺失或有歧义时模组明确拒绝，不替作者选别的位置。
 *
 *  房间可以是关卡主维度里的任意一间：模组按点上的房间定位符解析房间（`EntryLandingApplier` 经 `RoomResolver.TryPlace`），
 *  不要求它是进入房间。进入房间仍然是原版生成要的电梯井那一间。点上带着房间 id；房间删掉了或不在主维度，
 *  检查直接报错，而不是悄悄搬过去。
 *
 *  每位玩家还可以有自己的落点：主维度房间里的落点（`dimensionLandings`，与维度落点同一份数据和界面，`slot` 就是
 *  原版玩家序号 `PlayerSlotIndex`）。各端在本机玩家离座时把他放到自己的点上，机器人由房主放；没设点的玩家照队伍
 *  降落位置（再没有就原位）。 */
import {formatVersion} from '../forge-version.ts';
import {mapPluginFolder} from './map-plugin-folder.ts';
import {finiteSingle} from './map-room-point.ts';
import type {RuntimeRoomLocator} from './map-balance-report.ts';
import type {PlacementRoom} from './map-room-locators.ts';
import type {MapProject, NativeRoomTemplate} from './map-types.ts';
import {dimensionLandingRows, landingDimensionId, landingFloor, mainLandingDimension} from './map-dimension-landings.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {isRecord, deepCopyForgeJson} from '../json.ts';

export interface MapEntryLanding {
    /** 降落所在的房间（主维度里任意一间）；position 是游戏坐标（房间预制体根的 Unity 局部，米）。 */
    roomId: string;
    position: [number, number, number];
    /** 绕 +Y 的 Unity 度数。 */
    yaw: number;
}

/** 降落位置在 3D 和选中里的编号：每关至多一个，所以是固定的。 */
export const entryLandingId = 'entry-landing';

const mapEntryLandingDocumentFile = 'entry-landing.forge';
export const mapEntryLandingDocumentPath = mapPluginFolder + '/forge/' + mapEntryLandingDocumentFile;

export function entryLandingPoint(project: Pick<MapProject, 'entryLanding'>): MapEntryLanding | null {
    return project.entryLanding ?? null;
}

/** 开局降落方式，三选一，由存着的数据决定（没有另存的开关）：
 *  - `elevator`：两种都没设，电梯按原生降落位置放人；
 *  - `team`：`entryLanding` 有值，全队落在这一个位置；
 *  - `players`：主维度房间里有玩家落点，每位设了点的玩家站在自己的点上，没设点的玩家落在电梯原生降落位置。
 *  后两种互斥：写入任一种都会清掉另一种，读到两种同时存在的旧作品时由 `normalizeStartLanding` 处理。 */
export type StartLandingMode = 'elevator' | 'team' | 'players';
export const playerLandingRows = (project: MapProject) => dimensionLandingRows(project, mainLandingDimension);
export function startLandingMode(project: MapProject): StartLandingMode {
    return project.entryLanding ? 'team' : playerLandingRows(project).length ? 'players' : 'elevator';
}
export function clearPlayerLandings(project: Pick<MapProject, 'rooms'>): void {
    for (const room of project.rooms)
        if (room.dimensionLandings?.length && landingDimensionId(project as MapProject, room.id) === mainLandingDimension) delete room.dimensionLandings;
}

/** 把降落位置放到一个房间的这个点。房间缺省时沿用现在的降落房间，再缺省是进入房间；都没有时什么也不做并返回 false。
 *  选了整队降落位置就没有玩家各自的落点：这里一并清掉。 */
export function setEntryLanding(
    project: Pick<MapProject, 'entryRoomId' | 'entryLanding' | 'rooms' | 'zones' | 'native'>,
    position: readonly number[],
    yaw: number,
    roomId?: string
): boolean {
    const room = roomId ?? project.entryLanding?.roomId ?? project.entryRoomId;
    if (room === null) return false;
    clearPlayerLandings(project);
    project.entryLanding = {roomId: room, position: [position[0] ?? 0, position[1] ?? 0, position[2] ?? 0], yaw};
    return true;
}

/** 两种落点同时存在：保存与导出按错误拒绝，不替作者二选一。 */
export const startLandingConflict = (project: MapProject): boolean => !!project.entryLanding && playerLandingRows(project).length > 0;

/** 已取消的试玩版设置：读到旧作品里的 `trial` 字段就丢掉，记一次日志；作品只读这一次，之后保存下来的就没有它。 */
function dropRetiredTrial<T extends MapProject>(project: T, label: string): T {
    if (!('trial' in project)) return project;
    const {trial, ...rest} = project as T & {trial?: unknown};
    console.warn(`Trial start: "${label}" carried a retired trial-version setting; dropped it (${JSON.stringify(trial)}).`);
    return rest as T;
}
/** 读到两种落点同时存在的旧作品：保留玩家各自的落点，丢掉整队降落位置（每位玩家自己的点是作者逐个放过的，整队位置只是没设点者的后备）。
 *  丢掉的位置记一次日志，`label` 是作品名，作品只读这一次，之后保存下来的就是单一选择。 */
export function normalizeStartLanding<T extends MapProject>(project: T, label = ''): T {
    project = dropRetiredTrial(project, label);
    if (!project.entryLanding || !Array.isArray(project.rooms) || !playerLandingRows(project).length) return project;
    const {entryLanding, ...rest} = project;
    console.warn(
        `Start landing: "${label}" had both a team landing position and per-player landing points; kept the per-player points and dropped the team position ` +
            `(room ${entryLanding.roomId}, position ${entryLanding.position.join(', ')}, yaw ${entryLanding.yaw}).`
    );
    return rest as T;
}
/** 能当降落房间的区域：在主维度里（开局全队在主维度；别的维度要靠维度跃迁才进得去）。区域找不到时不能。 */
export function landingZoneAllowed(project: Pick<MapProject, 'native' | 'zones'>, zoneId: string): boolean {
    const zone = project.zones.find(row => row.id === zoneId);
    if (!zone) return false;
    return !project.native?.layouts.find(row => row.id === zone.layoutId)?.dimensionId;
}
export function clearEntryLanding(project: Pick<MapProject, 'entryLanding'>): void {
    delete project.entryLanding;
}

interface EntryLandingShapeProblem {
    code: 'entry_landing_shape' | 'entry_landing_room' | 'entry_landing_position' | 'entry_landing_yaw';
    path: string;
    params: Record<string, unknown>;
}

/** 存着的 yaw 就是包里的 Unity 度数；不是有限的单精度数时返回 `null`。 */
function unityYawDegrees(yaw: unknown): number | null {
    return finiteSingle(yaw) ? yaw + 0 : null;
}

/** 保存与读取时的结构检查：只认当前格式，认不出的字段与取值一律拒绝。降落点的房间必须还在这一关里。 */
export function entryLandingShapeProblems(value: unknown, roomIds: ReadonlySet<string>): EntryLandingShapeProblem[] {
    if (value === undefined) return [];
    if (!isRecord(value)) return [{code: 'entry_landing_shape', path: 'entryLanding', params: {}}];
    const problems: EntryLandingShapeProblem[] = [];
    for (const key of Object.keys(value))
        if (!['roomId', 'position', 'yaw'].includes(key)) problems.push({code: 'entry_landing_shape', path: 'entryLanding.' + key, params: {field: key}});
    if (typeof value.roomId !== 'string' || !roomIds.has(value.roomId))
        problems.push({code: 'entry_landing_room', path: 'entryLanding.roomId', params: {room: String(value.roomId)}});
    const position = value.position;
    if (!Array.isArray(position) || position.length !== 3 || !position.every(axis => finiteSingle(axis)))
        problems.push({code: 'entry_landing_position', path: 'entryLanding.position', params: {}});
    if (unityYawDegrees(value.yaw) === null) problems.push({code: 'entry_landing_yaw', path: 'entryLanding.yaw', params: {}});
    return problems;
}

interface EntryLandingPackageRow {
    level: string;
    room: RuntimeRoomLocator;
    p_u: [number, number, number];
    yaw_u: number;
    /** 有 `slot` 的行是这位玩家（0–3）自己的落点，没有的是队伍降落位置。 */
    slot?: number;
}
interface EntryLandingPackageDocument {
    schemaVersion: string;
    landings: EntryLandingPackageRow[];
}
interface EntryLandingLevel {
    id: string;
    reference: string;
    rooms: ReadonlyMap<string, PlacementRoom>;
    project: Pick<MapProject, 'entryRoomId' | 'entryLanding' | 'rooms'>;
}

function packageRow(level: EntryLandingLevel, roomId: string, position: [number, number, number], yaw: number): EntryLandingPackageRow {
    const room = level.rooms.get(roomId);
    if (!room) throw Error(t('mapExtraction.landingRoomUnlocatable', {level: level.id}));
    const yawU = unityYawDegrees(yaw);
    if (yawU === null) throw Error(t('mapProject.entry_landing_yaw'));
    const [x, y, z] = position;
    if (![x, y, z].every(finiteSingle)) throw Error(t('mapProject.entry_landing_position'));
    return {level: level.reference, room: deepCopyForgeJson(room.locator), p_u: [x, y, z], yaw_u: yawU};
}

/** 降落位置文档：每关至多一行队伍降落位置，加上主维度房间里每位玩家自己的落点（维度落点同一份数据，
 *  `dimensionLandings`），每位玩家至多一行。`p_u` 是房间预制体根的 Unity 局部坐标，`yaw_u` 是同一帧里的度数
 *  （工程里存的就是这两个数）。都没设的关不写行。房间定位不到（身份缺失）或玩家落点不在能落脚的地方（`landingFloor`，
 *  与问题面板同一个判定）时在这里停下，不写半份文档。 */
export function entryLandingDocument(levels: readonly EntryLandingLevel[], templates: readonly NativeRoomTemplate[]): EntryLandingPackageDocument {
    const landings: EntryLandingPackageRow[] = [];
    for (const level of levels) {
        const landing = level.project.entryLanding;
        if (landing) landings.push(packageRow(level, landing.roomId, landing.position, landing.yaw));
        const players: EntryLandingPackageRow[] = [];
        for (const room of level.project.rooms)
            for (const point of room.dimensionLandings ?? []) {
                if (level.rooms.get(room.id)?.locator.dimension !== 0) continue;
                const floor = landingFloor(room, point.position, templates);
                if (floor && !floor.valid)
                    throw Error(
                        t('mapProject.' + (floor.site ? 'dimension_landing_site' : 'dimension_landing_floor'), {
                            landing: point.name ?? String(point.slot + 1),
                            room: room.name || room.id
                        })
                    );
                if (players.some(row => row.slot === point.slot)) throw Error(t('mapProject.dimension_landing_slot_taken', {player: point.slot + 1}));
                players.push({...packageRow(level, room.id, point.position, point.yaw), slot: point.slot});
            }
        landings.push(...players.sort((left, right) => left.slot! - right.slot!));
    }
    return {schemaVersion: formatVersion, landings};
}

/** 包里要写的降落位置文件；没有任何降落位置时不写。 */
export function collectEntryLandingDocuments(levels: readonly EntryLandingLevel[], templates: readonly NativeRoomTemplate[]): Record<string, string> {
    const document = entryLandingDocument(levels, templates);
    return document.landings.length ? {[mapEntryLandingDocumentPath]: JSON.stringify(document, null, 2) + '\n'} : {};
}
