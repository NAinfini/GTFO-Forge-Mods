import {t} from '../../shared/i18n/i18n.ts';
import {terrainGroup, type PlugDropFamily, type RoomDoorProfile, type RoomDoorway} from '../room/room-door-match.ts';
import {plugHeightFact, resolveSeam, type Seam, type SeamBlock, type SeamClearance, type SeamEnd} from '../room/room-seam.ts';
import type {MapProject, MapRoom} from './map-types.ts';
import {roomAltitudeProfile} from './map-room-layout.ts';
import {finiteSingle} from './map-room-point.ts';
import {blankRoomExitPose, type BlankRoomDesign} from '../room/blank-room-design.ts';
import {blankRoomColliders} from '../room/blank-room-spaces.ts';
import {
    approachWalled,
    clearOpening,
    connectorApproachOpen,
    connectorFrame,
    connectorKeepOut,
    connectorOpening,
    keepOutOverlaps
} from '../room/connector-keepout.ts';
/** One original height step for this terrain. Unknown terrain has no invented step. */
export const roomAltitudeStep = (profile: RoomDoorProfile): number | null => terrainGroup(profile.facts?.complexClass)?.altitudeOffset ?? null;
export const roomAltitude = (room: MapRoom): number => room.tile?.altitude ?? 0;
type SeamProject = Pick<MapProject, 'rooms'> & Partial<MapProject>;
type ProfileOf = (room: MapRoom) => RoomDoorProfile;
interface RoomDropConnection {
    roomId: string;
    fromRoomId: string;
    delta: number;
    family: 0 | 1 | 2 | null;
    rise: number | null;
    status: 'native' | 'offset' | 'exceeds' | 'unmeasured';
}
/** A doorway at the height the generator puts it: the room's generation height when the author set one, else its placed height. */
function seamEnd(project: SeamProject, room: MapRoom, doorwayId: string, profileOf: ProfileOf): SeamEnd | null {
    if (!room.tile) return null;
    const altitude = project.generation?.rooms?.[room.id]?.height ?? room.tile.altitude,
        profile = roomAltitudeProfile(profileOf(room), {...room.tile, ...(altitude === undefined ? {} : {altitude})});
    const door: RoomDoorway | undefined = profile.doors.find(row => row.id === doorwayId);
    return door ? {profile, door} : null;
}
/** What a connector does to the authored rooms at its two ends. Rooms without an authored design are vanilla rooms and already leave it open.
 *  `clears`: the wall panels in its real opening (the hole its frame leaves, `connectorFrame`) and the floor slabs in its slot, which this connection takes out of those room instances (contract §3.2 I-DOCK).
 *  `blocks`: parts still in the way of a stepped connector, once those are gone: the higher room holds the stairs' or ladder's start (owner), the lower one the descent under its own roof. The game builds whatever stands there, so this only ever informs. */
export function connectorParts(
    ends: readonly {room: MapRoom; doorwayId: string; lower: boolean}[],
    drop: number,
    pinned: boolean
): {clears: (prefab: string) => SeamClearance[]; blocks: (prefab: string) => SeamBlock[]; narrows: (prefab: string) => boolean} {
    const authored = ends.flatMap(end => {
            // The resolved authored design projectMapRooms attaches to a recipe room (room-resolution roomFacts).
            const design = (end.room as MapRoom & {build?: BlankRoomDesign}).build,
                exit = design?.exits.find(row => row.id === end.doorwayId);
            return design && exit
                ? [
                      {
                          ...end,
                          design,
                          exit,
                          ...blankRoomExitPose(exit),
                          opening: {width: Number(exit.size.split('x')[0]), height: Number(exit.size.split('x')[1])}
                      }
                  ]
                : [];
        }),
        cleared = new Map<string, SeamClearance[]>(),
        known = new Map<string, SeamBlock[]>();
    // A level connector stands its dressing inside the door; an end walled in at the door's width leaves no way round it.
    const walled = drop === 0 && authored.some(end => approachWalled(end.design, end.exit));
    const clears = (prefab: string) => {
        let rows = cleared.get(prefab);
        if (rows) return rows;
        rows = authored.flatMap(end => {
            const opening = connectorOpening(prefab, !end.lower, end.lower ? drop : -drop, end.opening);
            const row =
                opening &&
                clearOpening(
                    end.design,
                    opening,
                    connectorFrame(prefab, !end.lower, end.lower ? drop : -drop, opening),
                    connectorKeepOut([prefab], !end.lower, end.lower ? drop : -drop, end.opening),
                    end.position,
                    end.outward,
                    drop === 0 && opening.min[1] <= 1
                );
            return row && (row.removed.length || row.stuck.length) ? [{roomId: end.room.id, doorwayId: end.doorwayId, ...row}] : [];
        });
        cleared.set(prefab, rows);
        return rows;
    };
    return {
        clears,
        blocks: prefab => {
            let rows = known.get(prefab);
            if (rows) return rows;
            rows = !plugHeightFact(prefab)?.family
                ? []
                : authored.flatMap(end => {
                      const keepOut = connectorKeepOut([prefab], !end.lower, end.lower ? drop : -drop, end.opening);
                      if (!keepOut) return [];
                      const gone = new Set(
                          clears(prefab)
                              .filter(row => row.roomId === end.room.id)
                              .flatMap(row => row.removed)
                      );
                      const hits = blankRoomColliders(end.design.parts.filter(piece => !gone.has(piece.id))).filter(({box}) =>
                          keepOutOverlaps(keepOut, end.position, end.outward, true, box)
                      );
                      return hits.length
                          ? [
                                {
                                    roomId: end.room.id,
                                    doorwayId: end.doorwayId,
                                    drop,
                                    lower: end.lower,
                                    pinned,
                                    height: Math.min(...hits.map(({box}) => box.min[1])) - end.position[1]
                                }
                            ]
                          : [];
                  });
            known.set(prefab, rows);
            return rows;
        },
        narrows: prefab => walled && !connectorApproachOpen(prefab)
    };
}
/** The seam of a room's incoming connection. `gated` and `family` are the author's generation options when they name other than the connection's own door. */
export function connectionSeam(
    project: SeamProject,
    room: MapRoom,
    profileOf: ProfileOf,
    options: {gated?: boolean | null; family?: PlugDropFamily} = {}
): Seam | null {
    const edge = room.connection,
        from = edge && project.rooms.find(row => row.id === edge.fromRoomId);
    if (!edge || !from) return null;
    const source = seamEnd(project, from, edge.fromDoorwayId, profileOf),
        target = seamEnd(project, room, edge.doorwayId, profileOf);
    if (!source || !target) return null;
    const delta = target.door.position[1] - source.door.position[1],
        higherIsTarget = delta > 0,
        gated = options.gated === undefined ? edge.kind !== 'none' : options.gated;
    return resolveSeam({
        source,
        target,
        ...(gated === null ? {} : {gated}),
        pinned: edge.plugPrefab ?? null,
        ...(options.family === undefined ? {} : {family: options.family}),
        ...(project.id === undefined ? {} : {identity: project.id + '\n' + room.id}),
        ...connectorParts(
            [
                {room, doorwayId: edge.doorwayId, lower: !higherIsTarget},
                {room: from, doorwayId: edge.fromDoorwayId, lower: higherIsTarget}
            ],
            Math.abs(delta),
            !!edge.plugPrefab
        )
    });
}
/** The room altitude that puts the incoming connection's two doorways `drop` metres apart, door to door (the game's own measure:
 *  LG_BuildPlugJob reads the two plug heights, not the two rooms'). Null when the room has no incoming connection to measure. */
export function doorDropAltitude(project: MapProject, id: string, drop: number, profileOf: ProfileOf): number | null {
    const room = project.rooms.find(row => row.id === id),
        edge = room?.connection,
        from = edge && project.rooms.find(row => row.id === edge.fromRoomId);
    if (!room?.tile || !edge || !from?.tile) return null;
    const source = roomAltitudeProfile(profileOf(from), from.tile).doors.find(door => door.id === edge.fromDoorwayId);
    const target = profileOf(room).doors.find(door => door.id === edge.doorwayId);
    return source && target ? Math.fround(source.position[1] + drop - target.position[1]) : null;
}
/** Where a connection should land (the settled connector's own rise, else the nearest terrain step), with how far off it is. Null without a measurable step. */
export function nearestDropTier(project: MapProject, room: MapRoom, profileOf: ProfileOf): {delta: number; tier: number; gap: number; step: number} | null {
    const seam = connectionSeam(project, room, profileOf);
    return seam?.step && seam.standard !== null && seam.gap !== null ? {delta: seam.delta, tier: seam.standard, gap: seam.gap, step: seam.step} : null;
}
const dropStatus: Record<Seam['consequence'], RoomDropConnection['status']> = {
    aligned: 'native',
    'small-step': 'offset',
    'enemy-gap': 'exceeds',
    'no-plug': 'unmeasured',
    unmeasured: 'unmeasured'
};
export function roomDropConnections(project: MapProject, profileOf: ProfileOf): RoomDropConnection[] {
    return project.rooms.flatMap(room => {
        if (room.connection?.kind === 'bulkhead') return [];
        const seam = connectionSeam(project, room, profileOf);
        if (!seam || !room.tile) return [];
        return [
            {
                roomId: room.id,
                fromRoomId: room.connection!.fromRoomId,
                delta: seam.delta,
                family: seam.family,
                rise: seam.standard === null ? null : Math.abs(seam.standard),
                status: dropStatus[seam.consequence]
            }
        ];
    });
}
export function roomDropText(row: RoomDropConnection, language?: string): string {
    const metres = (value: number) => Number(value.toFixed(3));
    return t(
        'mapInspector.roomHeight.' + row.status,
        {
            delta: metres(Math.abs(row.delta)),
            rise: row.rise === null ? '—' : metres(row.rise),
            gap: row.rise === null ? '—' : metres(Math.abs(Math.abs(row.delta) - row.rise)),
            family: t('mapInspector.roomHeight.family' + row.family, {}, language)
        },
        language
    );
}
/** Each blocked end of each connection's settled connector. */
export function roomDropBlockers(project: MapProject, profileOf: ProfileOf): SeamBlock[] {
    return project.rooms.flatMap(room => (room.connection?.kind === 'bulkhead' ? [] : (connectionSeam(project, room, profileOf)?.blocks ?? [])));
}
/** Same transaction for inspector, placement and 3D. Preserve both sockets and refresh each affected assembly. */
export function setRoomAltitude(project: MapProject, id: string, altitude: number, profileOf: ProfileOf): void {
    if (!finiteSingle(altitude)) throw Error(t('mapInspector.roomHeight.invalid'));
    const room = project.rooms.find(row => row.id === id);
    if (!room?.tile) throw Error(t('mapInspector.roomHeight.missing'));
    if (altitude === 0) delete room.tile.altitude;
    else room.tile.altitude = altitude;
    for (const child of project.rooms) {
        const edge = child.connection,
            from = edge && project.rooms.find(row => row.id === edge.fromRoomId);
        if (!edge?.plugPrefab || !from?.tile || !child.tile || (child.id !== id && from.id !== id)) continue;
        // A pinned assembly this pair can no longer use at all returns the connection to the settled choice.
        if (!connectionSeam(project, child, profileOf)?.buildable) delete edge.plugPrefab;
    }
}
export {seamEnd};
