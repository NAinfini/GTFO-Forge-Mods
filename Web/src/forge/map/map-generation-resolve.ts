import {GenerationRefusal, type GenerationResource, type GenerationRoom, type GenerationDimension, type MapGenerationPlan} from './map-generation-plan.ts';
import {seamTolerance} from '../room/room-seam.ts';
import {nativeBuiltInDoorway} from '../room/room-door-match.ts';

/** Whether exit `exit` of a plan resource is the game's own built-in doorway (nativeBuiltInDoorway), the one fact the export check
 *  (gen-custom-plug-door) and the compiler's connector settling read, as ForgeMap reads LG_Plug.m_isCustom on the placed plug. A Forge
 *  room, the start recipe included, builds plain LG_Plug sockets (RoomRecipeSockets) and joins through an ordinary connector. */
export function generationBuiltInDoorway(resource: Pick<GenerationResource, 'origin' | 'prefabPath' | 'descriptor'>, exit: number): boolean {
    const doorway = resource.descriptor.exits[exit];
    return resource.origin === 'vanilla' && doorway !== undefined && nativeBuiltInDoorway(resource.prefabPath, doorway.id);
}
import {normalizeYaw, turnFootprint, turnXZ} from './yaw.ts';

/** The native adapter uses this ordinal too: the elevator does not consume a sequence slot. */
function generationRoomOrdinal(plan: MapGenerationPlan, room: GenerationRoom): number {
    return plan.rooms.slice(plan.zones[room.zone].rooms.start, room.index).filter(row => row.rootRole !== 'elevator').length;
}
function generationSequenceIndex(length: number, cycle: boolean, ordinal: number, path: string): number {
    if (!length || (!cycle && ordinal >= length)) throw new GenerationRefusal('gen-sequence-exhausted', path);
    return ordinal % length;
}
/** Choices and address maps come only from the compiled numeric tables, never the author document. */
export function generationRoomChoice(plan: MapGenerationPlan, room: GenerationRoom) {
    const sequence = room.rootRole === 'elevator' ? undefined : plan.sequences.find(row => row.zone === room.zone && row.kind === 'room');
    const element =
        sequence?.kind === 'room'
            ? sequence.elements[generationSequenceIndex(sequence.elements.length, sequence.cycle, generationRoomOrdinal(plan, room), room.id + '/rooms')]
            : undefined;
    const resource = plan.resources[element?.resource ?? room.resource],
        original = plan.resources[room.resource];
    const address = element?.addresses.find(row => row.source.id === original.descriptor.id && row.source.revision === original.descriptor.revision);
    const area = (index: number) => {
        const source = original.descriptor.areas[index];
        if (!source) return -1;
        if (!address) return resource.index === original.index ? index : -1;
        const target = address.areas.find(row => row.source.id === source.id && row.source.revision === source.revision)?.target;
        return target ? resource.descriptor.areas.findIndex(row => row.id === target.id && row.revision === target.revision) : -1;
    };
    const exit = (index: number) => {
        const source = original.descriptor.exits[index];
        if (!source) return -1;
        if (!address) return resource.index === original.index ? index : -1;
        const target = address.exits.find(row => row.source === source.id)?.target;
        return resource.descriptor.exits.findIndex(row => row.id === target);
    };
    return {resource, area, exit, mapped: resource.index === original.index || !!address};
}

export function generationFootprint(plan: MapGenerationPlan, room: GenerationRoom): {x: number; z: number}[] | null {
    if (room.rotation.mode !== 'absolute') return null;
    const {resource} = generationRoomChoice(plan, room);
    // A Forge room registers its anchor cell only, at any yaw (ForgeMap `GenerationProgram.Footprint` does the same).
    return resource.origin === 'forge-room' ? [{x: 0, z: 0}] : turnFootprint(resource.descriptor.footprint, room.rotation.yaw);
}
export function generationRoomCenter(plan: MapGenerationPlan, room: GenerationRoom): [number, number] | null {
    const cells = generationFootprint(plan, room);
    if (!cells?.length) return null;
    return [
        (Math.min(...cells.map(p => p.x)) + Math.max(...cells.map(p => p.x))) / 2,
        (Math.min(...cells.map(p => p.z)) + Math.max(...cells.map(p => p.z))) / 2
    ];
}
export const generationTurnPoint = turnXZ;

/** Fold all host-seed-independent decisions once, before the canonical writer. */
export function settleGenerationPlan(plan: MapGenerationPlan, cellSize?: (dimension: GenerationDimension) => number): void {
    const resolved = new Map<number, number | null>(),
        visiting = new Set<number>();
    const turn = (index: number): number | null => {
        if (resolved.has(index)) return resolved.get(index)!;
        const room = plan.rooms[index];
        if (!room) throw new GenerationRefusal('gen-source-room', 'rooms[' + index + ']');
        if (visiting.has(index)) throw new GenerationRefusal('gen-source-cycle', room.id + '/rotation');
        visiting.add(index);
        const rotation = room.rotation;
        let value: number | null = null;
        if (rotation.mode === 'absolute') value = rotation.yaw;
        if (rotation.mode === 'random' && rotation.candidates.length === 1) value = rotation.candidates[0];
        if (rotation.mode === 'relative') {
            const source = plan.rooms[rotation.sourceRoom];
            if (!source) throw new GenerationRefusal('gen-source-room', room.id + '/rotation');
            if (plan.zones[source.zone].dimension !== plan.zones[room.zone].dimension)
                throw new GenerationRefusal('gen-dimension-mismatch', room.id + '/rotation');
            const prior = turn(rotation.sourceRoom);
            if (prior !== null) value = normalizeYaw(prior + rotation.yaw);
        }
        if (rotation.mode === 'native' && room.parentConnection !== null) {
            const connection = plan.connections[room.parentConnection],
                parent = plan.rooms[connection.fromRoom],
                prior = turn(parent.index);
            const a = generationRoomChoice(plan, parent),
                b = generationRoomChoice(plan, room),
                from = a.resource.descriptor.exits[a.exit(connection.fromExit)],
                to = b.resource.descriptor.exits[b.exit(connection.toExit)];
            if (prior !== null && from && to) value = normalizeYaw(prior + from.yaw + 180 - to.yaw);
        }
        visiting.delete(index);
        resolved.set(index, value);
        if (value !== null) room.rotation = {mode: 'absolute', yaw: value};
        return value;
    };
    for (const room of plan.rooms) {
        turn(room.index);
        if (room.height === null && room.rootRole !== 'elevator') {
            const sequence = plan.sequences.find(row => row.zone === room.zone && row.kind === 'height');
            if (sequence?.kind === 'height')
                room.height =
                    sequence.elements[
                        generationSequenceIndex(sequence.elements.length, sequence.cycle, generationRoomOrdinal(plan, room), room.id + '/height')
                    ];
        }
        if (room.height === null && room.placement) room.height = 0;
    }
    // A named connected pair with fixed parent pose has one cell solution. Write it once;
    // the game consumes dimension-grid placement instead of retrying an external-area search.
    const positionDone = new Set<number>(),
        positionStack = new Set<number>();
    const place = (room: GenerationRoom): void => {
        if (positionDone.has(room.index) || room.placement || room.parentConnection === null || room.rotation.mode !== 'absolute') return;
        if (positionStack.has(room.index)) throw new GenerationRefusal('gen-source-cycle', room.id + '/placement');
        positionStack.add(room.index);
        const edge = plan.connections[room.parentConnection],
            parent = plan.rooms[edge.fromRoom];
        place(parent);
        if (parent.placement?.space === 'dimension-grid' && parent.rotation.mode === 'absolute') {
            const a = generationRoomChoice(plan, parent),
                b = generationRoomChoice(plan, room),
                from = a.resource.descriptor.exits[a.exit(edge.fromExit)],
                to = b.resource.descriptor.exits[b.exit(edge.toExit)];
            const ac = generationRoomCenter(plan, parent),
                bc = generationRoomCenter(plan, room),
                cell = cellSize?.(plan.dimensions[plan.zones[room.zone].dimension]);
            if (from && to && ac && bc && cell && Number.isFinite(cell)) {
                const ap = generationTurnPoint(from.position.x, from.position.z, parent.rotation.yaw),
                    bp = generationTurnPoint(to.position.x, to.position.z, room.rotation.yaw);
                // 下一个登记格取出口朝向最近的那一侧；位置由偏移补回，所以斜出口也成立。
                const side = Math.round(normalizeYaw(parent.rotation.yaw + from.yaw) / 90) % 4,
                    [sx, sz] = [
                        [0, 1],
                        [1, 0],
                        [0, -1],
                        [-1, 0]
                    ][side]!;
                const x = parent.placement.x + sx,
                    z = parent.placement.z + sz;
                const offsetX = parent.placement.offsetX + (parent.placement.x + ac[0] - x - bc[0]) * cell + ap[0] - bp[0];
                const offsetZ = parent.placement.offsetZ + (parent.placement.z + ac[1] - z - bc[1]) * cell + ap[1] - bp[1];
                const aligned = Math.hypot(offsetX - parent.placement.offsetX, offsetZ - parent.placement.offsetZ) < seamTolerance.horizontal;
                room.placement = {
                    space: 'dimension-grid',
                    x: x || 0,
                    z: z || 0,
                    offsetX: (aligned ? parent.placement.offsetX : Math.fround(offsetX)) || 0,
                    offsetZ: (aligned ? parent.placement.offsetZ : Math.fround(offsetZ)) || 0
                };
                if (room.height === null && parent.height !== null) room.height = parent.height + from.position.y - to.position.y;
            }
        }
        positionStack.delete(room.index);
        positionDone.add(room.index);
    };
    for (const room of plan.rooms) place(room);
    for (const connection of plan.connections) {
        const zone = plan.zones[plan.rooms[connection.toRoom].zone];
        if (connection.directions) {
            const choice = generationRoomChoice(plan, plan.rooms[connection.fromRoom]),
                exit = choice.resource.descriptor.exits[choice.exit(connection.fromExit)];
            if (exit) {
                const direction = (['forward', 'right', 'backward', 'left'] as const)[Math.round(normalizeYaw(exit.yaw) / 90) % 4];
                const selected = connection.directions[direction];
                if (selected !== null) {
                    connection.resource = selected;
                    connection.selection = 'explicit';
                }
            }
        } else {
            const sequence = plan.sequences.find(row => row.zone === zone.index && row.kind === 'connection');
            if (sequence?.kind === 'connection') {
                connection.resource =
                    sequence.elements[
                        generationSequenceIndex(
                            sequence.elements.length,
                            sequence.cycle,
                            connection.index - zone.connections.start,
                            plan.rooms[connection.toRoom].id + '/connections'
                        )
                    ];
                connection.selection = 'explicit';
            }
        }
    }
}
