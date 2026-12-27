import {isBlankRoomResourceKey} from '../room/blank-room-design.ts';
import {roomDoorways, roomExits} from '../room/room-door-match.ts';
import {bulkheadEntranceZoneId} from './map-objective-layers.ts';
import {connectionClearance} from './map-connection-style.ts';
import {roomDropBlockers, roomDropConnections, roomDropText} from './map-room-altitude.ts';
import {plugSeenInOriginal} from '../room/room-seam.ts';
import {roomProfiles} from './map-room-layout.ts';
import type {MapProject, MapRoom, NativeRoomTemplate} from './map-types.ts';
import {roomPrefab} from '../room/room-door-match.ts';
import {isRecord, isFiniteNumber} from '../json.ts';
import {roomConnectionIssues} from './map-room-topology.ts';
import {zoneTitle} from './map-zone-alias.ts';
import {finiteSingle} from './map-room-point.ts';
import {t} from '../../shared/i18n/i18n.ts';

export function mtfoLayoutIssue(project: MapProject, language?: string): {message: string; missingZoneId?: string} | null {
    const incompatible = () => ({message: t('mapExport.mtfoLayout', {name: project.name}, language)});
    if (Object.keys(project.generation ?? {}).length) return incompatible();
    const covered = new Set<string>();
    for (const room of project.rooms) {
        if (!room.sourcePrefab || isBlankRoomResourceKey(room.sourcePrefab)) return incompatible();
        if (room.id === project.entryRoomId) continue;
        if (covered.has(room.zoneId)) return incompatible();
        covered.add(room.zoneId);
    }
    const missing = project.zones.find(zone => !covered.has(zone.id));
    if (!missing) return null;
    return {
        message: t('mapExport.mtfoRoomMissing', {name: project.name, zone: zoneTitle(project, missing.id)}, language),
        missingZoneId: missing.id
    };
}

export interface RoomDoorwayPose {
    position: number[];
    forward: number[];
}
const vector = (value: unknown): value is [number, number, number] => Array.isArray(value) && value.length === 3 && value.every(value => isFiniteNumber(value));

/** 门口直接取目录的预制体根局部位姿，不取显示用的发布坐标，也不推断 m_plugs 顺序。 */
export function roomDoorwayPose(room: MapRoom, id: string, templates: NativeRoomTemplate[]): RoomDoorwayPose | null {
    if (isBlankRoomResourceKey(room.sourcePrefab)) {
        const doors = roomDoorways(room).filter(row => row.id === id);
        return doors.length === 1 ? {position: doors[0]!.position, forward: doors[0]!.outward} : null;
    }
    const template = templates.find(row => roomPrefab(row) === roomPrefab(room));
    if (!template || !roomPrefab(room)) return null;
    const descriptor = isRecord(template) && isRecord(template.descriptor) ? template.descriptor : null;
    const matches = Array.isArray(descriptor?.connectors) ? descriptor.connectors.filter(isRecord).filter(door => door.id === id) : [];
    if (matches.length !== 1) return null;
    const door = matches[0];
    if (
        door.expanderType !== 'plug' ||
        !vector(door.position) ||
        !door.position.every(finiteSingle) ||
        !vector(door.outward) ||
        Math.abs(door.outward.reduce((sum, value) => sum + value * value, 0) - 1) > 0.0001
    )
        return null;
    return {position: [...door.position], forward: [...door.outward]};
}

/** 检查与导出共用的生成前置条件；不修改作者的房间和设置。 */
export function roomGenerationIssues(
    project: MapProject,
    templates: NativeRoomTemplate[],
    language?: string
): {code: string; roomId: string; message: string}[] {
    const issues: {code: string; roomId: string; message: string}[] = [];
    for (const room of project.rooms) {
        if (!project.native?.layouts.some(layout => layout.id === project.zones.find(zone => zone.id === room.zoneId)?.layoutId)) continue;
        if (!finiteSingle(room.tile?.altitude ?? 0))
            issues.push({code: 'room-generation-settings', roomId: room.id, message: t('mapRules.roomGenerationSettings', {room: room.name}, language)});
        const edge = room.connection,
            from = edge && project.rooms.find(row => row.id === edge.fromRoomId);
        if (!edge || !from || from.zoneId !== room.zoneId || from.id === project.entryRoomId) continue;
        if (!roomDoorwayPose(from, edge.fromDoorwayId, templates) || !roomDoorwayPose(room, edge.doorwayId, templates))
            issues.push({code: 'room-generation-doorway', roomId: room.id, message: t('mapRules.roomGenerationDoorway', {room: room.name}, language)});
    }
    for (const row of roomDropConnections(project, roomProfiles(templates)))
        if (row.status === 'unmeasured') issues.push({code: 'room-connection-height', roomId: row.roomId, message: roomDropText(row, language)});
    issues.push(...bulkheadSourceDoorwayIssues(project, templates, language));
    return issues;
}

/** 目标层（次层、附加层）的原生起点在 `Build{Target}From.Zone` 那个区域里找一个空闲的插头门口；
 *  那个区域的房间门口全被占用时，原生 FindStartArea 找不到起点，整层生成失败，游戏无法加载。
 *  被占用 = 房间自己的入边或某个子房间的出边（bulkhead 边本身不算：它正是要用这扇门）。
 *  房间的门口事实未知（没有可识别的模板）时不下结论，由别处的门口校验处理。 */
function bulkheadSourceDoorwayIssues(
    project: MapProject,
    templates: NativeRoomTemplate[],
    language?: string
): {code: string; roomId: string; message: string}[] {
    const issues: {code: string; roomId: string; message: string}[] = [],
        profileOf = roomProfiles(templates),
        needed = new Map<string, (1 | 2)[]>();
    for (const layout of project.native?.layouts ?? []) {
        if (layout.layer === 0 || !project.zones.some(zone => zone.layoutId === layout.id)) continue;
        const target = layout.layer,
            sourceZoneId = bulkheadEntranceZoneId(project, target);
        if (sourceZoneId) needed.set(sourceZoneId, [...(needed.get(sourceZoneId) ?? []), target]);
    }
    for (const [zoneId, targets] of needed) {
        const rooms = project.rooms.filter(room => room.zoneId === zoneId && room.id !== project.entryRoomId);
        if (!rooms.length) continue;
        const used = new Set<string>();
        for (const room of project.rooms) {
            const edge = room.connection;
            if (!edge || edge.kind === 'bulkhead') continue;
            used.add(JSON.stringify([edge.fromRoomId, edge.fromDoorwayId]));
            used.add(JSON.stringify([room.id, edge.doorwayId]));
        }
        const known: {room: MapRoom; doorways: string[]}[] = [];
        let free = 0,
            unknown = false;
        for (const room of rooms) {
            const doors = roomExits(profileOf(room)).doors.map(door => door.id);
            if (!doors.length) {
                unknown = true;
                continue;
            }
            known.push({room, doorways: doors});
            free += doors.filter(id => !used.has(JSON.stringify([room.id, id]))).length;
        }
        if (unknown || free >= targets.length) continue;
        const layers = targets.map(target => t(target === 1 ? 'mapRules.layerSecondary' : 'mapRules.layerThird', {}, language)).join(' / ');
        const detail = known.map(({room, doorways}) => t('mapRules.bulkheadSourceRoom', {room: room.name, doorways: doorways.join(', ')}, language)).join('; ');
        issues.push({
            code: 'room-bulkhead-source-doorway',
            roomId: rooms[0]!.id,
            message: t('mapRules.bulkheadSourceNoDoorway', {layer: layers, room: rooms[0]!.name, rooms: detail}, language)
        });
    }
    return issues;
}

/** Fixed model misalignment is known; player traversal is not. Never turn a nominal prefab rise into a gameplay limit. */
export function roomGenerationWarnings(project: MapProject, templates: NativeRoomTemplate[], language?: string) {
    // The original game checks neither: a part in the connector's slot or a few decimetres of height is a hint to the author, never a refusal.
    const blocked = roomDropBlockers(project, roomProfiles(templates)).map(row => {
        const room = project.rooms.find(item => item.id === row.roomId)!;
        return {
            code: 'room-connection-drop-blocked',
            roomId: row.roomId,
            message: t(
                row.pinned
                    ? row.lower
                        ? 'mapRules.roomConnectionPinnedLowerBlocked'
                        : 'mapRules.roomConnectionPinnedBlocked'
                    : row.lower
                      ? 'mapRules.roomConnectionDropLowerBlocked'
                      : 'mapRules.roomConnectionDropBlocked',
                {room: room.name, drop: Number(row.drop.toFixed(2)), height: Number(row.height.toFixed(1))},
                language
            )
        };
    });
    const profiles = roomProfiles(templates),
        stuck = project.rooms
            .flatMap(room => (room.connection ? connectionClearance(project, room.id, profiles) : []))
            .filter(row => row.stuck.length)
            .map(row => ({
                code: 'room-door-blocked',
                roomId: row.roomId,
                message: t('mapRules.roomDoorBlocked', {room: row.roomName, other: row.other, parts: row.stuck.join('；')}, language)
            }));
    const unseen = project.rooms
        .filter(room => room.connection?.plugPrefab && !plugSeenInOriginal(room.connection.plugPrefab))
        .map(room => ({code: 'room-connection-plug-unseen', roomId: room.id, message: t('mapRules.roomConnectionPlugUnseen', {room: room.name}, language)}));
    return [
        ...roomDropConnections(project, roomProfiles(templates))
            .filter(row => row.status === 'exceeds' || row.status === 'offset')
            .map(row => ({code: 'room-connection-height-offset', roomId: row.roomId, message: roomDropText(row, language)})),
        ...blocked,
        ...stuck,
        ...unseen
    ];
}

/** 导出前的最后一道：房间连接不完整或生成前置条件不满足时，整包不导出。 */
export function assertRoomGenerationReady(projects: readonly MapProject[], templates: NativeRoomTemplate[]): void {
    for (const project of projects) {
        const issues = [...roomConnectionIssues(project, {complete: true}), ...roomGenerationIssues(project, templates)];
        if (issues.length) throw Error(issues.map(issue => issue.message).join('\n'));
    }
}
