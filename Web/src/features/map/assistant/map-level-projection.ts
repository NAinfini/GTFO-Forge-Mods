/** The open level as text for a reader without eyes (`forge.context()`, `map_read graph` and `level/*`). The structure comes from the one
 *  structural projection the 2D graph draws (`buildMapGraph`); roles (start, hub, dead end, main route, bypassed…) are derived here only, never stored.
 *  References are {id, name}, names as the map shows them. */
import type {MapProject, MapWave} from '../../../forge/map/map-types.ts';
import type {NativeGameData} from '../../../forge/map/map-native-types.ts';
import {templateTitle} from '../../../forge/map/map-room-labels.ts';
import {zoneEntryRoom} from '../../../forge/map/map-room-topology.ts';
import {roomLinkBypassedZones, roomLinkCandidates} from '../../../forge/map/map-room-links.ts';
import {extractionRoomId} from '../../../forge/map/map-extraction.ts';
import {authoredWaveAreas} from '../../../forge/map/map-wave-spawn.ts';
import {createNativeEditingView} from '../../../forge/map/map-native-authoring.ts';
import {waveUsage} from '../../../forge/map/map-waves.ts';
import {wavePlaceText, wavePlaces} from '../../../forge/map/map-wave-places.ts';
import {buildMapGraph, type GraphRoom, type MapGraph} from '../graph/map-graph-model.ts';
import {mapDiagramObjects, type MapDiagramObject} from '../canvas/map-diagram-objects.ts';
import {zoneEnemyTotals} from '../review/map-balance.ts';
import {loadSpawnData} from '../state/map-panel-data.ts';
import {roomTitle} from '../../../forge/map/map-room-title.ts';
import type {MapState} from '../state/map-state.ts';

export interface Ref {
    id: string;
    name: string;
}
export interface LevelProjection {
    project: MapProject;
    graph: MapGraph;
    rooms: ReturnType<typeof roomRows>;
    zones: ReturnType<typeof zoneRows>;
    data: NativeGameData | null;
    /** Why the game data could not be read (enemy counts, scan badges and waves then go without it); null when it was read. */
    dataError: string | null;
}

/** Builds the projection once per call; the caller reads what it needs from it. */
export async function levelProjection(state: MapState): Promise<LevelProjection | null> {
    const project = state.doc.project;
    if (!project) return null;
    await state.prepareEditor();
    let data: NativeGameData | null = null,
        dataError: string | null = null;
    try {
        data = await loadSpawnData(state);
    } catch (error) {
        dataError = error instanceof Error ? error.message : String(error);
    }
    const grid = state.doc.grid() ?? project,
        profileOf = state.doc.roomProfile,
        templates = state.doc.nativeTemplates,
        links = roomLinkCandidates(project, grid, profileOf),
        objects = mapDiagramObjects(state, data);
    const graph = buildMapGraph({
        scoped: project,
        source: project,
        grid,
        profileOf,
        templates,
        objects,
        data,
        enemyTotals: data ? zoneEnemyTotals(project, data) : null,
        links
    });
    const zones = zoneRows(project, graph);
    // Room areas are named by the room versions the Rundown keeps (`roomLibrary` lives on the Rundown, as extraction.setArea reads it).
    const withRooms = {...project, roomLibrary: state.doc.rundown?.roomLibrary ?? project.roomLibrary};
    return {project: withRooms, graph, rooms: roomRows(state, withRooms, graph, objects, zones), zones, data, dataError};
}

const roomRef = (graph: MapGraph, id: string | undefined | null): Ref | null => {
    for (const zone of graph.zones) {
        const room = zone.rooms.find(row => row.id === id);
        if (room) return {id: room.id, name: room.name};
    }
    return null;
};
const zoneRef = (graph: MapGraph, id: string | null | undefined): Ref | null => {
    const zone = graph.zones.find(row => row.id === id);
    return zone ? {id: zone.id, name: zone.title + (zone.name ? ' ' + zone.name : '')} : null;
};

/** Each zone with its door (badges: key, cells, sealed, alarm, scan, blood), enemy range, and the roles a reader asks about. */
function zoneRows(project: MapProject, graph: MapGraph) {
    const parent = new Map(project.zones.map(zone => [zone.id, zone.parentZoneId]));
    const chain = (id: string | null) => {
        const out: string[] = [];
        for (let at = id; at && !out.includes(at); at = parent.get(at) ?? null) out.push(at);
        return out;
    };
    const start = project.rooms.find(room => room.id === project.entryRoomId)?.zoneId ?? null;
    const exitRoom = extractionRoomId(project);
    const mainRoute = new Set(exitRoom ? chain(project.rooms.find(room => room.id === exitRoom)?.zoneId ?? null) : []);
    // A joined loop lets players walk around the doors of the zones it bypasses.
    const bypassed = new Set<string>();
    for (const loop of graph.loops) if (loop.candidate.link) for (const id of roomLinkBypassedZones(project, loop.candidate)) bypassed.add(id);
    return graph.zones.map(zone => {
        const own = project.zones.find(row => row.id === zone.id)!;
        const door = graph.zoneDoors.find(row => row.toZoneId === zone.id);
        const entry = zoneEntryRoom(project, zone.id);
        const roles = [
            ...(zone.id === start ? ['spawn'] : []),
            ...(!project.zones.some(row => row.parentZoneId === zone.id) ? ['leaf'] : []),
            ...(mainRoute.has(zone.id) ? ['main-route'] : []),
            ...(bypassed.has(zone.id) ? ['bypassed'] : []),
            ...(zone.id !== start && (!entry || !entry.connection) ? ['unreachable'] : [])
        ];
        return {
            id: zone.id,
            name: zone.title + (zone.name ? ' ' + zone.name : ''),
            number: zone.number,
            layer: zone.layer,
            depth: chain(zone.id).length - 1,
            parent: zoneRef(graph, own.parentZoneId),
            door: door
                ? {
                      id: door.selection.type === 'door' ? door.selection.id : null,
                      name: door.name,
                      kind: door.kind,
                      from: roomRef(graph, door.fromRoomId),
                      side: door.side,
                      badges: door.badges.map(badge => badge.kind + (badge.count ? ':' + badge.count : ''))
                  }
                : null,
            rooms: zone.rooms.length,
            enemies: zone.enemies,
            contents: zone.chips.map(chip => ({name: chip.name, count: chip.count, lens: chip.lens})),
            tags: own.tags ?? [],
            roles
        };
    });
}

/** Each room with its readable name, template, zone, height, plan position, size, the connection it is entered through, counts of its big lists,
 *  author tags and derived roles. */
function roomRows(state: MapState, project: MapProject, graph: MapGraph, objects: readonly MapDiagramObject[], zones: ReturnType<typeof zoneRows>) {
    const templates = state.doc.nativeTemplates;
    const children = new Map<string, number>();
    for (const room of project.rooms) if (room.connection) children.set(room.connection.fromRoomId, (children.get(room.connection.fromRoomId) ?? 0) + 1);
    const loopEnds = new Set(graph.loops.filter(loop => loop.candidate.link).flatMap(loop => [loop.candidate.a.roomId, loop.candidate.b.roomId]));
    const exitRoom = extractionRoomId(project);
    const route = new Set<string>();
    for (
        let at = project.rooms.find(room => room.id === exitRoom);
        at && !route.has(at.id);
        at = project.rooms.find(room => room.id === at!.connection?.fromRoomId)
    )
        route.add(at.id);
    const graphRooms = new Map<string, GraphRoom>(graph.zones.flatMap(zone => zone.rooms.map(room => [room.id, room] as const)));
    const altitudes = [...graphRooms.values()].map(room => room.altitude).sort((a, b) => a - b);
    const median = altitudes.length ? altitudes[Math.floor(altitudes.length / 2)]! : 0;
    const has = (roomId: string, test: (object: MapDiagramObject) => boolean) => objects.some(object => object.roomId === roomId && test(object));
    return project.rooms.map(room => {
        const shown = graphRooms.get(room.id);
        const template = room.sourcePrefab ? templates.find(row => row.sourcePrefab === room.sourcePrefab && !row.sourceArea) : undefined;
        const degree = (children.get(room.id) ?? 0) + (room.connection ? 1 : 0) + (loopEnds.has(room.id) ? 1 : 0);
        const altitude = shown?.altitude ?? 0;
        const zone = zones.find(row => row.id === room.zoneId);
        const roles = [
            ...(room.id === project.entryRoomId ? ['start'] : []),
            ...(shown?.entry && room.id !== project.entryRoomId ? ['zone-entry'] : []),
            ...(degree >= 3 ? ['hub'] : degree <= 1 && room.id !== project.entryRoomId ? ['dead-end'] : []),
            ...(room.id === exitRoom ? ['extraction'] : route.has(room.id) ? ['extraction-route'] : []),
            ...(altitude >= median + 2.5 ? ['high'] : altitude <= median - 2.5 ? ['low'] : []),
            ...(loopEnds.has(room.id) ? ['loop-end'] : []),
            ...(has(room.id, object => object.key.startsWith('terminal:')) ? ['has-terminal'] : []),
            ...(has(room.id, object => object.art === 'generator' || object.key.startsWith('power:')) ? ['has-generator'] : []),
            ...(has(room.id, object => !!object.art?.startsWith('keycard')) ? ['has-keycard'] : []),
            ...(has(
                room.id,
                object => object.group === 'mission' && !object.key.startsWith('terminal:') && object.art !== 'generator' && !object.art?.startsWith('keycard')
            )
                ? ['has-mission-device']
                : []),
            ...(room.enemySpawns.length ? ['fixed-enemies'] : [])
        ];
        return {
            id: room.id,
            name: shown?.name ?? roomTitle(project, room, templates),
            template: template ? {id: template.id, name: templateTitle(template)} : room.reference ? {id: room.reference.id, name: room.name} : null,
            zone: zone ? {id: zone.id, name: zone.name} : {id: room.zoneId, name: room.zoneId},
            altitude,
            at: shown?.at ?? null,
            size: room.size.map(value => Math.round(value * 10) / 10),
            connection: room.connection ? {from: roomRef(graph, room.connection.fromRoomId), kind: room.connection.kind} : null,
            free: shown?.free.map(row => row.doorwayId + ' ' + row.side + ' ' + row.size) ?? [],
            areas: authoredWaveAreas(project, room.id),
            counts: {
                enemies: room.enemySpawns.length,
                items: room.fixedItems?.length ?? 0,
                sacks: room.respawnSacks?.length ?? 0,
                landings: room.dimensionLandings?.length ?? 0
            },
            tags: room.tags ?? [],
            roles
        };
    });
}

/** The graph as `map_read graph` returns it: no selection, layout pins or other screen fields. */
export function graphRead(projection: LevelProjection) {
    const {graph} = projection;
    return {
        zones: graph.zones.map(zone => ({
            id: zone.id,
            name: zone.title + (zone.name ? ' ' + zone.name : ''),
            layer: zone.layer,
            parent: zone.parentZoneId,
            rooms: zone.rooms.map(room => ({id: room.id, name: room.name, altitude: room.altitude, at: room.at, entry: room.entry, free: room.free.length})),
            doors: zone.doors.map(door => ({from: door.fromRoomId, to: door.toRoomId, kind: door.kind, size: door.size, side: door.side})),
            contents: zone.chips.map(chip => ({name: chip.name, count: chip.count, lens: chip.lens})),
            enemies: zone.enemies
        })),
        zoneDoors: graph.zoneDoors.map(door => ({
            name: door.name,
            from: {zone: door.fromZoneId, room: door.fromRoomId},
            to: {zone: door.toZoneId, room: door.toRoomId},
            kind: door.kind,
            size: door.size,
            side: door.side,
            badges: door.badges.map(badge => badge.kind + (badge.count ? ':' + badge.count : ''))
        })),
        loops: graph.loops.map(loop => ({
            a: {room: loop.candidate.a.roomId, doorway: loop.candidate.a.doorwayId},
            b: {room: loop.candidate.b.roomId, doorway: loop.candidate.b.doorwayId},
            choice: loop.candidate.link?.kind ?? 'sealed',
            bypass: loop.bypass
        }))
    };
}

const enemyText = (enemies: LevelProjection['zones'][number]['enemies']) =>
    enemies ? (enemies.min === enemies.max ? String(enemies.min) : enemies.min + '-' + enemies.max) + ' enemies' : '';
const sideText = (side: string | null) => (side ? ' ' + side : '');

/** The compact text of the level `forge.context()` starts from: zones with their door badges and enemy range, rooms by their map name
 *  with height and plan position. `budget` cuts the room lines and says how to read the rest. */
export function levelText(projection: LevelProjection, budget: number): string {
    const {project, zones, rooms} = projection;
    const extraction = project.extraction;
    const head = [
        `Level "${project.name}".`,
        !extraction
            ? 'No extraction yet.'
            : extraction.kind === 'elevator'
              ? 'Extraction at the start elevator.'
              : `Extraction in room ${extraction.roomId}${extraction.kind === 'room' ? ' (its vanilla exit)' : ''}.`,
        ...(projection.dataError ? [`Game data not read (${projection.dataError.slice(0, 160)}): enemy counts, scan badges and waves are missing.`] : [])
    ];
    const zoneLines = zones.map(zone => {
        const door = zone.door
            ? `, door${zone.door.name ? ' "' + zone.door.name + '"' : ''} ${zone.door.kind}${zone.door.badges.length ? ' [' + zone.door.badges.join(' ') + ']' : ''}${zone.door.from ? ' from ' + zone.door.from.id : ''}`
            : '';
        const extra = [enemyText(zone.enemies), ...zone.roles, ...zone.tags.map(tag => '#' + tag)].filter(Boolean).join(', ');
        return `- zone ${zone.id} "${zone.name}"${zone.parent ? ' inside ' + zone.parent.id : ''}${door}${extra ? ', ' + extra : ''}`;
    });
    const roomLines = rooms.map(room => {
        const where = `alt ${room.altitude}m${room.at ? ' at ' + room.at.map(Math.round).join(',') : ''}`;
        const via = room.connection?.from ? `, via ${room.connection.kind} from ${room.connection.from.id}` : '';
        const extra = [
            ...room.roles,
            ...room.tags.map(tag => '#' + tag),
            ...(room.counts.enemies ? [room.counts.enemies + ' enemies'] : []),
            ...(room.free.length ? [room.free.length + ' free exits (exits/<room id>)'] : [])
        ].join(', ');
        return `- room ${room.id} "${room.name}" (${room.template?.name ?? 'own room'}) in ${room.zone.id}, ${where}${via}${extra ? ', ' + extra : ''}`;
    });
    const lines = [...head, `Zones (${zoneLines.length}):`, ...zoneLines, `Rooms (${roomLines.length}):`];
    let used = lines.join('\n').length;
    for (const [index, row] of roomLines.entries()) {
        if (used + row.length > budget) {
            lines.push(`- ${roomLines.length - index} more rooms: read level/rooms`);
            break;
        }
        lines.push(row);
        used += row.length + 1;
    }
    const keys = project.pickups.map(key => `- key ${key.id} "${key.name}"`);
    if (keys.length) lines.push(`Keys (${keys.length}):`, ...keys.slice(0, 8), ...(keys.length > 8 ? [`- ${keys.length - 8} more: read level/pickups`] : []));
    return lines.join('\n');
}

/** The wave list with where each wave is used (its hosts, in the words the wave list shows), how it spawns, and whether it is unused. */
export function waveRows(projection: LevelProjection) {
    const {project, data, graph} = projection;
    const waves: readonly MapWave[] = project.waves ?? [];
    let usage: ReturnType<typeof waveUsage> | null = null,
        game: ReturnType<typeof createNativeEditingView> | null = null;
    if (data) {
        game = createNativeEditingView(project, data);
        usage = waveUsage(project, game, data);
    }
    const spawnText = (wave: MapWave) => {
        const spawn = wave.spawn;
        if (spawn.kind === 'default') return {kind: 'default'};
        if (spawn.kind === 'zone') return {kind: 'zone', zone: zoneRef(graph, spawn.zoneId)};
        if (spawn.kind === 'named') return {kind: 'named', name: spawn.name};
        const room = roomRef(graph, spawn.roomId);
        if (spawn.kind === 'area')
            return {
                kind: 'area',
                room,
                area: authoredWaveAreas(project, spawn.roomId).find(area => area.id === spawn.areaId) ?? {id: spawn.areaId, name: spawn.areaId}
            };
        return {kind: 'point', room, position: spawn.position};
    };
    return waves.map(wave => {
        const hosts =
            usage && game ? wavePlaces(usage.get(wave.id) ?? []).map(host => ({kind: host.kind, text: wavePlaceText(project, game!, data!, host)})) : null;
        return {
            id: wave.id,
            name: wave.name,
            mode: wave.mode,
            ...(wave.roster?.some(row => row.endless) ? {endless: true} : {}),
            spawn: spawnText(wave),
            hosts,
            ...(hosts && !hosts.length ? {unused: true} : {})
        };
    });
}

/** Every room, zone, wave and door with its author tags and derived roles: what `catalog/objects` matches its query against besides names. */
export function projectionSearchRows(projection: LevelProjection) {
    return [
        ...projection.rooms.map(room => ({category: 'room', id: room.id, name: room.name, zone: room.zone.name, tags: room.tags, roles: room.roles})),
        ...projection.zones.map(zone => ({category: 'zone', id: zone.id, name: zone.name, zone: zone.name, tags: zone.tags, roles: zone.roles})),
        ...projection.zones.flatMap(zone =>
            zone.door?.id ? [{category: 'door', id: zone.door.id, name: zone.door.name || zone.name, zone: zone.name, tags: [], roles: zone.door.badges}] : []
        ),
        ...waveRows(projection).map(wave => ({
            category: 'wave',
            id: wave.id,
            name: wave.name,
            zone: '',
            tags: [],
            roles: [wave.mode, wave.spawn.kind, ...(wave.endless ? ['endless'] : []), ...(wave.unused ? ['unused'] : [])]
        }))
    ];
}
