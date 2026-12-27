import {GenerationRefusal} from './map-generation-plan.ts';
import {fitAtExit, placedExits, roomProfiles, roomRoot, tileAt, turnPoint, type MapRoomTile} from './map-room-layout.ts';
import {normalizeYaw} from './yaw.ts';
import type {MapProject, MapRoom, NativeRoomTemplate} from './map-types.ts';

/** Author layouts have local origins. Bulkhead sockets place them in the same dimension frame. */
export function generationDimensionTiles(project: MapProject, templates: readonly NativeRoomTemplate[]): Map<string, MapRoomTile> {
    const profiles = roomProfiles(templates),
        tiles = new Map<string, MapRoomTile>(),
        visiting = new Set<string>();
    const layoutOf = (room: MapRoom) => project.zones.find(zone => zone.id === room.zoneId)?.layoutId;
    const resolve = (room: MapRoom): MapRoomTile | undefined => {
        if (tiles.has(room.id)) return tiles.get(room.id);
        if (!room.tile) return undefined;
        if (visiting.has(room.id)) throw new GenerationRefusal('gen-source-cycle', room.id);
        visiting.add(room.id);
        const layout = layoutOf(room),
            root = project.rooms.find(row => layoutOf(row) === layout && row.connection?.kind === 'bulkhead');
        let tile = {...room.tile};
        if (root) {
            const edge = root.connection!,
                parent = project.rooms.find(row => row.id === edge.fromRoomId),
                source = parent && resolve(parent);
            if (!root.tile || !parent || !source) throw new GenerationRefusal('gen-source-room', root.id);
            const exit = placedExits(profiles(parent), source).exits.find(row => row.doorway.id === edge.fromDoorwayId);
            const fit = exit && fitAtExit(profiles(parent), source, exit, profiles(root), edge.kind).fits.find(row => row.doorwayId === edge.doorwayId);
            if (!exit || !fit) throw new GenerationRefusal('gen-connection-mismatch', root.id + '/entry');
            const rotation = normalizeYaw(fit.rotation - root.tile.rotation),
                [rx, , rz] = roomRoot(room.tile),
                [ox, , oz] = roomRoot(root.tile),
                [fx, , fz] = roomRoot(fit.tile);
            const [dx, , dz] = turnPoint([rx - ox, 0, rz - oz], rotation);
            tile = tileAt(fx + dx, fz + dz, normalizeYaw(room.tile.rotation + rotation), room.tile);
        }
        visiting.delete(room.id);
        tiles.set(room.id, tile);
        return tile;
    };
    for (const room of project.rooms) resolve(room);
    return tiles;
}
