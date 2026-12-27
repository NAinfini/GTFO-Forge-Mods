import type {MapFixedItem, MapProject, MapRoom} from './map-types.ts';
import type {MapGenerationIssue} from './map-generation-checks.ts';
import type {RoomLibraryArchive} from '../room/room-library-model.ts';
import type {RoomPlacementCategory} from '../room/room-placement-markers.ts';
import {blankRoomDesignForRoom, blankRoomMarkers} from '../room/blank-room-recipe.ts';
import {RoomMarkerPrototypeError} from '../room/room-marker-prototypes.ts';
import {isBlankRoomResourceKey} from '../room/blank-room-design.ts';
import {blankRoomInstanceDesign} from './map-blank-room-ground.ts';
import {fixedTaskObjective} from './map-fixed-task-objects.ts';
import {isRecord} from '../json.ts';
import {getLanguage, t} from '../../shared/i18n/i18n.ts';
import {bulkheadKeyItemId} from './map-fixed-placement.ts';
import {mapRoomSlots} from './map-room-slots.ts';
import {nativeNumber, nativeObjects} from './map-native-values.ts';
import {zoneNamedTitle} from './map-zone-alias.ts';

type Requirement = {categories: RoomPlacementCategory[]; need: string};
// 区域终端、发电机、休眠舱、发电机组与隔离门控制器由游戏在作者点上直接生成，房间不需要对应摆放位；
// 上行与下载终端、中央发电机组的目标发电机和隔离门钥匙仍从原版生成的物体里取，所以仍要摆放位。
function requirement(project: MapProject, item: MapFixedItem): Requirement | undefined {
    switch (item.kind) {
        case 'download-terminal':
        case 'uplink-terminal':
            return {categories: ['terminal'], need: 'terminal'};
        case 'generator':
            return isRecord(item.role) && item.role.scope === 'objective' && fixedTaskObjective(project, item.role)?.fields.Type === 9
                ? {categories: ['generator-cluster'], need: 'generatorCluster'}
                : undefined;
        case 'item':
            if (item.itemId === bulkheadKeyItemId) return {categories: ['container', 'container-secure', 'container-cluster'], need: 'container'};
    }
    return undefined;
}

/** Fixed task points that depend on room producers cannot supply objects an entirely custom zone never generated.
 * The locked room definition is authoritative; `build` is its read-only materialized projection when no archive is supplied. */
export function mapRoomMarkerIssues(
    project: MapProject,
    archive: RoomLibraryArchive | undefined = project.roomLibrary,
    language = getLanguage()
): MapGenerationIssue[] {
    const result: MapGenerationIssue[] = [];
    const designs = new Map(project.rooms.map(room => [room.id, archive ? blankRoomDesignForRoom(room, archive) : blankRoomInstanceDesign(room)]));
    // Every placement point of a built room is staged in game, used or not: one no vanilla room can supply refuses the level.
    for (const [index, room] of project.rooms.entries()) {
        const design = designs.get(room.id);
        if (!design?.markers?.length) continue;
        try {
            blankRoomMarkers(design, room.name);
        } catch (error) {
            if (!(error instanceof RoomMarkerPrototypeError)) throw error;
            result.push({
                code: error.code,
                roomId: room.id,
                zoneId: room.zoneId,
                connectionId: null,
                path: `rooms[${index}]`,
                message: t(
                    'roomEditorPage.markerPrototypeMissing',
                    {room: room.name, label: t('roomEditorPage.markerLabel.' + error.category, {}, language)},
                    language
                )
            });
        }
    }
    const zones = new Map<string, MapRoom[]>();
    for (const room of project.rooms) {
        const peers = zones.get(room.zoneId) ?? [];
        peers.push(room);
        zones.set(room.zoneId, peers);
    }
    const need = (needed: string) => t('mapNativeChecks.markerNeed.' + needed, {}, language);
    for (const [zoneId, rooms] of zones) {
        // 同一份摆放位事实（mapRoomSlots：自建房的摆放位，原版房间自带的摆放位）；有房间还读不到时不下结论。
        const slots = rooms.map(room => mapRoomSlots(project, room, archive) ?? (isBlankRoomResourceKey(room.sourcePrefab) ? [] : null));
        if (slots.some(row => row === null)) continue;
        const available = new Set(slots.flatMap(row => row!.map(slot => slot.category)));
        // 地图里摆了发电机组的区：游戏在摆的位置上直接生成它，等于这个区有了机组摆放位。
        if (rooms.some(room => room.fixedItems?.some(item => item.kind === 'generator-cluster'))) available.add('generator-cluster');
        // 引擎把区里的终端与发电机组请求落到带该功能摆放位的区域，一个都没有就生成失败（ZonePlacementReport）；
        // 每条终端摆放都有作者点时，终端全在作者点上直接生成，不需要摆放位。
        const fields = project.zones.find(zone => zone.id === zoneId)?.nativeFields ?? {};
        const terminalRows = nativeObjects(fields.TerminalPlacements),
            authoredTerminals = new Set(
                rooms.flatMap(room => (room.fixedItems ?? []).flatMap(item => (item.kind === 'terminal' && isRecord(item.role) ? [item.role.placementId] : [])))
            );
        const zoneNeeds = [
            ...(!fields.ForbidTerminalsInZone &&
            terminalRows.length &&
            !terminalRows.every(row => typeof row.authorId === 'string' && authoredTerminals.has(row.authorId))
                ? [{category: 'terminal', need: 'terminal'} as const]
                : []),
            ...((nativeNumber(fields.GeneratorClustersInZone) ?? 0) > 0 ? [{category: 'generator-cluster', need: 'generatorCluster'} as const] : [])
        ];
        for (const {category, need: needed} of zoneNeeds)
            if (!available.has(category))
                result.push({
                    code: 'room-placement-marker-missing',
                    roomId: null,
                    zoneId,
                    connectionId: null,
                    path: `zones.${zoneId}.${category}`,
                    message: t('mapNativeChecks.zoneMarkerMissing', {zone: zoneNamedTitle(project, zoneId), needed: need(needed)}, language)
                });
        for (const room of rooms)
            for (const [index, item] of (room.fixedItems ?? []).entries()) {
                const needed = requirement(project, item);
                if (!needed || needed.categories.some(category => available.has(category))) continue;
                result.push({
                    code: 'room-placement-marker-missing',
                    roomId: room.id,
                    zoneId,
                    connectionId: null,
                    path: `rooms[${project.rooms.indexOf(room)}].fixedItems[${index}]`,
                    message: t('mapNativeChecks.markerMissing', {room: room.name, needed: need(needed.need)}, language)
                });
            }
    }
    return result;
}
