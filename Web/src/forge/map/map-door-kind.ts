import {t} from '../../shared/i18n/i18n.ts';
/** 门型决定区域（合同 §4.2.1）：一条已经接好的房间连接换门型时，区域跟着门走，不问作者。
 *
 *  无门、普通门两边是同一个区域；安全门、Apex 门是区域的边界。所以普通门 / 无门换成边界门，就从这间房起
 *  （连同同一区域里从它长出去的房间）切出一个新的子区域；边界门换回普通门 / 无门，就把门后的区域并回门前的
 *  区域，入口门和只属于这扇门的东西一起撤掉。两种边界门互换、两种普通门互换只改门型。
 *  改动先落在副本上，连接与网格校验没有新问题才写回，失败时传入的工程不变。 */
import type {MapProject, MapRoom, MapRoomConnection, MapZone, NativeBlock} from './map-types.ts';
import type {WeakLockType} from './map-door-build.ts';
import type {RoomDoorProfile} from '../room/room-door-match.ts';
import {connectionWithKind, layoutIssues} from './map-room-layout.ts';
import {roomConnectionIssues, zoneEntryRoom} from './map-room-topology.ts';
import {createChildZone, introducedIssues, rebindZoneIds} from './map-placement.ts';
import {syncFixedDoorKeyZones} from './map-fixed-placement.ts';
import {ownedByDoorPower, removeFixedItems} from './map-fixed-ownership.ts';
import {removeWithMountedHosts} from './map-mounts.ts';
import {levelObjectFor} from './map-level-objects.ts';
import {removeNativeDoorKey} from './map-door-rules.ts';
import {nativeSupplyFields} from './map-native-supplies.ts';
import {doorTriggers} from './map-native-audio.ts';
import {doorEventTypes} from './map-references.ts';
import {nativeNumber, nativeObjects} from './map-native-values.ts';
import {applyTerminalTransfer, planTerminalTransfer} from './map-terminal-transfer.ts';
import {isRecord, jsonEqual, deepCopyForgeJson} from '../json.ts';
import type {NativeGameData} from './map-native-types.ts';
import {blockContent, newZoneFields, seedNewZone} from './map-zone-defaults.ts';

/** 作者能在一条已接好的连接上换的门型；隔离门建的是另一个目标层，不在这里换。 */
export const changeableDoorKinds = ['none', 'weak', 'security', 'apex'] as const;
export type ChangeableDoorKind = (typeof changeableDoorKinds)[number];
const zoneBoundaryKind = (kind: MapRoomConnection['kind']): boolean => kind === 'security' || kind === 'apex';

interface DoorKindChange {
    /** 切出来的新区域、并进去的区域，或者只换门型时房间所在的区域。 */
    zoneId: string;
    outcome: 'split' | 'merged' | 'kind';
    /** 合并时撤掉的入口门和只属于它的东西，界面照实列给作者。 */
    removed: {door: string | null; mounts: number; keys: number; events: number};
    /** 合并时两边都写了、值不同的区域设置：留父区域的值，这里是没并进去的门后区域的值，界面照实列给作者。 */
    kept: KeptZoneSetting[];
}
/** 一项没并进去的区域设置：`field` 是区域原生字段名，或 `light` / `globalLight` / `doorBuild.weakLock`。 */
export interface KeptZoneSetting {
    field: string;
    dropped: unknown;
}

/** 换门型。`doorName` 是切出新区域时入口门的名字。 */
export function setConnectionKind(
    project: MapProject,
    roomId: string,
    kind: ChangeableDoorKind,
    profileOf: (room: MapRoom) => RoomDoorProfile,
    {doorName = 'Door', defaults}: {doorName?: string; defaults?: NativeGameData} = {}
): DoorKindChange {
    if (!changeableDoorKinds.includes(kind)) throw Error(t('authoringMessages.mapDoorKind.invalid_door_type_dfe7e5'));
    const candidate = deepCopyForgeJson(project),
        room = candidate.rooms.find(row => row.id === roomId),
        edge = room?.connection;
    if (!room || !edge) throw Error(t('authoringMessages.mapDoorKind.this_room_has_no_incoming_ba70b3'));
    if (edge.kind === 'bulkhead') throw Error(t('authoringMessages.mapDoorKind.a_bulkhead_door_cannot_change_a0a66c'));
    const change: DoorKindChange = {zoneId: room.zoneId, outcome: 'kind', removed: {door: null, mounts: 0, keys: 0, events: 0}, kept: []};
    if (edge.kind === kind) return change;
    if (zoneBoundaryKind(kind) && !zoneBoundaryKind(edge.kind)) {
        change.zoneId = splitZone(candidate, room, kind, doorName, defaults).id;
        change.outcome = 'split';
    } else if (!zoneBoundaryKind(kind) && zoneBoundaryKind(edge.kind)) {
        const merged = mergeZone(candidate, room, defaults);
        change.zoneId = merged.zoneId;
        change.removed = merged.removed;
        change.kept = merged.kept;
        change.outcome = 'merged';
    } else if (zoneBoundaryKind(kind)) candidate.zones.find(zone => zone.id === room.zoneId)!.nativeFields.SecurityGateToEnter = kind === 'apex' ? 1 : 0;
    const connection = connectionWithKind(candidate, room, kind, profileOf);
    if (!connection) throw Error(t('authoringMessages.mapDoorKind.this_doorway_has_no_fitting_e6bfc0'));
    room.connection = connection;
    const problem =
        introducedIssues(roomConnectionIssues(project), roomConnectionIssues(candidate)) ??
        introducedIssues(layoutIssues(project, profileOf), layoutIssues(candidate, profileOf));
    if (problem) throw Error(t('authoringMessages.mapDoorKind.changing_the_door_would_break_0835fd') + problem);
    Object.assign(project, candidate);
    return change;
}

/** 从 `room` 起切出新子区域：这间房和同一区域里从它长出去的房间都进新区域，房间次序不变；入口房间接在
 *  这些房间上的子区域改挂到新区域下。补给策略、灯光与小门的锁照原区域，敌人配额、随机终端与区域事件留在原区域。
 *  已定点的终端及其定义随实际宿主房间迁移，身份和命令不变。 */
function splitZone(project: MapProject, room: MapRoom, kind: ChangeableDoorKind, doorName: string, defaults?: NativeGameData): MapZone {
    const source = project.zones.find(zone => zone.id === room.zoneId)!;
    // 同区域里连接只从更早的房间长出来（connection-order），所以按数组顺序一趟就能收全后代。
    const moved = new Set([room.id]);
    for (const row of project.rooms) if (row.zoneId === source.id && row.connection && moved.has(row.connection.fromRoomId)) moved.add(row.id);
    const children = project.zones.filter(zone => zone.parentZoneId === source.id && moved.has(zoneEntryRoom(project, zone.id)?.connection?.fromRoomId ?? ''));
    const {zone} = createChildZone(project, source.id, {doorName});
    zone.nativeFields = {SecurityGateToEnter: kind === 'apex' ? 1 : 0};
    for (const key of nativeSupplyFields) if (source.nativeFields[key] !== undefined) zone.nativeFields[key] = deepCopyForgeJson(source.nativeFields[key]);
    if (source.light !== undefined) zone.light = deepCopyForgeJson(source.light);
    // 区域里小门的锁跟着房间走；入口门的安装设置属于新门自己，不继承。
    if (source.doorBuild?.weakLock !== undefined) zone.doorBuild = {weakLock: source.doorBuild.weakLock};
    for (const row of project.rooms) if (moved.has(row.id)) row.zoneId = zone.id;
    const terminalIds = new Set<string>();
    for (const row of project.rooms)
        if (moved.has(row.id))
            for (const item of row.fixedItems ?? []) if (item.kind === 'terminal' && item.role.zoneId === source.id) terminalIds.add(item.role.placementId);
    if (terminalIds.size) {
        // Terminal ordinals and owning zones are views of their stable placement identities.
        applyTerminalTransfer(project, planTerminalTransfer(project, source.id, zone.id, terminalIds));
        zone.nativeFields.ForbidTerminalsInZone = false;
    }
    for (const child of children) child.parentZoneId = zone.id;
    for (const door of project.doors) syncFixedDoorKeyZones(project, door.id);
    // 切出来的是一个新区域：编辑器传入游戏数据时补上它还没有的终端与补给。
    if (defaults) seedNewZone(project, zone.id, defaults);
    return zone;
}

/** 把 `room` 所在的区域并回它的父区域：房间接到父区域房间的后面，子区域、敌人配额、终端、场景扫描和区域
 *  事件都归父区域，指向它的引用改指父区域；入口门连同只属于它的钥匙、行为挂载和开这扇门的事件撤掉。 */
function mergeZone(project: MapProject, room: MapRoom, defaults?: NativeGameData): Pick<DoorKindChange, 'zoneId' | 'removed' | 'kept'> {
    const zone = project.zones.find(row => row.id === room.zoneId)!,
        parent = project.zones.find(row => row.id === zone.parentZoneId);
    if (!parent) throw Error(t('authoringMessages.mapDoorKind.the_zone_has_no_parent_69beb1'));
    const removed: DoorKindChange['removed'] = {door: null, mounts: 0, keys: 0, events: 0};
    if (zone.entryDoorId) Object.assign(removed, removeDoor(project, zone.entryDoorId));
    removed.events += dropDoorEvents(project, zone);
    const kept = moveZoneContent(project, zone, parent, defaults ? newZoneFields(defaults) : {});
    const rooms = new Set(project.rooms.filter(row => row.zoneId === zone.id).map(row => row.id));
    project.zones = project.zones.filter(row => row !== zone);
    rebindZoneIds(project, new Map([[zone.id, parent.id]]));
    project.rooms = [...project.rooms.filter(row => !rooms.has(row.id)), ...project.rooms.filter(row => rooms.has(row.id))];
    for (const pickup of project.pickups) pickup.candidateZoneIds = [...new Set(pickup.candidateZoneIds)];
    for (const door of project.doors) if (door.power) door.power.candidateZoneIds = [...new Set(door.power.candidateZoneIds)];
    return {zoneId: parent.id, removed, kept};
}

/** 撤掉一扇门和只属于它的东西：挂在门上的行为挂载、它的钥匙（别的门还用着的留下）、定点钥匙卡。做过内容的行为留在行为库里，空行为一并去掉。
 *  机关持有的挂载和它的宿主留着：格子标红，重选即修复。 */
export function removeDoor(project: MapProject, doorId: string): DoorKindChange['removed'] {
    const door = project.doors.find(row => row.id === doorId);
    let keys = 0;
    if (door) {
        const keyId = door.keyId;
        keys = project.rooms.reduce((sum, row) => sum + (row.fixedItems ?? []).filter(item => item.kind === 'door-key' && item.doorId === doorId).length, 0);
        // A key another door still uses stays; only a key removed with this door counts.
        const {shared} = removeNativeDoorKey(project, doorId);
        if (keyId && !shared) keys++;
    }
    const mounts = removeWithMountedHosts(project, () => {
        removeFixedItems(project, ownedByDoorPower(doorId));
        project.doors = project.doors.filter(row => row.id !== doorId);
    }).length;
    return {door: door?.name ?? null, mounts, keys, events: 0};
}

const doorEventFields = new Set<string>(doorTriggers.map(([field]) => field));
/** 开、解锁、锁这个区域入口门的原生事件：门没了，它们不改指到别的门上，直接撤掉。区域自己的门触发事件也一并数上。 */
export function dropDoorEvents(project: MapProject, zone: MapZone): number {
    let count = 0;
    for (const key of doorEventFields) count += nativeObjects(zone.nativeFields[key]).length;
    const doorEvent = (value: unknown): boolean =>
        isRecord(value) &&
        doorEventTypes.has(Number(value.Type)) &&
        isRecord(value.LocalIndex) &&
        value.LocalIndex.$ref === 'zone' &&
        value.LocalIndex.id === zone.id;
    const visit = (value: unknown): void => {
        if (Array.isArray(value)) {
            for (let index = value.length - 1; index >= 0; index--) {
                if (doorEvent(value[index])) {
                    value.splice(index, 1);
                    count++;
                } else visit(value[index]);
            }
            return;
        }
        if (isRecord(value)) for (const child of Object.values(value)) visit(child);
    };
    visit(project.native);
    for (const row of project.zones) visit(row.nativeFields);
    return count;
}

/** 入口门自己的字段（门型、进入谜题、检查点门、门前敌人、门事件）：门撤掉，它们跟着撤，不并给父区域——父区域有自己的入口门。 */
const entryDoorFields = new Set<string>([
    'SecurityGateToEnter',
    'ChainedPuzzleToEnter',
    'ProgressionPuzzleToEnter',
    'IsCheckpointDoor',
    'ActiveEnemyWave',
    ...doorEventFields
]);
/** 导出按房间重算的布局字段（区号、首间房的模板与子综合体）：并区后由父区域的房间重新算出，不是作者设置。 */
const layoutFields = new Set(['LocalIndex', 'BuildFromLocalIndex', 'CustomGeomorph', 'SubComplex']);
/** 按个数落点的整数字段（发电机组、HSU 簇、尸体簇、资源箱簇）：门后区域的设备跟着房间进父区域，两边个数相加。 */
const zoneClusterCounts = new Set(['GeneratorClustersInZone', 'HSUClustersInZone', 'CorpseClustersInZone', 'ResourceContainerClustersInZone']);
const absent = (value: unknown): boolean => value === undefined || value === null;

/** 区域里的东西归父区域：列表（终端、场景扫描、区域事件、各类放置）接在父区域的后面（终端的具名对象跟着改序号），
 *  按个数落点的簇数相加，敌人配额与标签合并，挂在区域上的行为改挂父区域。入口门的字段随门撤掉。
 *  其余区域设置（补给倍率、灯光、刷怪规则等）父区域没设就取门后区域的；两边都设了且不同，留父区域的，
 *  门后区域的值返回给界面列给作者，不悄悄丢。「没设」是没写，或等于新区域的默认值（`newZoneFields`，编辑器给了游戏数据时）；
 *  作者写的 0 和 false 是真实设置。 */
function moveZoneContent(project: MapProject, zone: MapZone, parent: MapZone, fresh: NativeBlock): KeptZoneSetting[] {
    const kept: KeptZoneSetting[] = [];
    // 区域自己的数据块（补给分布）各有各的 id：按块里的内容比。
    const content = (value: unknown) => blockContent(project, value as NativeBlock[string]);
    const merge = (field: string, own: unknown, theirs: unknown, take: (value: unknown) => void) => {
        const unset = (value: unknown) => absent(value) || (field in fresh && jsonEqual(content(value), fresh[field]));
        if (absent(theirs) || jsonEqual(content(own), content(theirs))) return;
        if (unset(own)) take(deepCopyForgeJson(theirs));
        else if (!unset(theirs)) kept.push({field, dropped: deepCopyForgeJson(theirs)});
    };
    for (const [key, value] of Object.entries(zone.nativeFields)) {
        if (entryDoorFields.has(key) || layoutFields.has(key)) continue;
        const own = parent.nativeFields[key];
        if (Array.isArray(value)) {
            if (value.length) parent.nativeFields[key] = [...(Array.isArray(own) ? own : []), ...deepCopyForgeJson(value)];
        } else if (zoneClusterCounts.has(key) && (typeof value === 'number' || typeof own === 'number'))
            parent.nativeFields[key] = (nativeNumber(own) ?? 0) + (nativeNumber(value) ?? 0);
        else merge(key, own, value, next => (parent.nativeFields[key] = next as NativeBlock[string]));
    }
    merge('light', parent.light, zone.light, next => (parent.light = next as MapZone['light']));
    merge('globalLight', parent.globalLight, zone.globalLight, next => (parent.globalLight = next as MapZone['globalLight']));
    // 小门的锁跟着房间走；开局强开与安全门翻面属于撤掉的入口门。
    merge(
        'doorBuild.weakLock',
        parent.doorBuild?.weakLock,
        zone.doorBuild?.weakLock,
        next => (parent.doorBuild = {...parent.doorBuild, weakLock: next as WeakLockType})
    );
    parent.enemies.push(...zone.enemies);
    parent.tags = [...new Set([...parent.tags, ...zone.tags])];
    const own = levelObjectFor(project, 'zone', zone.id);
    if (!own) return kept;
    const existing = levelObjectFor(project, 'zone', parent.id);
    if (!existing) {
        own.target = parent.id;
        return kept;
    }
    for (const mount of project.mounts ?? []) if (mount.host === own.id) mount.host = existing.id;
    project.levelObjects = (project.levelObjects ?? []).filter(row => row !== own);
    return kept;
}
