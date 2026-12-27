import {
    blankRoomDoorHead,
    blankRoomDoorOpening,
    blankRoomEdgeExit,
    blankRoomExitOutward,
    blankRoomExitPose,
    blankRoomExitSide,
    emptyBlankRoomDesign,
    uniqueBlankRoomOpeningId,
    blankRoomGround,
    blankRoomLight,
    blankRoomSource,
    blankRoomWall,
    type BlankRoomDesign,
    type BlankRoomDoorSize,
    type BlankRoomExit,
    type BlankRoomInteriorDoor,
    type BlankRoomInteriorDoorKind,
    type BlankRoomPiece,
    type BlankRoomSide
} from './blank-room-design.ts';
import {blankRoomStairTile, blankRoomStairTop} from './blank-room-stairs.ts';
import {RoomEditRefusal} from './room-edit-refusal.ts';
import {roomComponentByLocator} from './room-component-catalog.ts';
import {blankRoomPieceBox, blankRoomSolidBox, blankRoomTop, nextBlankRoomPieceNumber, type Box3} from './blank-room-parts.ts';
import {blankRoomCellKey, blankRoomCellSize, blankRoomWalkableCells} from './blank-room-spaces.ts';
import {blankRoomOpeningBox} from './blank-room-door-fit.ts';

// 一次性搭建工具（FORGE-FRAMEWORK §3.2 I-ROOM-BUILD）：铺段、补灯、补墙、楼梯、补齐门边墙。每个工具只往零件表里写普通零件，
// 写完就和手摆的零件一样能删、移、换；文档里不留段、层高、灯间距或楼梯参数。工具用 tutorial 储藏房里的原版 spawner。

export const blankRoomKitSpawners = {
    ground: blankRoomGround,
    wall: blankRoomWall,
    doorHead: blankRoomDoorHead,
    light: blankRoomLight,
    stairTile: blankRoomStairTile,
    stairTop: blankRoomStairTop
} as const;
type BlankRoomKitPart = keyof typeof blankRoomKitSpawners;
export class BlankRoomKitError extends Error {
    constructor(readonly missing: readonly BlankRoomKitPart[]) {
        super('Room component catalog has no spawner for: ' + missing.join(', '));
        this.name = 'BlankRoomKitError';
    }
}
/** Catalog component ids of the vanilla pieces a tool lays; an explicit error names every piece the catalog cannot spawn. */
export function blankRoomKit<const K extends BlankRoomKitPart>(parts: readonly K[]): Record<K, string> {
    const result = {} as Record<K, string>,
        missing: BlankRoomKitPart[] = [];
    for (const part of parts) {
        const entry = roomComponentByLocator(blankRoomSource, blankRoomKitSpawners[part]);
        if (entry) result[part] = entry.id;
        else missing.push(part);
    }
    if (missing.length) throw new BlankRoomKitError(missing);
    return result;
}
export const blankRoomToolKit = {
    segment: ['ground', 'wall', 'doorHead', 'light'],
    lights: ['light'],
    wall: ['wall'],
    stairs: ['stairTile', 'stairTop', 'ground'],
    doorWalls: ['wall', 'doorHead', 'light']
} as const satisfies Record<string, readonly BlankRoomKitPart[]>;
export type BlankRoomTool = keyof typeof blankRoomToolKit;
/** Pieces a tool needs that the catalog cannot spawn; empty when the tool can run. */
export function blankRoomToolMissing(tool: BlankRoomTool): BlankRoomKitPart[] {
    try {
        blankRoomKit(blankRoomToolKit[tool]);
        return [];
    } catch (error) {
        if (error instanceof BlankRoomKitError) return [...error.missing];
        throw error;
    }
}

type V3 = [number, number, number];
export class PieceWriter {
    private next: number;
    readonly added: BlankRoomPiece[] = [];
    constructor(private readonly design: BlankRoomDesign) {
        this.next = nextBlankRoomPieceNumber(design.parts);
    }
    add(component: string, position: V3, rotation: V3 = [-90, 0, 0], scale: V3 = [1, 1, 1]): void {
        const round = (v: V3) => v.map(n => Math.fround(Math.abs(n) < 1e-9 ? 0 : n)) as V3;
        this.added.push({id: 'p' + this.next++, component, position: round(position), rotation: round(rotation), scale: round(scale)});
    }
    result(keep: (piece: BlankRoomPiece) => boolean = () => true): BlankRoomDesign {
        return {...this.design, parts: [...this.design.parts.filter(keep), ...this.added]};
    }
}

/** Original wall module: 4 m along its local X, 6 m up its local Z; walls stand in courses of six metres. */
export const blankRoomWallCourse = 6;
function blankRoomWallHeight(value: number): number {
    const height = Math.max(blankRoomWallCourse, Math.floor(value / blankRoomWallCourse + 0.5) * blankRoomWallCourse);
    if (!Number.isFinite(value) || value < 0 || !Number.isFinite(Math.fround(height)))
        throw new RoomEditRefusal('room-edit-tool-wall-height', 'Wall height cannot keep six-metre courses');
    return height;
}
/** A wall cell edge: its centre on a 4 m grid line and the 4 m step out of the room across it. */
interface Edge {
    x: number;
    z: number;
    dx: number;
    dz: number;
}
const yawOf = (dx: number, dz: number) => (dx < 0 ? 270 : dx > 0 ? 90 : dz < 0 ? 180 : 0);
/** A one-sided piece's body lies behind its drawn face. Two walls back to back on one grid line (a partition, an interior door, or two rooms that
 *  meet) would each cover the other's face with its body, so every wall stands this far off its line towards the side it faces: half the body's
 *  depth past the face, and 2 cm more, puts both bodies behind both faces. */
export function blankRoomWallInset(component: string): number {
    // Yaw 0 faces -z: the face stands box.min[2] from the pivot and the body reaches box.max[2] behind it.
    const box = blankRoomPieceBox({id: 'probe', component, position: [0, 0, 0], rotation: [-90, 0, 0], scale: [1, 1, 1]});
    return (box.max[2] + box.min[2]) / 2 + 0.02;
}
/** Where a piece of this edge stands: off the edge towards the side the piece faces (against the step out). */
const edgePoint = (edge: Edge, component: string, point: {x: number; z: number}) => {
    const offset = blankRoomWallInset(component);
    return {x: point.x - Math.sign(edge.dx) * offset, z: point.z - Math.sign(edge.dz) * offset};
};

/** A door in the wall run at this edge: the two 4 m wall cells beside the door are its aperture; `y` is the door's bottom edge. */
interface Aperture {
    centre: {x: number; z: number};
    y: number;
    size: BlankRoomDoorSize;
}
/** Wall courses from `from` to `to` (a last course shorter than six metres is scaled in height) on one cell edge. */
function wallColumn(writer: PieceWriter, wall: string, position: {x: number; z: number}, from: number, to: number, yaw: number, widthScale = 1): void {
    for (let y = from; y < to; y += blankRoomWallCourse) {
        const rest = Math.min(blankRoomWallCourse, to - y);
        writer.add(wall, [position.x, y, position.z], [-90, yaw, 0], [widthScale, 1, rest < blankRoomWallCourse ? rest / blankRoomWallCourse : 1]);
    }
}
/** Lay one 4 m wall cell edge. Every door whose aperture covers it opens the wall from its own bottom edge to its own top edge:
 *  wall below it, the opening, a head zone above it (up to 12 m over the door's bottom, never into the next door stacked above),
 *  and the wall again up to the room height. Doors stacked on one wall run each keep their own opening. */
function layWall(writer: PieceWriter, kit: {wall: string; doorHead: string}, edge: Edge, height: number, apertures: readonly Aperture[]): void {
    const yaw = yawOf(edge.dx, edge.dz),
        centreOf = edgePoint(edge, kit.wall, edge);
    const doors = apertures
        .filter(row =>
            edge.dx !== 0
                ? Math.abs(edge.x - row.centre.x) < 0.01 && Math.abs(edge.z - row.centre.z) < blankRoomCellSize
                : Math.abs(edge.z - row.centre.z) < 0.01 && Math.abs(edge.x - row.centre.x) < blankRoomCellSize
        )
        .sort((a, b) => a.y - b.y);
    let cursor = 0;
    for (const [index, door] of doors.entries()) {
        const next = doors[index + 1],
            along = edge.dx !== 0 ? edge.z - door.centre.z : edge.x - door.centre.x,
            doorHeight = blankRoomDoorOpening[door.size].height;
        if (door.y > cursor) wallColumn(writer, kit.wall, centreOf, cursor, Math.min(door.y, height), yaw);
        if (door.y >= height) {
            cursor = height;
            break;
        }
        const end = Math.min(door.y + 12, next?.y ?? Infinity, height);
        // The metal head panel spans local Z [-2,2]: its centre sits 2 m above the door head, one panel per 4 m of the head zone.
        const lintel = (at: {x: number; z: number}) => {
            const position = edgePoint(edge, kit.doorHead, at);
            for (let bottom = door.y + doorHeight; bottom < end; bottom += 4) {
                const rest = next && bottom + 4 > next.y ? next.y - bottom : 4;
                writer.add(kit.doorHead, [position.x, bottom + rest / 2, position.z], [-90, yaw, 0], rest < 4 ? [1, 1, rest / 4] : [1, 1, 1]);
            }
        };
        if (blankRoomDoorOpening[door.size].width === 8) lintel(edge);
        else {
            // A 4 m opening keeps the outer half of each aperture cell, from the door's bottom edge up through its head zone.
            wallColumn(
                writer,
                kit.wall,
                edgePoint(edge, kit.wall, edge.dx !== 0 ? {x: edge.x, z: door.centre.z + along * 1.5} : {x: door.centre.x + along * 1.5, z: edge.z}),
                door.y,
                end,
                yaw,
                0.5
            );
            if (along < 0) {
                const centre = edge.dx !== 0 ? {x: edge.x, z: door.centre.z} : {x: door.centre.x, z: edge.z};
                lintel(centre);
            }
        }
        cursor = end;
    }
    if (cursor < height) wallColumn(writer, kit.wall, centreOf, cursor, height, yaw);
}
// VS_02 / Area A: five original wall-mounted lamps; nearest-neighbour median 13.13924 m.
export const defaultBlankRoomLightSpacing = 13;
export const originalBlankRoomLampHeight = Math.fround(6.441999912261963);
export const originalBlankRoomLampInset = Math.fround(0.3595256759645622);
// Original (15)/SpotLightAmbient's local quaternion, measured from sharedassets66.
const originalLightForward = (() => {
    let x = -0.9534739255905151,
        y = -0.0197770819067955,
        z = 0.056722454726696014,
        w = 0.29543033242225647;
    const norm = Math.hypot(x, y, z, w);
    x /= norm;
    y /= norm;
    z /= norm;
    w /= norm;
    return [2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y)] as const;
})();
/** Rotation that turns the original lamp's beam towards (tx,ty,tz), as Unity YXZ Euler degrees. */
export function lampRotation(tx: number, ty: number, tz: number): V3 {
    const [fx, fy, fz] = originalLightForward,
        aimLength = Math.hypot(tx, ty, tz);
    tx /= aimLength;
    ty /= aimLength;
    tz /= aimLength;
    let x = fy * tz - fz * ty,
        y = fz * tx - fx * tz,
        z = fx * ty - fy * tx,
        w = fx * tx + fy * ty + fz * tz + 1;
    const norm = Math.hypot(x, y, z, w);
    x /= norm;
    y /= norm;
    z /= norm;
    w /= norm;
    const pitch = Math.asin(-Math.max(-1, Math.min(1, 2 * (y * z - x * w))));
    const yaw = Math.atan2(2 * (x * z + y * w), 1 - 2 * (x * x + y * y)),
        roll = Math.atan2(2 * (x * y + z * w), 1 - 2 * (x * x + z * z));
    return [pitch, yaw, roll].map(value => (value * 180) / Math.PI) as V3;
}
/** Merge 4 m edges into uninterrupted wall runs and hang `ceil(length / spacing)` lamps evenly along each. */
function layLights(writer: PieceWriter, light: string, edges: readonly Edge[], height: number, spacing: number): void {
    if (spacing <= 0) return;
    const groups = new Map<string, {dx: number; dz: number; plane: number; along: number[]}>();
    for (const e of edges) {
        const plane = e.dx !== 0 ? e.x : e.z,
            key = [e.dx, e.dz, plane].join(',');
        let row = groups.get(key);
        if (!row) {
            row = {dx: e.dx, dz: e.dz, plane, along: []};
            groups.set(key, row);
        }
        row.along.push(e.dx !== 0 ? e.z : e.x);
    }
    const mount = Math.min(originalBlankRoomLampHeight, height - 1);
    for (const group of groups.values()) {
        const points = [...new Set(group.along)].sort((a, b) => a - b);
        for (let i = 0; i < points.length; ) {
            let end = i;
            while (end + 1 < points.length && points[end + 1] === points[end]! + blankRoomCellSize) end++;
            const low = points[i]! - 2,
                length = points[end]! - points[i]! + blankRoomCellSize,
                count = Math.ceil(length / spacing);
            for (let n = 0; n < count; n++) {
                const along = low + ((n + 0.5) * length) / count,
                    nx = -group.dx / blankRoomCellSize,
                    nz = -group.dz / blankRoomCellSize;
                // Original spotlight stays intact; aim it from its wall mount towards the floor inside.
                writer.add(
                    light,
                    [
                        group.dx !== 0 ? group.plane + nx * originalBlankRoomLampInset : along,
                        mount,
                        group.dz !== 0 ? group.plane + nz * originalBlankRoomLampInset : along
                    ],
                    lampRotation(nx * 16, -mount, nz * 16)
                );
            }
            i = end + 1;
        }
    }
}

const sideAxis = (side: BlankRoomSide) => (side === 'north' || side === 'south' ? 'z' : 'x');
/** Exterior edges of a cell set: each edge faces the walkable cell it bounds. */
function exteriorEdges(cells: ReadonlySet<string>, walkable: ReadonlySet<string>): Edge[] {
    const edges: Edge[] = [];
    for (const key of cells) {
        const [x, z] = key.split(',').map(Number) as [number, number];
        for (const [dx, dz] of [
            [-4, 0],
            [4, 0],
            [0, -4],
            [0, 4]
        ] as const) {
            if (walkable.has(blankRoomCellKey(x + dx, z + dz))) continue;
            // Same convention as the original recipe: the step out of the room picks the wall's yaw.
            edges.push({x: x + dx / 2, z: z + dz / 2, dx, dz});
        }
    }
    return edges;
}
const exitAperture = (exit: BlankRoomExit): Aperture => ({centre: {x: exit.position[0], z: exit.position[2]}, y: exit.position[1], size: exit.size});
/** Lamps standing in a doorway's opening go: a doorway above the ground meets the height the lamp row hangs at. */
function clearOpeningLamps(design: BlankRoomDesign, light: string): BlankRoomDesign {
    const boxes = design.exits.map(exit => blankRoomOpeningBox(exit.position, blankRoomExitPose(exit).along, exit.position[1], exit.size));
    const inOpening = (piece: BlankRoomPiece) => {
        const solid = piece.component === light ? blankRoomSolidBox(piece) : undefined;
        return !!solid && boxes.some(box => [0, 1, 2].every(axis => solid.min[axis]! < box.max[axis]! && box.min[axis]! < solid.max[axis]!));
    };
    return design.parts.some(inOpening) ? {...design, parts: design.parts.filter(piece => !inOpening(piece))} : design;
}
/** A piece standing on this 4 m wall cell edge: centre within 0.6 m of its line and inside its span. */
const onEdge = (box: Box3, edge: Pick<Edge, 'x' | 'z' | 'dx'>) => {
    const x = (box.min[0] + box.max[0]) / 2,
        z = (box.min[2] + box.max[2]) / 2;
    return edge.dx !== 0 ? Math.abs(x - edge.x) < 0.6 && Math.abs(z - edge.z) <= 2 : Math.abs(z - edge.z) < 0.6 && Math.abs(x - edge.x) <= 2;
};

export interface BlankRoomSegment {
    width: number;
    length: number;
    height: number;
    side: BlankRoomSide;
    size: BlankRoomDoorSize;
    lightSpacing: number;
}
/** The vanilla floor tile is 8 m square, so a segment's sides are whole tiles; nothing else bounds them but what the game can load. */
export const blankRoomFloorTile = 8;
/** The floor rectangle a segment covers. The first segment of a room without walkable floor is centred on the origin. Later ones join the
 *  floor from outside: flush with the walkable floor's edge on `side`, centred along it. Decoration, lamps and walls standing past the floor
 *  never push the new floor away. */
function segmentRect(design: BlankRoomDesign, segment: BlankRoomSegment) {
    const cells = blankRoomWalkableCells(design),
        grid = (value: number) => Math.round(value / blankRoomCellSize) * blankRoomCellSize;
    const bounds = cells.length
        ? {
              min: [Math.min(...cells.map(cell => cell.x)) - blankRoomCellSize / 2, Math.min(...cells.map(cell => cell.z)) - blankRoomCellSize / 2],
              max: [Math.max(...cells.map(cell => cell.x)) + blankRoomCellSize / 2, Math.max(...cells.map(cell => cell.z)) + blankRoomCellSize / 2]
          }
        : null;
    const axis = sideAxis(segment.side),
        sign = segment.side === 'north' || segment.side === 'west' ? -1 : 1;
    const extent = axis === 'z' ? segment.length : segment.width,
        span = axis === 'z' ? segment.width : segment.length;
    const along = axis === 'z' ? 0 : 1,
        depthIndex = 1 - along;
    let depth: [number, number] = [-extent / 2, extent / 2],
        middle = 0;
    if (bounds) {
        const edge = sign < 0 ? bounds.min[depthIndex]! : bounds.max[depthIndex]!;
        depth = sign < 0 ? [edge - extent, edge] : [edge, edge + extent];
        middle = grid((bounds.min[along]! + bounds.max[along]!) / 2);
    }
    const low = middle - span / 2,
        high = middle + span / 2;
    return axis === 'z' ? {x0: low, x1: high, z0: depth[0], z1: depth[1]} : {x0: depth[0], x1: depth[1], z0: low, z1: high};
}
/** Lay a rectangle of 8 m floor and ceiling tiles on `side` of the room (see `segmentRect`), with the exit at the middle of its outer
 *  edge; walls, door heads and lamps go only on edges no other floor continues past. Kit walls, heads and lamps on edges
 *  the new floor now joins are removed. An exit already at that spot keeps its size. */
export function laySegment(design: BlankRoomDesign, segment: BlankRoomSegment): BlankRoomDesign {
    const kit = blankRoomKit(blankRoomToolKit.segment);
    if (![segment.width, segment.length].every(side => side >= blankRoomFloorTile && Number.isInteger(side / blankRoomFloorTile)))
        throw new RoomEditRefusal('room-edit-tool-segment', 'Segment sides are whole 8 m steps');
    const height = blankRoomWallHeight(segment.height),
        rect = segmentRect(design, segment);
    const before = new Set(blankRoomWalkableCells(design).map(cell => blankRoomCellKey(cell.x, cell.z)));
    const edgeExit = blankRoomEdgeExit('x', segment.side, segment.size, undefined, {min: [rect.x0, rect.z0], max: [rect.x1, rect.z1]});
    const exits = design.exits.some(
        exit => blankRoomExitSide(exit) === segment.side && exit.position[0] === edgeExit.position[0] && exit.position[2] === edgeExit.position[2]
    )
        ? design.exits
        : [...design.exits, {...edgeExit, id: design.exits.length ? uniqueBlankRoomOpeningId(design, 'door-' + segment.side) : 'entrance'}];
    const writer = new PieceWriter({...design, exits}),
        fresh = new Set<string>();
    for (let z = rect.z0 + 4; z < rect.z1; z += 8)
        for (let x = rect.x0 + 4; x < rect.x1; x += 8) {
            const tile = [
                [-2, -2],
                [2, -2],
                [-2, 2],
                [2, 2]
            ].map(([dx, dz]) => blankRoomCellKey(x + dx!, z + dz!));
            tile.forEach(key => fresh.add(key));
            if (tile.every(key => before.has(key))) continue;
            writer.add(kit.ground, [x, 0, z]);
            writer.add(kit.ground, [x, height, z], [90, 0, 0]);
        }
    const walkable = new Set([...before, ...fresh]),
        newCells = new Set([...fresh].filter(key => !before.has(key)));
    const edges = exteriorEdges(newCells, walkable),
        apertures = exits.map(exitAperture);
    for (const edge of edges) layWall(writer, kit, edge, height, apertures);
    layLights(writer, kit.light, edges, height, Math.fround(segment.lightSpacing));
    // Edges between the old floor and the new one are open now.
    const joined = [...newCells].flatMap(key => {
        const [x, z] = key.split(',').map(Number) as [number, number];
        return (
            [
                [-4, 0],
                [4, 0],
                [0, -4],
                [0, 4]
            ] as const
        )
            .filter(([dx, dz]) => before.has(blankRoomCellKey(x + dx, z + dz)))
            .map(([dx, dz]) => ({x: x + dx / 2, z: z + dz / 2, dx}));
    });
    const kitWalls = new Set([kit.wall, kit.doorHead, kit.light]);
    return clearOpeningLamps(
        writer.result(piece => !piece.component || !kitWalls.has(piece.component) || !joined.some(edge => onEdge(blankRoomPieceBox(piece), edge))),
        kit.light
    );
}

/** Replace the tool's lamps with lamps every `spacing` metres along every exterior wall run. */
export function addLights(design: BlankRoomDesign, spacing: number): BlankRoomDesign {
    const kit = blankRoomKit(blankRoomToolKit.lights),
        walkable = new Set(blankRoomWalkableCells(design).map(cell => blankRoomCellKey(cell.x, cell.z)));
    const writer = new PieceWriter(design),
        others = design.parts.filter(piece => piece.component !== kit.light);
    layLights(writer, kit.light, exteriorEdges(walkable, walkable), blankRoomTop(others), Math.fround(spacing));
    return clearOpeningLamps(
        writer.result(piece => piece.component !== kit.light),
        kit.light
    );
}

/** A two-faced wall along a 4 m grid line, `from`→`to` along the other axis, in six-metre courses up to `height`. */
interface BlankRoomWallLine {
    axis: 'x' | 'z';
    at: number;
    from: number;
    to: number;
    height: number;
}
export function addWallLine(design: BlankRoomDesign, line: BlankRoomWallLine): BlankRoomDesign {
    const kit = blankRoomKit(blankRoomToolKit.wall),
        writer = new PieceWriter(design),
        height = blankRoomWallHeight(line.height);
    const [low, high] = [Math.min(line.from, line.to), Math.max(line.from, line.to)];
    if (line.at % 4 !== 0 || low % 4 !== 0 || high % 4 !== 0 || high <= low)
        throw new RoomEditRefusal('room-edit-tool-wall-line', 'A wall line runs along the 4 m grid');
    for (let u = low + 2; u < high; u += blankRoomCellSize)
        for (const out of [4, -4]) {
            const edge: Edge = line.axis === 'x' ? {x: line.at, z: u, dx: out, dz: 0} : {x: u, z: line.at, dx: 0, dz: out};
            wallColumn(writer, kit.wall, edgePoint(edge, kit.wall, edge), 0, height, yawOf(edge.dx, edge.dz));
        }
    return writer.result();
}

/** A straight catwalk stair rising `height` metres towards `direction` from (x, z), `width` metres (the module is scaled across, so any width the game can draw), and a landing of floor
 *  tiles at the top. Tutorial VS_02 tiles advance 1 m along and 1 m up; the 2 m module is widened and its run doubled, never
 *  raising one riser above the original. */
export interface BlankRoomStairs {
    height: number;
    width: number;
    x: number;
    z: number;
    direction: BlankRoomSide;
}
function blankRoomStairGeometry(stairs: BlankRoomStairs) {
    const forward: [number, number] =
        stairs.direction === 'north' ? [0, -1] : stairs.direction === 'south' ? [0, 1] : stairs.direction === 'east' ? [1, 0] : [-1, 0];
    const across: [number, number] = [-forward[1], forward[0]],
        run = stairs.height * 2;
    const yaw = stairs.direction === 'north' ? 90 : stairs.direction === 'south' ? -90 : stairs.direction === 'east' ? 0 : 180;
    const at = (u: number, v: number): [number, number] => [stairs.x + forward[0] * u + across[0] * v, stairs.z + forward[1] * u + across[1] * v];
    return {forward, across, run, yaw, at};
}
export function addStairs(design: BlankRoomDesign, stairs: BlankRoomStairs): BlankRoomDesign {
    if (!(stairs.height >= 1 && (stairs.height * 4) % 1 === 0) || !(stairs.width >= 1 && Number.isFinite(stairs.width)))
        throw new RoomEditRefusal('room-edit-tool-stairs', 'Stairs rise in quarter metres from 1 m and are at least 1 m wide');
    const kit = blankRoomKit(blankRoomToolKit.stairs),
        writer = new PieceWriter(design),
        g = blankRoomStairGeometry(stairs),
        widthScale = stairs.width / 2;
    for (let base = 0; base < stairs.height; base += 1) {
        const rise = Math.min(1, stairs.height - base),
            last = base + rise === stairs.height;
        // Original geometry rises along local +X and spans local Z [-2,0].
        const u = (base + rise) * 2,
            x = stairs.x + g.forward[0] * u + g.across[0] * widthScale,
            z = stairs.z + g.forward[1] * u + g.across[1] * widthScale;
        writer.add(last ? kit.stairTop : kit.stairTile, [x, base + rise, z], [0, g.yaw, 0], [rise * 2, rise, widthScale]);
    }
    // The landing is whole floor tiles centred across the stair, enough to cover its width.
    const tiles = Math.ceil(stairs.width / blankRoomFloorTile);
    for (let i = 0; i < tiles; i++) {
        const [x, z] = g.at(g.run + 4, (i - (tiles - 1) / 2) * blankRoomFloorTile);
        writer.add(kit.ground, [x, stairs.height, z]);
    }
    return writer.result();
}

export interface BlankRoomDoorLine {
    id: string;
    axis: 'x' | 'z';
    at: number;
    offset: number;
    size: BlankRoomDoorSize;
    kind?: BlankRoomInteriorDoorKind;
}

/** Doors stand on the lowest floor beside the opening. A plug's connector floor belongs to the neighbouring room. */
export function interiorDoorsOnLines(design: BlankRoomDesign, lines: readonly BlankRoomDoorLine[]): BlankRoomInteriorDoor[] {
    if (!lines.length) return [];
    const cells = blankRoomWalkableCells(design);
    return lines.map(door => {
        const reach = blankRoomDoorOpening[door.size].width / 2 + blankRoomCellSize / 2,
            cross = door.axis === 'x' ? 'z' : 'x';
        let floor = Infinity;
        for (const cell of cells)
            if (Math.abs(cell[cross] - door.offset) < reach && Math.abs(cell[door.axis] - door.at) === blankRoomCellSize / 2) floor = Math.min(floor, cell.y);
        const x = door.axis === 'x';
        return {
            id: door.id,
            position: [x ? door.at : door.offset, Math.fround(floor === Infinity ? 0 : floor), x ? door.offset : door.at],
            rotation: [0, x ? 90 : 0, 0],
            size: door.size,
            ...(door.kind ? {kind: door.kind} : {})
        };
    });
}

/** How high the walls beside a door on this wall line stand: the top of the tool walls on the line within 8 m of the opening's sides,
 *  or the room's top when the line has none. Lamps, door heads and decoration higher up never raise it. */
function besideWallHeight(design: BlankRoomDesign, wall: string, centre: {x: number; z: number}, across: 'x' | 'z', size: BlankRoomDoorSize): number {
    const reach = blankRoomDoorOpening[size].width / 2 + 8,
        line = across === 'x' ? centre.z : centre.x,
        middle = across === 'x' ? centre.x : centre.z;
    const tops = design.parts
        .filter(piece => piece.component === wall)
        .map(piece => blankRoomPieceBox(piece))
        .filter(box => {
            const x = (box.min[0] + box.max[0]) / 2,
                z = (box.min[2] + box.max[2]) / 2;
            return across === 'x' ? Math.abs(z - line) < 0.6 && Math.abs(x - middle) <= reach : Math.abs(x - line) < 0.6 && Math.abs(z - middle) <= reach;
        })
        .map(box => box.max[1]);
    return tops.length ? Math.max(...tops) : blankRoomTop(design.parts);
}

/** Walls beside and above a door: tool walls and heads standing in the opening go, then the aperture walls are laid on both sides of the
 *  door (one face for an exit, both faces for an interior door), `height` metres high: by default as high as the walls beside it. */
export function fillDoorWalls(
    design: BlankRoomDesign,
    door: {kind: 'exterior'; exit: BlankRoomExit} | {kind: 'interior'; door: BlankRoomInteriorDoor},
    height?: number
): BlankRoomDesign {
    const kit = blankRoomKit(blankRoomToolKit.doorWalls),
        writer = new PieceWriter(design);
    let edges: Edge[], centre: {x: number; z: number}, size: BlankRoomDoorSize, across: 'x' | 'z', apertures: Aperture[];
    if (door.kind === 'exterior') {
        // Walls are laid on the 4 m grid, so only the compass direction a doorway looks nearest to counts here.
        const {position, outward, along} = blankRoomExitPose(door.exit);
        size = door.exit.size;
        centre = {x: position[0], z: position[2]};
        across = along;
        edges = [-2, 2].map(offset =>
            across === 'x'
                ? {x: position[0] + offset, z: position[2], dx: 0, dz: Math.sign(outward[2]) * 4}
                : {x: position[0], z: position[2] + offset, dx: Math.sign(outward[0]) * 4, dz: 0}
        );
        // Doors already stacked on these wall cells keep their own openings: the cells are laid again for all of them.
        apertures = [...design.exits.filter(row => row.id !== door.exit.id), door.exit].map(exitAperture);
    } else {
        // Walls are laid on the 4 m grid here too: the wall line nearest the door, across the compass direction it looks nearest to.
        const [faceX, , faceZ] = blankRoomExitOutward(door.door.rotation[1], door.door.rotation[0]),
            line = (value: number) => Math.round(value / blankRoomCellSize) * blankRoomCellSize + 0;
        const axis = Math.abs(faceX) > Math.abs(faceZ) ? 'x' : 'z',
            d = {axis, at: line(door.door.position[axis === 'x' ? 0 : 2]), offset: line(door.door.position[axis === 'x' ? 2 : 0])};
        size = door.door.size;
        across = axis === 'x' ? 'z' : 'x';
        centre = axis === 'x' ? {x: d.at, z: d.offset} : {x: d.offset, z: d.at};
        apertures = [{centre, y: 0, size}];
        edges = [-2, 2].flatMap(offset =>
            d.axis === 'x'
                ? [
                      {x: d.at, z: d.offset + offset, dx: 4, dz: 0},
                      {x: d.at, z: d.offset + offset, dx: -4, dz: 0}
                  ]
                : [
                      {x: d.offset + offset, z: d.at, dx: 0, dz: 4},
                      {x: d.offset + offset, z: d.at, dx: 0, dz: -4}
                  ]
        );
    }
    const wallHeight = blankRoomWallHeight(height ?? besideWallHeight(design, kit.wall, centre, across, size));
    for (const edge of edges) layWall(writer, kit, edge, wallHeight, apertures);
    // Any tool wall or head on these aperture cells is replaced by the ones just laid.
    const cleared = new Set([kit.wall, kit.doorHead]),
        opening = blankRoomOpeningBox([centre.x, 0, centre.z], across, door.kind === 'exterior' ? door.exit.position[1] : 0, size);
    const aperture = (box: Box3) =>
        edges.some(edge => onEdge(box, edge)) || [0, 2].every(axis => box.min[axis]! < opening.max[axis]! && opening.min[axis]! < box.max[axis]!);
    return clearOpeningLamps(
        writer.result(piece => !piece.component || !cleared.has(piece.component) || !aperture(blankRoomPieceBox(piece))),
        kit.light
    );
}

/** The default start room: a 48 m square, 12 m high, its one exit on the south edge. An ordinary room: any room the map picks as its start room
 *  takes the elevator's place, and the author changes size and doorways freely. */
export function blankRoomStartDesign(): BlankRoomDesign {
    return laySegment(emptyBlankRoomDesign(), {width: 48, length: 48, height: 12, side: 'south', size: '8x4', lightSpacing: defaultBlankRoomLightSpacing});
}
