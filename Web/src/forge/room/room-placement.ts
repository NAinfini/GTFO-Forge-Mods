import type {BlankRoomDesign} from './blank-room-design.ts';
import {blankRoomCellSize, blankRoomSpaces, type BlankRoomSpaces} from './blank-room-spaces.ts';
import {blankRoomSolidBox} from './blank-room-parts.ts';
import {readRoomPlacementMarkers, spawnPointDefaultName, type RoomPlacementCategory, type RoomPlacementMarker} from './room-placement-markers.ts';

// 摆放位的放置与编辑：界面（点放、检查器）和房间命令（room.addMarker / room.setMarker）共用这一份。
// 区域取所在的可走地面，朝向背对最近的墙，都不让作者选。

/** 「刷怪点」是事件位置的现成预设：只是默认名为 spawn 的事件，放下后可改名；警报按名字在同名点之间刷。 */
export type RoomPlacementPick = RoomPlacementCategory | 'spawn';
/** The name a new event location gets (both languages show it as "event"). */
export const roomEventDefaultName = 'event';

/** The room has no walkable floor to stand a marker on. */
export class RoomPlacementError extends Error {
    constructor() {
        super('The room has no walkable floor yet: lay a segment first');
        this.name = 'RoomPlacementError';
    }
}

/** An explicit category change keeps the pose and identity; only events carry a name. */
export function roomPlacementWithCategory(marker: RoomPlacementMarker, category: RoomPlacementCategory, eventName: string): RoomPlacementMarker {
    const {category: previous, key, ...pose} = marker as RoomPlacementMarker & {key?: string};
    return readRoomPlacementMarkers([{...pose, category, ...(category === 'event' ? {key: previous === 'event' ? key : eventName} : {})}])[0]!;
}

export function updateRoomPlacementMarker(design: BlankRoomDesign, marker: RoomPlacementMarker): BlankRoomDesign {
    if (!design.markers?.some(row => row.id === marker.id)) throw Error('Room placement point no longer exists');
    return {...design, markers: readRoomPlacementMarkers(design.markers.map(row => (row.id === marker.id ? marker : row)))};
}

/** The 4 m cell centre holding `value` along an axis. */
const cellCentre = (value: number) => Math.floor(value / blankRoomCellSize) * blankRoomCellSize + blankRoomCellSize / 2;
const directions: readonly (readonly [number, number, number])[] = [
    [1, 0, 90],
    [-1, 0, 270],
    [0, 1, 0],
    [0, -1, 180]
];

/** 这一点所在的那块可走地面；不在任何一块上时取最近的那块。 */
function areaAt(spaces: BlankRoomSpaces, x: number, z: number): string | undefined {
    let area = spaces.areaOf(cellCentre(x), cellCentre(z));
    if (!area) {
        let best = Infinity;
        for (const row of spaces.areas)
            for (const cell of row.cells) {
                const distance = Math.hypot(cell.x - x, cell.z - z);
                if (distance < best) {
                    best = distance;
                    area = row.id;
                }
            }
    }
    return area;
}

/** 摆放位的区跟着房间走：拆墙、加区内门、挪地面之后，每个点重新取它所在的那块地面（没有地面时保持原样，由房检报出）。 */
export function withMarkerAreas(design: BlankRoomDesign, spaces: BlankRoomSpaces = blankRoomSpaces(design)): BlankRoomDesign {
    if (!design.markers?.length || !spaces.areas.length) return design;
    let changed = false;
    const markers = design.markers.map(marker => {
        const area = areaAt(spaces, marker.position[0], marker.position[2]);
        if (!area || area === marker.area) return marker;
        changed = true;
        return {...marker, area};
    });
    return changed ? {...design, markers} : design;
}

/** 小件、大件物品可以放在台面上：落点正下方、不高于落点半米的实心件顶面里最高的那个，比地面高时取它。 */
function surfaceTop(design: BlankRoomDesign, position: readonly number[], floor: number): number {
    let top = floor;
    for (const piece of design.parts) {
        const box = blankRoomSolidBox(piece);
        if (!box || box.max[1] <= top || box.max[1] > position[1]! + 0.5) continue;
        if (position[0]! >= box.min[0] && position[0]! <= box.max[0] && position[2]! >= box.min[2] && position[2]! <= box.max[2]) top = box.max[1];
    }
    return top;
}

/** 这个点落在哪块可走地面上（不在任何一块上时取最近的那块），朝向背对最近的那面墙（没有地面时朝 +Z）。
 *  小件、大件物品放在实心件上方时落到它的顶面。 */
export function placementPose(
    design: BlankRoomDesign,
    position: readonly number[],
    category?: RoomPlacementPick
): {area: string; yaw: number; y: number} | null {
    const spaces = blankRoomSpaces(design);
    if (!spaces.areas.length) return null;
    const x = position[0]!,
        z = position[2]!,
        cx = cellCentre(x),
        cz = cellCentre(z);
    const area = areaAt(spaces, x, z);
    // 沿四个方向数到这块地面的边：最短的那一边就是最近的墙，朝向背对它。
    let yaw = 0,
        nearest = Infinity;
    for (const [dx, dz, away] of directions) {
        let steps = 0;
        while (steps < 272 && spaces.areaOf(cx + dx * blankRoomCellSize * (steps + 1), cz + dz * blankRoomCellSize * (steps + 1)) === area) steps++;
        const inside = dx
            ? dx > 0
                ? cx + blankRoomCellSize / 2 - x
                : x - (cx - blankRoomCellSize / 2)
            : dz > 0
              ? cz + blankRoomCellSize / 2 - z
              : z - (cz - blankRoomCellSize / 2);
        const distance = steps * blankRoomCellSize + inside;
        if (distance < nearest - 1e-6) {
            nearest = distance;
            yaw = (away + 180) % 360;
        }
    }
    // 点在房顶或墙头上时落到下面那层地面：取这一格里不高于落点的最高一层地面。
    const floors = spaces.areas
        .flatMap(row => row.cells)
        .filter(cell => cell.x === cx && cell.z === cz && cell.y <= position[1]! + 0.5)
        .map(cell => cell.y);
    const floor = floors.length ? Math.max(...floors) : position[1]!;
    return {area: area!, yaw, y: category === 'small-item' || category === 'big-item' ? surfaceTop(design, position, floor) : floor};
}

/** 放下一个新摆放位：区域与朝向自动推出（`turn` 在自动朝向上再转的度数）；返回新设计与它的编号。 */
export function placeMarker(
    design: BlankRoomDesign,
    pick: RoomPlacementPick,
    position: readonly number[],
    turn: number
): {design: BlankRoomDesign; id: string} {
    const pose = placementPose(design, position, pick);
    if (!pose) throw new RoomPlacementError();
    const ids = new Set([...design.parts, ...design.exits, ...(design.interiorDoors ?? []), ...(design.markers ?? [])].map(row => row.id));
    let number = 1;
    while (ids.has('point-' + number)) number++;
    const id = 'point-' + number;
    const marker = roomPlacementWithCategory(
        {
            id,
            category: 'terminal',
            area: pose.area,
            position: [Math.fround(position[0]!), Math.fround(pose.y), Math.fround(position[2]!)],
            yaw: (((pose.yaw + turn) % 360) + 360) % 360
        },
        pick === 'spawn' ? 'event' : pick,
        pick === 'spawn' ? spawnPointDefaultName : roomEventDefaultName
    );
    return {design: {...design, markers: [...(design.markers ?? []), marker]}, id};
}
