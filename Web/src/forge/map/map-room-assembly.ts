import {deepCopyForgeJson} from '../json.ts';
import {t} from '../../shared/i18n/i18n.ts';
import type {MapProject, MapRoom, MapRoomConnection} from './map-types.ts';
import type {RoomDoorProfile} from '../room/room-door-match.ts';
import {addTemplateToZone} from './map-placement.ts';
import {fitAtExit, placedExits, settleRooms, type RoomTurn} from './map-room-layout.ts';
import {roomConnectionIssues} from './map-room-topology.ts';
import {mergeRoomArchives} from '../room/room-library-sources.ts';
import type {NativeGameData} from './map-native-types.ts';
import {seedNewZone} from './map-zone-defaults.ts';
import {attachBulkheadLayer, buildFromKey, bulkheadSourceAllowed, freeBulkheadLayer} from './map-objective-layers.ts';

interface RoomAttachment {
    from: {roomId: string; doorwayId: string};
    kind: MapRoomConnection['kind'];
    rotation?: RoomTurn;
    /** 房间贴上去时就站在这个高度（米，相对当前维度基准）：门洞同高就是平接，不经过落差连接件。 */
    altitude?: number;
    doorName?: string;
    /** 编辑器传入游戏数据时，这次新建的区域（安全门 / Apex 门的新区，隔离门的新目标层根区）带上原版中位值的终端与补给。 */
    defaults?: NativeGameData;
}
/** One backend transaction for room attachment. Boundary type determines Zone
 * ownership, never the size of the prefab or an unrelated target-Zone selector. */
export function attachRoomTemplate(project: MapProject, source: MapProject, profileOf: (room: MapRoom) => RoomDoorProfile, attachment: RoomAttachment) {
    if (source.rooms.some(room => room.sourceArea)) throw Error(t('authoringMessages.mapRoomAssembly.an_area_is_not_a_501780'));
    const next = deepCopyForgeJson(project),
        from = next.rooms.find(room => room.id === attachment.from.roomId);
    if (!from) throw Error(t('authoringMessages.mapRoomAssembly.attachment_source_room_is_missing_13b4d5'));
    const parent = next.zones.find(zone => zone.id === from.zoneId);
    if (!parent) throw Error(t('authoringMessages.mapRoomAssembly.attachment_source_zone_is_missing_352498'));
    if (!['none', 'weak', 'security', 'apex', 'bulkhead'].includes(attachment.kind))
        throw Error(t('authoringMessages.mapRoomAssembly.invalid_attachment_kind_c90439'));
    const boundary = attachment.kind === 'security' || attachment.kind === 'apex';
    if (source.roomLibrary)
        next.roomLibrary = next.roomLibrary ? mergeRoomArchives(next.roomLibrary, source.roomLibrary) : deepCopyForgeJson(source.roomLibrary);
    if (attachment.kind === 'bulkhead') {
        if (!next.native) throw Error(t('authoringMessages.mapRoomAssembly.a_target_layer_needs_native_d069dc'));
        const sourceLayout = next.native.layouts.find(layout => layout.id === parent.layoutId);
        if (!sourceLayout || sourceLayout.dimensionId) throw Error(t('authoringMessages.mapRoomAssembly.a_bulkhead_layer_can_only_0b8d19'));
        const targetLayer = freeBulkheadLayer(next);
        if (targetLayer === null) throw Error(t('authoringMessages.mapRoomAssembly.secondary_and_third_layers_already_fc7fb3'));
        const sourceLayerName = buildFromKey(targetLayer);
        // 原版次层只从主层建（43/43 关）；三层从主层（16 关）或次层（4 关）建，从不从三层自己建。
        if (!bulkheadSourceAllowed(targetLayer, sourceLayout.layer))
            throw Error(
                t('authoringMessages.mapRoomAssembly.vanilla_builds_this_target_layer_468c0e', {
                    value1: sourceLayerName,
                    value2: sourceLayout.layer,
                    value3: targetLayer
                })
            );
        const added = addBulkheadLayer(next, source, profileOf, parent.id, targetLayer, attachment, from);
        const issues = roomConnectionIssues(next);
        if (issues.length) throw Error(issues.map(issue => issue.message).join('\n'));
        Object.assign(project, next);
        return {...added, project};
    }
    const added = addTemplateToZone(
        next,
        source,
        boundary ? null : parent.id,
        boundary ? {newZone: {parentZoneId: parent.id, doorName: attachment.doorName}, defaults: attachment.defaults} : {}
    );
    if (attachment.altitude !== undefined) {
        const entry = next.rooms.find(room => room.id === added.entryRoomId);
        if (entry) entry.tile = {x: 0, z: 0, rotation: 0, ...entry.tile, altitude: attachment.altitude};
    }
    const target = next.zones.find(zone => zone.id === added.zoneId)!;
    if (boundary) target.nativeFields.SecurityGateToEnter = attachment.kind === 'apex' ? 1 : 0;
    settleRooms(next, added.roomIds, profileOf, {...attachment.from, kind: attachment.kind}, attachment.rotation);
    const issues = roomConnectionIssues(next);
    if (issues.length) throw Error(issues.map(issue => issue.message).join('\n'));
    Object.assign(project, next);
    return {...added, project};
}
/** Bulkhead 的一次建层：来源层的原生层数据先写全（Enabled / Build{Target}From / 入口区域 / 控制器行 /
 *  钥匙组），新目标层与它的根 Zone 一起建出来，模板再并进这个根 Zone。目标层不在来源层的布局帧里，模板根
 *  房间因此落在自己布局的原点；入边记的是门对门判定选出的目标房间连接口，模组端按目标层在生成后落位。 */
function addBulkheadLayer(
    next: MapProject,
    source: MapProject,
    profileOf: (room: MapRoom) => RoomDoorProfile,
    sourceZoneId: string,
    targetLayer: 1 | 2,
    attachment: RoomAttachment,
    from: MapRoom
) {
    const {rootZoneId} = attachBulkheadLayer(next as Parameters<typeof attachBulkheadLayer>[0], {target: targetLayer, sourceZoneId});
    const added = addTemplateToZone(next, source, rootZoneId, {freshZone: true});
    if (attachment.defaults) seedNewZone(next, rootZoneId, attachment.defaults);
    const anchor = next.rooms.find(room => room.id === added.entryRoomId);
    if (!anchor || !from.tile) throw Error(t('authoringMessages.mapRoomAssembly.the_bulkhead_first_module_is_b671fe'));
    const exit = placedExits(profileOf(from), from.tile).exits.find(row => row.doorway.id === attachment.from.doorwayId);
    const fit = exit ? fitAtExit(profileOf(from), from.tile, exit, profileOf(anchor), 'bulkhead').fits[0] : undefined;
    if (!fit) throw Error(t('authoringMessages.mapRoomAssembly.the_selected_room_cannot_attach_f5d463'));
    anchor.connection = {fromRoomId: from.id, fromDoorwayId: attachment.from.doorwayId, doorwayId: fit.doorwayId, kind: 'bulkhead'};
    anchor.tile = {x: 0, z: 0, rotation: attachment.rotation ?? 0};
    settleRooms(next, added.roomIds, profileOf);
    return added;
}
