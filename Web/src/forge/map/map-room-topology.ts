import {t as authoringText} from '../../shared/i18n/i18n.ts';
import {t} from '../../shared/i18n/i18n.ts';
import type {MapProject, MapRoom, MapRoomConnection} from './map-types.ts';
import {bulkheadEntranceZoneId, bulkheadSourceLayer} from './map-objective-layers.ts';
import {isRecord} from '../json.ts';

/** A room instance is one geomorph, not an Area. Its incoming edge names two
 * resource-local connectors; the Zone tree owns the corresponding security door. */
interface RoomConnectionIssue {
    code: string;
    roomIds: string[];
    message: string;
}
const connectionKinds = ['none', 'weak', 'security', 'apex', 'bulkhead'] as const;
const text = (value: unknown) => typeof value === 'string' && value.length > 0 && value.length <= 512;
function isRoomConnection(value: unknown): value is MapRoomConnection {
    return (
        isRecord(value) &&
        Object.keys(value).every(key => ['fromRoomId', 'fromDoorwayId', 'doorwayId', 'kind', 'plugPrefab'].includes(key)) &&
        text(value.fromRoomId) &&
        text(value.fromDoorwayId) &&
        text(value.doorwayId) &&
        connectionKinds.includes(value.kind as (typeof connectionKinds)[number]) &&
        (value.plugPrefab === undefined ||
            (typeof value.plugPrefab === 'string' && value.plugPrefab.length <= 1024 && /^assets\/.+\.prefab$/i.test(value.plugPrefab)))
    );
}
function moduleRoom(project: MapProject, room: MapRoom): boolean {
    const zone = project.zones.find(zone => zone.id === room.zoneId);
    return !project.native || project.native.layouts.some(layout => layout.id === zone?.layoutId);
}
export function zoneEntryRoom(project: MapProject, zoneId: string): MapRoom | undefined {
    return (
        project.rooms.find(room => room.zoneId === zoneId && room.id === project.entryRoomId) ??
        project.rooms.find(
            room => room.zoneId === zoneId && room.connection && project.rooms.some(from => from.id === room.connection!.fromRoomId && from.zoneId !== zoneId)
        ) ??
        project.rooms.find(room => room.zoneId === zoneId)
    );
}
export function isLayoutRootRoom(project: MapProject, room: MapRoom): boolean {
    const zone = project.zones.find(zone => zone.id === room.zoneId);
    return !!zone && zone.parentZoneId === null && zoneEntryRoom(project, zone.id)?.id === room.id;
}
/** Drafts can be incomplete, but a declared edge may never contradict its Zone.
 * Complete mode is the export gate; it never invents an edge from adjacency. */
export function roomConnectionIssues(project: MapProject, {complete = false}: {complete?: boolean} = {}): RoomConnectionIssue[] {
    const issues: RoomConnectionIssue[] = [],
        rooms = new Map(project.rooms.map(room => [room.id, room])),
        zones = new Map(project.zones.map(zone => [zone.id, zone]));
    const occupied = new Map<string, string>(),
        parents = new Map<string, string>();
    const report = (code: string, roomIds: string[], message: string) => issues.push({code, roomIds, message});
    if (complete)
        for (const layout of project.native?.layouts ?? []) {
            const roots = project.zones.filter(zone => zone.layoutId === layout.id && zone.parentZoneId === null);
            if (roots.length !== 1 || (layout.rootZoneId !== null && layout.rootZoneId !== roots[0]?.id))
                report(
                    'connection-layout-root',
                    project.rooms.filter(room => roots.some(zone => zone.id === room.zoneId)).map(room => room.id),
                    t('authoringMessages.mapRoomTopology.each_module_layout_needs_exactly_e08144')
                );
        }
    const use = (roomId: string, doorwayId: string, childId: string) => {
        const key = JSON.stringify([roomId, doorwayId]),
            previous = occupied.get(key);
        if (previous) report('connector-occupied', [roomId, previous, childId], t('authoringMessages.mapRoomTopology.a_connector_cannot_be_used_31f800'));
        else occupied.set(key, childId);
    };
    for (const room of project.rooms) {
        if (!moduleRoom(project, room)) continue;
        const edge = room.connection,
            zone = zones.get(room.zoneId),
            root = isLayoutRootRoom(project, room);
        // A room may have no door, or none attached: it stands at its own place (the map checks note it), so no edge is not an error.
        if (edge === undefined) continue;
        if (!isRoomConnection(edge)) {
            report('connection-shape', [room.id], t('authoringMessages.mapRoomTopology.invalid_room_connection_db073d'));
            continue;
        }
        if (root && edge.kind !== 'bulkhead') report('connection-root', [room.id], t('authoringMessages.mapRoomTopology.a_layout_root_cannot_have_3db827'));
        const source = rooms.get(edge.fromRoomId),
            sourceZone = source ? zones.get(source.zoneId) : undefined;
        if (!source || source === room || !zone || !sourceZone) {
            report('connection-reference', [room.id, edge.fromRoomId], t('authoringMessages.mapRoomTopology.invalid_room_connection_reference_3cce2d'));
            continue;
        }
        parents.set(room.id, source.id);
        use(source.id, edge.fromDoorwayId, room.id);
        use(room.id, edge.doorwayId, room.id);
        if ((zone.layoutId !== sourceZone.layoutId && edge.kind !== 'bulkhead') || !moduleRoom(project, source))
            report('connection-layout', [source.id, room.id], t('authoringMessages.mapRoomTopology.room_connectors_cannot_cross_layouts_fa5150'));
        if (edge.kind === 'none' || edge.kind === 'weak') {
            if (source.zoneId !== room.zoneId)
                report('connection-zone', [source.id, room.id], authoringText('authoringMessages.mapRoomTopology.both_sides_of_a_connection_4f85f9', {}));
        } else if (edge.kind === 'security' || edge.kind === 'apex') {
            if (
                source.zoneId === room.zoneId ||
                zone.parentZoneId !== source.zoneId ||
                !zone.entryDoorId ||
                !project.doors.some(door => door.id === zone.entryDoorId) ||
                zoneEntryRoom(project, zone.id)?.id !== room.id
            )
                report('connection-boundary', [source.id, room.id], t('authoringMessages.mapRoomTopology.a_security_gate_must_enter_1b3e62'));
            const gate = zone.nativeFields.SecurityGateToEnter ?? 0;
            if (gate !== (edge.kind === 'apex' ? 1 : 0))
                report('connection-gate-kind', [room.id], t('authoringMessages.mapRoomTopology.connection_and_zone_gate_kinds_092468'));
        } else {
            // Bulkhead 连的是**另一个目标层**的根 Zone：它必须来自别层、必须是那一层根 Zone 的首房间，
            // 而且入口区域就是那一层 `Build{Target}From.Zone` 声明的区域（原版只认这条对应关系）。
            const layerOf = (layoutId: string) => project.native?.layouts.find(layout => layout.id === layoutId)?.layer ?? null;
            const targetLayer = layerOf(zone.layoutId);
            if (targetLayer === null || targetLayer === 0 || zone.layoutId === sourceZone.layoutId)
                report('connection-bulkhead-layer', [source.id, room.id], t('authoringMessages.mapRoomTopology.a_bulkhead_must_enter_another_336a94'));
            else if (zone.parentZoneId !== null || zoneEntryRoom(project, zone.id)?.id !== room.id)
                report('connection-bulkhead-root', [room.id], t('authoringMessages.mapRoomTopology.a_bulkhead_enters_the_first_1315fd'));
            else if (
                bulkheadSourceLayer(project, targetLayer) !== layerOf(sourceZone.layoutId) ||
                bulkheadEntranceZoneId(project, targetLayer) !== source.zoneId
            )
                report(
                    'connection-bulkhead-entrance',
                    [source.id, room.id],
                    t('authoringMessages.mapRoomTopology.the_bulkhead_entrance_must_be_5c1da7', {value1: targetLayer === 1 ? 'Secondary' : 'Third'})
                );
        }
        const ordered = project.rooms.filter(peer => peer.zoneId === room.zoneId),
            entry = zoneEntryRoom(project, room.zoneId);
        if (source.zoneId === room.zoneId && source !== entry && ordered.indexOf(source) >= ordered.indexOf(room))
            report('connection-order', [source.id, room.id], t('authoringMessages.mapRoomTopology.a_room_must_attach_to_1edf61'));
    }
    const checked = new Set<string>();
    for (const room of project.rooms) {
        const path = new Set<string>();
        let id: string | undefined = room.id;
        while (id && !checked.has(id)) {
            if (path.has(id)) {
                report('connection-cycle', [...path], t('authoringMessages.mapRoomTopology.room_connections_must_not_contain_367d19'));
                break;
            }
            path.add(id);
            id = parents.get(id);
        }
        for (const visited of path) checked.add(visited);
    }
    return issues;
}
