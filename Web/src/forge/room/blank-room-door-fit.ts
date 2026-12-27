import {blankRoomDoorOpening, type BlankRoomDesign, type BlankRoomDoorSize} from './blank-room-design.ts';
import {blankRoomObstacleShape, type Box3} from './blank-room-parts.ts';
import {blankRoomCellKey, blankRoomCellSize, blankRoomCutPlane, blankRoomSpaces, type BlankRoomSpaces} from './blank-room-spaces.ts';

/** Root-local X bounds of the original frame meshes, from
 * catalog/native/door-size-clearance.json / prefabComponentReadback.*.frame.outerBoundsM.
 * Interiors use weak gates (including Tech/Service); exterior sockets can use the other gate
 * families. These are static measurements, not an open-door traversal clearance claim. */
const blankRoomDoorFrames = {
    interior: {
        '4x4': [-2.5549796175950945, 2.5633906784711225],
        '8x4': [-4.377461585345209, 4.377460711270662]
    }
} as const;

/** Why an interior door cannot go into the game where it stands. The game joins the two areas it stands between, so it must have two:
 *  `floor`: one side of its plane has no floor at all. */
type BlankRoomDoorFitReason = 'floor';
export class BlankRoomDoorFitError extends Error {
    constructor(
        readonly location: {id: string; number: number},
        readonly size: BlankRoomDoorSize,
        readonly reason: BlankRoomDoorFitReason
    ) {
        super(`interior door ${location.number} (${size}): ${reason}`);
        this.name = 'BlankRoomDoorFitError';
    }
}
/** Not a game refusal: the author should know before export. The native area scan stops only at walls and the door itself, so `metres` of open
 *  floor beside the door or boundary let both areas flood into one. */
interface BlankRoomDoorWarning {
    id: string;
    number: number;
    metres: number;
}

/** The clear opening a player walks through. Vanilla frames overlap their side walls and wall modules overlap their 4 m slot
 *  by up to 0.13 m, so the box keeps 0.25 m off each jamb; it starts above the floor surface and stops below the head. */
export function blankRoomOpeningBox(centre: readonly number[], across: 'x' | 'z', y: number, size: BlankRoomDoorSize): Box3 {
    const {width, height} = blankRoomDoorOpening[size],
        w = width / 2 - 0.25,
        min: [number, number, number] = [0, y + 0.1, 0],
        max: [number, number, number] = [0, y + height - 0.1, 0];
    const depth = across === 'x' ? 'z' : 'x';
    min[across === 'x' ? 0 : 2] = centre[across === 'x' ? 0 : 2]! - w;
    max[across === 'x' ? 0 : 2] = centre[across === 'x' ? 0 : 2]! + w;
    min[depth === 'x' ? 0 : 2] = centre[depth === 'x' ? 0 : 2]! - 0.5;
    max[depth === 'x' ? 0 : 2] = centre[depth === 'x' ? 0 : 2]! + 0.5;
    return {min, max};
}
/** Narrower than the game's navigation radius twice over (0.25 m a side): nothing walks through, so it does not join the areas. */
const smallestGap = 0.5;
/** How far off the door's line a wall still closes it: the depth the opening box keeps either side of the door. */
const wallBand = 0.5;
/** Metres of the stretch of plane between the cut's two areas that neither its own opening nor any solid piece covers, at waist height. */
function openFloorBeside(design: BlankRoomDesign, spaces: BlankRoomSpaces, boundary: BlankRoomSpaces['boundaries'][number]): number {
    const {cut} = boundary,
        plane = blankRoomCutPlane(cut),
        to = new Map(spaces.areas.find(area => area.id === boundary.to)!.cells.map(cell => [blankRoomCellKey(cell.x, cell.z), cell]));
    const crossings: number[] = [];
    for (const cell of spaces.areas.find(area => area.id === boundary.from)!.cells)
        for (const [dx, dz] of [
            [blankRoomCellSize, 0],
            [-blankRoomCellSize, 0],
            [0, blankRoomCellSize],
            [0, -blankRoomCellSize]
        ] as const) {
            const next = to.get(blankRoomCellKey(cell.x + dx, cell.z + dz));
            if (!next) continue;
            const a = plane.front(cell.x, cell.z),
                b = plane.front(next.x, next.z),
                share = a / (a - b);
            if (share >= 0 && share <= 1) crossings.push(plane.along(cell.x + dx * share, cell.z + dz * share));
        }
    if (!crossings.length) return 0;
    const low = Math.min(...crossings) - blankRoomCellSize / 2,
        high = Math.max(...crossings) + blankRoomCellSize / 2;
    const own = blankRoomDoorFrames.interior[cut.size];
    const yaw = (cut.rotation[1] * Math.PI) / 180,
        direction = [Math.cos(yaw), 0, -Math.sin(yaw)],
        origin = [cut.position[0], cut.position[1] + 1, cut.position[2]];
    const covered: [number, number][] = [[own[0], own[1]]];
    // Another interior door standing in the same wall line is no gap: its own frame closes its stretch, as this one's does.
    for (const other of design.interiorDoors ?? []) {
        if (other.id === cut.id) continue;
        const turn = (((other.rotation[1] - cut.rotation[1]) % 180) + 180) % 180,
            offset = [other.position[0] - origin[0]!, other.position[2] - origin[2]!],
            off = Math.abs(offset[0]! * direction[2]! - offset[1]! * direction[0]!);
        if (Math.min(turn, 180 - turn) > 1 || off > 0.5 || Math.abs(other.position[1] - cut.position[1]) > 0.5) continue;
        const along = offset[0]! * direction[0]! + offset[1]! * direction[2]!,
            [a, b] = blankRoomDoorFrames.interior[other.size];
        covered.push([along + a, along + b]);
    }
    // A solid piece covers the stretch its box spans along the line when it stands within `wallBand` of the line at waist height: a one-sided
    // wall panel stands beside the line by its own thickness, not on it. The box is projected on each direction (its centre ± its half extents).
    const across = [-direction[2]!, 0, direction[0]!],
        up = [0, 1, 0];
    const project = (shape: NonNullable<ReturnType<typeof blankRoomObstacleShape>>, u: readonly number[]) => ({
        at: (shape.centre[0] - origin[0]!) * u[0]! + (shape.centre[1] - origin[1]!) * u[1]! + (shape.centre[2] - origin[2]!) * u[2]!,
        reach: shape.axes.reduce((sum, axis, index) => sum + shape.half[index]! * Math.abs(axis[0]! * u[0]! + axis[1]! * u[1]! + axis[2]! * u[2]!), 0)
    });
    for (const piece of design.parts) {
        const shape = blankRoomObstacleShape(piece);
        if (!shape) continue;
        const side = project(shape, across),
            height = project(shape, up);
        if (Math.abs(side.at) - side.reach > wallBand || Math.abs(height.at) > height.reach) continue;
        const along = project(shape, direction);
        covered.push([along.at - along.reach, along.at + along.reach]);
    }
    covered.sort((a, b) => a[0] - b[0]);
    let open = 0,
        at = low;
    for (const [from, until] of covered) {
        if (from - at >= smallestGap) open += Math.min(from, high) - at;
        at = Math.max(at, until);
        if (at >= high) break;
    }
    if (high - at >= smallestGap) open += high - at;
    return open;
}
/** The doors that cannot go into the game. Where a door stands and what stands in it are the author's: only a door with no two areas to join is a problem. */
export function blankRoomDoorProblems(design: BlankRoomDesign, spaces: BlankRoomSpaces = blankRoomSpaces(design)): BlankRoomDoorFitError[] {
    return (design.interiorDoors ?? []).flatMap((d, index) =>
        spaces.problems.some(problem => problem.cut.id === d.id) ? [new BlankRoomDoorFitError({id: d.id, number: index + 1}, d.size, 'floor')] : []
    );
}
/** Doors with open floor beside them. */
export function blankRoomDoorWarnings(design: BlankRoomDesign, spaces: BlankRoomSpaces = blankRoomSpaces(design)): BlankRoomDoorWarning[] {
    return (design.interiorDoors ?? []).flatMap((cut, index): BlankRoomDoorWarning[] => {
        const boundary = spaces.boundaries.find(row => row.cut.id === cut.id);
        if (!boundary) return [];
        const metres = openFloorBeside(design, spaces, boundary);
        return metres > 0 ? [{id: cut.id, number: index + 1, metres: Math.round(metres * 10) / 10}] : [];
    });
}
