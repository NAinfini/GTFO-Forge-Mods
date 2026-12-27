import {blankRoomExitPose, type BlankRoomInteriorDoor, type BlankRoomDesign, type BlankRoomPiece} from './blank-room-design.ts';
import {blankRoomPieceBox, blankRoomPieceCollider, type Box3, type Vector3} from './blank-room-parts.ts';
import {roomColliderTops, type RoomGroundTop} from './room-colliders.ts';

// 地面采样与 Area（FORGE-FRAMEWORK §3.2 I-DOCK、I-ROOM-BUILD）：房间地面每 4 米取一个采样点，只用来读地面高度和给零件归区，不是切区的格子。采样点落在某个可走碰撞体
// （地板、平台、楼梯）的包围盒里，这一点就能走。一点上可以叠几层可走顶面（地面、楼梯平台、吊在顶上的方块），相邻点能一步走上去（坡道整段都算）的顶面连成一层地面，连到出口最多、其次盖住格子最多的那层是房间的地面，每点取它所在最靠前那层里最高的顶面。
// 默认一间房一个 Area；区内门各按自己的平面（任意角度）把它所在的 Area 切成两边。零件归它所在采样点的 Area，不在采样点上的归最近一点的 Area。
// 判定只读碰撞体（RoomSpaceCollider）：目录零件经 blankRoomPieceCollider 换成碰撞体，不在目录里的零件直接给出自己的碰撞盒与可走面。

/**
 * One collider of a room in room space, the only geometry the space checks read. `surface` is what its top is: `flat` a walkable
 * top face, `ramp` a walkable surface rising across the box (stairs, a tilted floor), and absent a collider that is not ground (walls,
 * props, ceilings). Catalog pieces become colliders through `blankRoomPieceCollider`; pieces outside the catalog give their own
 * collision box and walkable surface in the same shape.
 */
export interface RoomSpaceCollider {
    box: Box3;
    surface?: 'flat' | 'ramp';
}
/** A room as the space checks read it: its colliders, its exits and the cuts that divide its floor. */
/** `tops`: the walkable tops of the room's own colliders (an imported geomorph's), one per cell centre they cover. */
export interface RoomSpaceInput extends Pick<BlankRoomDesign, 'exits' | 'interiorDoors'> {
    colliders: readonly RoomSpaceCollider[];
    tops?: readonly RoomGroundTop[];
}
export const blankRoomCellSize = 4;
const half = blankRoomCellSize / 2;
/** Cell centres lie at 2 m plus whole 4 m steps. These are the ones with `low` <= centre <= `high`. */
function centresBetween(low: number, high: number): number[] {
    const centres: number[] = [];
    for (let k = Math.ceil((low - half) / blankRoomCellSize); half + k * blankRoomCellSize <= high; k++) centres.push(half + k * blankRoomCellSize);
    return centres;
}
interface BlankRoomCell {
    x: number;
    y: number;
    z: number;
}
export const blankRoomCellKey = (x: number, z: number) => `${x},${z}`;

/** The colliders of a room's catalog pieces. */
export function blankRoomColliders(parts: readonly BlankRoomPiece[]): RoomSpaceCollider[] {
    return parts.flatMap(piece => {
        const collider = blankRoomPieceCollider(piece);
        return collider ? [collider] : [];
    });
}
/** The room's own walkable cells (not the plug connector floor), sorted by z, then x. */
export function blankRoomWalkableCells(design: Pick<BlankRoomDesign, 'parts' | 'exits' | 'colliders'>): BlankRoomCell[] {
    return floorCells(blankRoomColliders(design.parts), design.exits, roomColliderTops(design.colliders)).own;
}

/**
 * Every exit is an LG_Plug, and the game's own plug build (LG_BuildPlugJob, the same for vanilla and Forge-built rooms) spawns a
 * straight connector there: every vanilla flat straight plug in catalog/native/plug-geometry.json spans 8 m either side of the socket
 * along the edge and 8 m into each room, with its floor at the socket height (the room's y 0). That is why vanilla geomorph floors stop
 * 8 m short of the edge. The connector's floor is one more walkable top over every cell it covers.
 */
export const plugReach = 8;
/** A connector's floor footprint in the floor plan: plugReach either side along the wall and plugReach into the room, turned with the connector. */
function plugFootprint(exit: BlankRoomDesign['exits'][number]) {
    const {position, outward} = blankRoomExitPose(exit),
        length = Math.hypot(outward[0], outward[2]) || 1,
        out = [outward[0] / length, outward[2] / length] as const,
        side = [out[1], -out[0]] as const;
    return {
        position,
        out,
        side /** local (depth into the room, offset along the wall) of a floor point */,
        local: (x: number, z: number) => ({
            depth: -((x - position[0]) * out[0] + (z - position[2]) * out[1]),
            along: (x - position[0]) * side[0] + (z - position[2]) * side[1]
        })
    };
}
/** The cell centres inside an exit's plug connector floor. */
function plugCells(exit: BlankRoomDesign['exits'][number]): {x: number; z: number}[] {
    const footprint = plugFootprint(exit),
        reach = plugReach + 2 * half,
        result: {x: number; z: number}[] = [];
    for (const z of centresBetween(exit.position[2] - reach, exit.position[2] + reach))
        for (const x of centresBetween(exit.position[0] - reach, exit.position[0] + reach)) {
            const {depth, along} = footprint.local(x, z);
            if (depth > 1e-6 && depth < plugReach - 1e-6 && Math.abs(along) < plugReach - 1e-6) result.push({x, z});
        }
    return result;
}
/** The highest rise between two neighbouring cells that a floor walks without a ramp. Vanilla floor slabs meet within a few
 *  centimetres; a separate layer (a mezzanine, a block hung under the ceiling) stands metres off. */
const stepHeight = 0.5;
/** One walkable top over one cell: `low`..`top` is the height it can be entered at (a flat top only at its top, a ramp anywhere up
 *  it). `exit` is the index of the exit whose plug connector floor it is. */
interface CellSurface {
    x: number;
    z: number;
    low: number;
    top: number;
    exit?: number;
}
/**
 * The floor of each cell. A cell can lie under several walkable tops (a floor, a stair landing over it, a block hung under the
 * ceiling, the plug connector floor at the exit's height), so every top is kept and the tops are joined across neighbouring cells
 * wherever one steps onto the other (a ramp joins any height up it). The joined floor reached from the most exits, then the one
 * over the most cells, then the lowest, ranks first; every cell stands on its top in the best-ranked floor it lies under, the highest
 * there (a stair landing over the floor it rises from). `own` is every cell under a top of the room's own, `all` adds the cells
 * under nothing but a connector floor.
 */
function floorCells(
    colliders: readonly RoomSpaceCollider[],
    exits: BlankRoomDesign['exits'],
    tops: readonly RoomGroundTop[] = []
): {own: BlankRoomCell[]; all: BlankRoomCell[]} {
    const byCell = new Map<string, CellSurface[]>(),
        surfaces: CellSurface[] = [];
    const add = (surface: CellSurface) => {
        const key = blankRoomCellKey(surface.x, surface.z);
        (byCell.get(key) ?? byCell.set(key, []).get(key)!).push(surface);
        surfaces.push(surface);
    };
    for (const {x, z, low, top} of tops) add({x, z, low, top});
    for (const {box, surface} of colliders) {
        if (!surface) continue;
        for (const z of centresBetween(box.min[2] - 1e-3, box.max[2] + 1e-3))
            for (const x of centresBetween(box.min[0] - 1e-3, box.max[0] + 1e-3))
                add({x, z, low: surface === 'ramp' ? box.min[1] : box.max[1], top: box.max[1]});
    }
    exits.forEach((exit, at) => {
        for (const {x, z} of plugCells(exit)) add({x, z, low: exit.position[1], top: exit.position[1], exit: at});
    });
    const parent = surfaces.map((_, at) => at),
        find = (at: number): number => (parent[at] === at ? at : (parent[at] = find(parent[at]!)));
    const index = new Map(surfaces.map((surface, at) => [surface, at])),
        root = (surface: CellSurface) => find(index.get(surface)!);
    for (const surface of surfaces)
        for (const [dx, dz] of [
            [blankRoomCellSize, 0],
            [0, blankRoomCellSize]
        ] as const)
            for (const next of byCell.get(blankRoomCellKey(surface.x + dx, surface.z + dz)) ?? [])
                if (Math.max(surface.low, next.low) - Math.min(surface.top, next.top) <= stepHeight) parent[root(surface)] = root(next);
    const floors = new Map<number, {exits: Set<number>; cells: Set<string>; low: number}>();
    for (const surface of surfaces) {
        const at = root(surface),
            floor = floors.get(at) ?? floors.set(at, {exits: new Set(), cells: new Set(), low: Infinity}).get(at)!;
        if (surface.exit !== undefined) floor.exits.add(surface.exit);
        floor.cells.add(blankRoomCellKey(surface.x, surface.z));
        floor.low = Math.min(floor.low, surface.top);
    }
    const rank = new Map(
        [...floors].sort(([, a], [, b]) => b.exits.size - a.exits.size || b.cells.size - a.cells.size || a.low - b.low).map(([at], order) => [at, order])
    );
    const own: BlankRoomCell[] = [],
        plug: BlankRoomCell[] = [],
        order = (surface: CellSurface) => rank.get(root(surface))!;
    for (const tops of byCell.values()) {
        const best = tops.reduce((a, b) => (order(b) < order(a) || (order(b) === order(a) && b.top > a.top) ? b : a));
        (tops.some(surface => surface.exit === undefined) ? own : plug).push({
            x: best.x,
            y: best.exit === undefined ? Math.fround(best.top) : best.top,
            z: best.z
        });
    }
    const sorted = (cells: BlankRoomCell[]) => cells.sort((a, b) => a.z - b.z || a.x - b.x);
    return {own: sorted(own), all: sorted([...own, ...plug])};
}

interface BlankRoomArea {
    id: string;
    cells: BlankRoomCell[];
    graphSource: Vector3;
}
/** `from` lies behind the door, `to` in front of it: the door's forward leads from one to the other. */
interface BlankRoomBoundary {
    cut: BlankRoomInteriorDoor;
    from: string;
    to: string;
}
/** Why a door cannot join two areas: there is no floor at all on one side of its plane. */
interface BlankRoomCutProblem {
    cut: BlankRoomInteriorDoor;
    reason: 'floor';
}

function areaLetters(index: number): string {
    let name = '',
        n = index + 1;
    while (n > 0) {
        n--;
        name = String.fromCharCode(97 + (n % 26)) + name;
        n = Math.floor(n / 26);
    }
    return name;
}
/** The vertical plane a door stands in: how far a floor point lies in front of it (negative behind) and how far along it. */
export function blankRoomCutPlane(cut: Pick<BlankRoomInteriorDoor, 'position' | 'rotation'>) {
    const yaw = (cut.rotation[1] * Math.PI) / 180,
        forwardX = Math.sin(yaw),
        forwardZ = Math.cos(yaw),
        [originX, , originZ] = cut.position;
    return {
        front: (x: number, z: number) => (x - originX) * forwardX + (z - originZ) * forwardZ,
        along: (x: number, z: number) => (x - originX) * forwardZ - (z - originZ) * forwardX
    };
}

/** Cells, areas and cuts of a room given as colliders (catalog pieces or not). */
export function roomSpaces(room: RoomSpaceInput) {
    const cells = floorCells(room.colliders, room.exits, room.tops).all,
        byKey = new Map(cells.map(cell => [blankRoomCellKey(cell.x, cell.z), cell]));
    const neighbours = (cell: BlankRoomCell) =>
        [
            [blankRoomCellSize, 0],
            [-blankRoomCellSize, 0],
            [0, blankRoomCellSize],
            [0, -blankRoomCellSize]
        ]
            .map(([dx, dz]) => byKey.get(blankRoomCellKey(cell.x + dx!, cell.z + dz!)))
            .filter((value): value is BlankRoomCell => !!value);
    /** Connected parts of `members`, never stepping across `blocked`. */
    const components = (members: ReadonlySet<BlankRoomCell>, blocked: (a: BlankRoomCell, b: BlankRoomCell) => boolean) => {
        const seen = new Set<BlankRoomCell>(),
            result: BlankRoomCell[][] = [];
        for (const start of cells) {
            if (!members.has(start) || seen.has(start)) continue;
            const group: BlankRoomCell[] = [],
                pending = [start];
            seen.add(start);
            while (pending.length) {
                const cell = pending.pop()!;
                group.push(cell);
                for (const next of neighbours(cell))
                    if (members.has(next) && !seen.has(next) && !blocked(cell, next)) {
                        seen.add(next);
                        pending.push(next);
                    }
            }
            result.push(group);
        }
        return result;
    };
    // A room is one area, as a vanilla room mostly is, whatever gaps the 4 m floor samples see in it: its floor may be joined by catwalks and
    // stairs narrower than a sample. Only doors divide it, each by its own plane, at any angle. Each cut divides the area it
    // stands in, in the author's order, so a door between two areas that are already apart only joins them.
    let spaces = cells.length ? [{id: 'area-a', cells: new Set(cells)}] : [];
    const feet: {cut: BlankRoomInteriorDoor; low: BlankRoomCell; high: BlankRoomCell}[] = [],
        problems: BlankRoomCutProblem[] = [];
    for (const cut of room.interiorDoors ?? []) {
        const plane = blankRoomCutPlane(cut),
            behind = (cell: BlankRoomCell) => plane.front(cell.x, cell.z) < 0;
        /** The floor sample nearest the cut on one side of its plane. */
        const foot = (side: boolean) => {
            let best: BlankRoomCell | undefined,
                distance = Infinity;
            for (const cell of cells)
                if (behind(cell) === side) {
                    const d = (cell.x - cut.position[0]) ** 2 + (cell.y - cut.position[1]) ** 2 + (cell.z - cut.position[2]) ** 2;
                    if (d < distance - 1e-9) {
                        distance = d;
                        best = cell;
                    }
                }
            return best;
        };
        const low = foot(true),
            high = foot(false);
        if (!low || !high) {
            problems.push({cut, reason: 'floor'});
            continue;
        }
        feet.push({cut, low, high});
        const space = spaces.find(row => row.cells.has(low))!;
        if (!space.cells.has(high)) continue;
        const parts = components(space.cells, (a, b) => behind(a) !== behind(b));
        const lowPart = parts.find(group => group.includes(low))!,
            highPart = parts.find(group => group.includes(high))!;
        // Floor the plane left apart from both feet is no area of its own: an area with no door is never scanned. It joins the nearer side.
        // A loop, not a spread: the pair count of two large parts exceeds the engine's argument limit.
        const gap = (part: readonly BlankRoomCell[], side: readonly BlankRoomCell[]) => {
            let nearest = Infinity;
            for (const a of part) for (const b of side) nearest = Math.min(nearest, (a.x - b.x) ** 2 + (a.z - b.z) ** 2);
            return nearest;
        };
        const detached = parts.filter(part => part !== lowPart && part !== highPart).map(part => ({part, toLow: gap(part, lowPart) <= gap(part, highPart)}));
        for (const {part, toLow} of detached) (toLow ? lowPart : highPart).push(...part);
        spaces = spaces.map(row => (row === space ? {...row, cells: new Set(lowPart)} : row));
        spaces.push({id: '', cells: new Set(highPart)});
    }
    // Final ids in area order: short, so they stay valid identifiers however long a door's own id is.
    spaces = spaces.map((space, index) => ({...space, id: 'area-' + areaLetters(index)}));
    const cellArea = new Map<BlankRoomCell, string>();
    for (const space of spaces) for (const cell of space.cells) cellArea.set(cell, space.id);
    const areaOf = (x: number, z: number) => {
        const cell = byKey.get(blankRoomCellKey(x, z));
        return cell && cellArea.get(cell);
    };
    const boundaries: BlankRoomBoundary[] = feet.map(({cut, low, high}) => ({cut, from: cellArea.get(low)!, to: cellArea.get(high)!}));
    const areas: BlankRoomArea[] = spaces.map((space): BlankRoomArea => {
        const members = cells.filter(cell => space.cells.has(cell));
        // The area's one AIGraph source stands on the member cell nearest the area's middle, 2 m above its floor; the game's own probe lands it.
        const x = members.reduce((sum, cell) => sum + cell.x, 0) / members.length,
            z = members.reduce((sum, cell) => sum + cell.z, 0) / members.length;
        const middle = members.reduce((best, cell) => ((cell.x - x) ** 2 + (cell.z - z) ** 2 < (best.x - x) ** 2 + (best.z - z) ** 2 - 1e-9 ? cell : best));
        return {id: space.id, cells: members, graphSource: [middle.x, Math.fround(middle.y + 2), middle.z]};
    });
    return {cells, areas, boundaries, problems, areaOf, cellArea: (cell: BlankRoomCell) => cellArea.get(cell)};
}
/** The spaces of a room built from catalog pieces, with the area each piece belongs to. */
export function blankRoomSpaces(design: BlankRoomDesign) {
    const spaces = roomSpaces({...design, colliders: blankRoomColliders(design.parts), tops: roomColliderTops(design.colliders)}),
        {cells} = spaces;
    /** The area of the piece's own cell, else of the nearest walkable cell (ties keep the first cell in z, x order). */
    const pieceArea = (piece: BlankRoomPiece): string | undefined => {
        const box = blankRoomPieceBox(piece);
        return pointArea((box.min[0] + box.max[0]) / 2, (box.min[2] + box.max[2]) / 2);
    };
    /** The area of the cell a room point stands over, else of the nearest walkable cell. */
    const pointArea = (x: number, z: number): string | undefined => {
        if (!cells.length) return undefined;
        // The nearest cell centre; a tie keeps the lower one.
        const nearest = (value: number) => Math.ceil((value - half) / blankRoomCellSize - 0.5) * blankRoomCellSize + half;
        const own = nearest(x),
            ownZ = nearest(z);
        const inside = Math.abs(own - x) <= half && Math.abs(ownZ - z) <= half ? spaces.areaOf(own, ownZ) : undefined;
        if (inside) return inside;
        let best = cells[0]!,
            distance = Infinity;
        for (const cell of cells) {
            const d = (cell.x - x) ** 2 + (cell.z - z) ** 2;
            if (d < distance - 1e-9) {
                distance = d;
                best = cell;
            }
        }
        return spaces.cellArea(best);
    };
    return {...spaces, pieceArea, pointArea};
}
export type BlankRoomSpaces = ReturnType<typeof blankRoomSpaces>;
