import type {BlankRoomDesign} from './blank-room-design.ts';
import {blankRoomObstacleShape, blankRoomPieceCollider, type Box3, type OrientedBox} from './blank-room-parts.ts';
import {blankRoomCellKey, blankRoomCellSize, type BlankRoomSpaces} from './blank-room-spaces.ts';

// 一间房哪里站得下人：每个 4 米采样格里按 1 米再取 16 个点，看人站在那里会不会碰到墙和摆件的碰撞盒。
// 只是按碰撞盒估的；游戏里敌人能走哪里仍由游戏自己的导航决定。

/** A standing player: the part of the body that must be free above the floor, and its radius, metres. */
const body = {from: 0.4, to: 1.8, radius: 0.35};
const perSide = 4;

/** Something solid that is not ground, by the id of the object it belongs to. */
interface Obstacle extends OrientedBox {
    id: string;
}
export interface WalkableCell {
    /** The middle of the 4 m cell on its floor. */
    at: [number, number, number];
    area: string;
    /** Square metres of the cell's 16 a player can stand on. */
    free: number;
    /** The free point nearest the middle; absent when the whole cell is taken. */
    stand?: [number, number, number];
    /** What takes the rest. */
    blockedBy: string[];
}

const boxShape = (box: Pick<Box3, 'min' | 'max'>): OrientedBox => ({
    centre: [0, 1, 2].map(axis => (box.min[axis]! + box.max[axis]!) / 2) as OrientedBox['centre'],
    axes: [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1]
    ],
    half: [0, 1, 2].map(axis => (box.max[axis]! - box.min[axis]!) / 2) as OrientedBox['half']
});
const reach = (shape: OrientedBox, axis: number) => shape.axes.reduce((sum, way, index) => sum + Math.abs(way[axis]!) * shape.half[index]!, 0);
/** Whether a player standing at (x, floor, z) touches the box: the body's axis is tried every 0.2 m, thinner than any wall lies tilted. */
function touches(shape: OrientedBox, x: number, floor: number, z: number): boolean {
    for (let y = floor + body.from; y <= floor + body.to + 1e-6; y += 0.2) {
        const offset = [x - shape.centre[0], y - shape.centre[1], z - shape.centre[2]];
        if (shape.axes.every((way, index) => Math.abs(way[0]! * offset[0]! + way[1]! * offset[1]! + way[2]! * offset[2]!) <= shape.half[index]! + body.radius))
            return true;
    }
    return false;
}

/** Every walkable cell of the room with how much of it is free. `solid`: further solid boxes (attached models), room metres. */
export function walkableCells(design: BlankRoomDesign, spaces: BlankRoomSpaces, solid: readonly ({id: string} & Pick<Box3, 'min' | 'max'>)[]): WalkableCell[] {
    const obstacles: Obstacle[] = solid.map(row => ({id: row.id, ...boxShape(row)}));
    for (const piece of design.parts) {
        const collider = blankRoomPieceCollider(piece);
        if (collider && !collider.surface) obstacles.push({id: piece.id, ...(blankRoomObstacleShape(piece) ?? boxShape(collider.box))});
    }
    const byCell = new Map<string, Obstacle[]>(),
        half = blankRoomCellSize / 2;
    for (const obstacle of obstacles) {
        const span = (axis: 0 | 2) => {
            const r = reach(obstacle, axis) + body.radius;
            return [Math.floor((obstacle.centre[axis] - r) / blankRoomCellSize), Math.floor((obstacle.centre[axis] + r) / blankRoomCellSize)] as const;
        };
        const [x0, x1] = span(0),
            [z0, z1] = span(2);
        for (let x = x0; x <= x1; x++)
            for (let z = z0; z <= z1; z++) {
                const key = blankRoomCellKey(x * blankRoomCellSize + half, z * blankRoomCellSize + half);
                byCell.set(key, [...(byCell.get(key) ?? []), obstacle]);
            }
    }
    return spaces.cells.map(cell => {
        const near = byCell.get(blankRoomCellKey(cell.x, cell.z)) ?? [],
            blockedBy = new Set<string>();
        let free = 0,
            stand: WalkableCell['stand'],
            nearest = Infinity;
        for (let i = 0; i < perSide; i++)
            for (let j = 0; j < perSide; j++) {
                const x = cell.x - half + 0.5 + i,
                    z = cell.z - half + 0.5 + j,
                    hit = near.filter(obstacle => touches(obstacle, x, cell.y, z));
                for (const obstacle of hit) blockedBy.add(obstacle.id);
                if (hit.length) continue;
                free++;
                const distance = Math.hypot(x - cell.x, z - cell.z);
                if (distance < nearest) {
                    nearest = distance;
                    stand = [x, cell.y, z];
                }
            }
        // The middle itself is free when nothing stands in the cell at all.
        if (!blockedBy.size) stand = [cell.x, cell.y, cell.z];
        return {at: [cell.x, cell.y, cell.z], area: spaces.areaOf(cell.x, cell.z)!, free, ...(stand ? {stand} : {}), blockedBy: [...blockedBy]};
    });
}

/** The room seen from above, north (-Z) up as `view_capture` shows it from the top: one character per 4 m cell, the area's letter, `#` for a
 *  cell with no room to stand and `.` where there is no floor. East is on the left: the game's frame is left-handed. */
export function walkablePlan(cells: readonly WalkableCell[]): {x: number[]; z: number[]; rows: string[]} {
    const line = (axis: 0 | 2) => {
        const values = cells.map(cell => cell.at[axis]);
        if (!values.length) return [];
        const low = Math.min(...values),
            count = (Math.max(...values) - low) / blankRoomCellSize + 1;
        return Array.from({length: count}, (_, index) => low + index * blankRoomCellSize);
    };
    const x = line(0).reverse(),
        z = line(2),
        byKey = new Map(cells.map(cell => [blankRoomCellKey(cell.at[0], cell.at[2]), cell]));
    return {
        x,
        z,
        rows: z.map(row =>
            x
                .map(column => {
                    const cell = byKey.get(blankRoomCellKey(column, row));
                    return !cell ? '.' : cell.free ? cell.area.slice('area-'.length, 'area-'.length + 1) : '#';
                })
                .join('')
        )
    };
}
