import {
    uniqueBlankRoomOpeningId,
    type BlankRoomDesign,
    type BlankRoomDoorSize,
    type BlankRoomExit,
    type BlankRoomInteriorDoor,
    type BlankRoomPiece
} from './blank-room-design.ts';
import {blankRoomAddedRotation, blankRoomPieceRenderBox, nextBlankRoomPieceNumber, type Box3} from './blank-room-parts.ts';
import {blankRoomSpaces} from './blank-room-spaces.ts';
import type {RoomComponentEntry} from './room-component-catalog.ts';

// 往空白房间里加东西：原版组件成为一件零件；目录里的门与声音边界行成为出口、区内门或声音边界。

export const roomRecipeComponentIds = {
    extraDoor: 'recipe:extra-door',
    interiorDoor: 'recipe:interior-door'
} as const;

/** Doorway rows of the catalog: they become exits or interior doors, never ordinary pieces (air walls are pieces). */
export const isRoomDoorRecipe = (id: string) => (Object.values(roomRecipeComponentIds) as string[]).includes(id);

/** `unavailable`: the catalog says the component cannot go into a blank room (its own reason key explains why). */
type RoomComponentAddReason = 'no-space' | 'unavailable';

/** Only a blank room takes new pieces: a vanilla room moves, turns, scales, deletes and restores its own parts and never opens the add dialog. */
export function roomComponentAddReason(design: BlankRoomDesign, entry: RoomComponentEntry): RoomComponentAddReason | null {
    if (!entry.addability.blank) return 'unavailable';
    if (entry.id === roomRecipeComponentIds.interiorDoor) return firstInteriorDoor(design) ? null : 'no-space';
    return null;
}

/** A new piece of `entry` at `position`: upright the way it stands in its vanilla room, its rotation y set to `yaw`, at its own size. */
export function blankRoomNewPiece(
    design: Pick<BlankRoomDesign, 'parts'>,
    entry: RoomComponentEntry,
    position: [number, number, number],
    yaw = 0,
    id = `p${nextBlankRoomPieceNumber(design.parts)}`
): BlankRoomPiece {
    return {
        id,
        component: entry.id,
        position: position.map(Math.fround) as [number, number, number],
        rotation: blankRoomAddedRotation(entry, yaw),
        scale: [1, 1, 1]
    };
}

/** The box a new piece of the component covers when added at the origin with yaw 0 (standing as in its vanilla room): its offset from
 *  the position it is placed at, since vanilla pivots sit anywhere in the model. Null when unmeasured. */
export function roomComponentAddedBox(entry: RoomComponentEntry): Box3 | null {
    return blankRoomPieceRenderBox(blankRoomNewPiece({parts: []}, entry, [0, 0, 0]), entry) ?? null;
}
/** Width, height and depth in metres of a new piece of the component as it is added; null when unmeasured. */
export function roomComponentAddedSize(entry: RoomComponentEntry): number[] | null {
    const box = roomComponentAddedBox(entry);
    return box ? box.max.map((value, axis) => value - box.min[axis]!) : null;
}

/** A new connector in the middle of the room's floor, level and facing +Z, the size of the room's first exit. The author moves and turns it like a part. */
export function newBlankRoomExit(design: BlankRoomDesign, size: BlankRoomDoorSize = design.exits[0]?.size ?? '8x4'): BlankRoomExit {
    const cells = blankRoomSpaces(design).cells,
        xs = cells.map(cell => cell.x),
        zs = cells.map(cell => cell.z);
    const centre = cells.length
        ? [(Math.min(...xs) + Math.max(...xs)) / 2, Math.max(...cells.map(cell => cell.y)), (Math.min(...zs) + Math.max(...zs)) / 2]
        : [0, 0, 0];
    return {
        id: design.exits.length ? uniqueBlankRoomOpeningId(design, 'door') : 'entrance',
        position: centre.map(Math.fround) as [number, number, number],
        yaw: 0,
        size
    };
}
/** A new upright cut through the middle of an area's floor, the first that gives the room one more area. The author moves and turns it like a part. */
function middleCut(design: BlankRoomDesign, withCut: (position: [number, number, number], rotation: [number, number, number]) => BlankRoomDesign) {
    const spaces = blankRoomSpaces(design),
        count = spaces.areas.length;
    for (const area of spaces.areas)
        for (const axis of ['z', 'x'] as const) {
            const cross = axis === 'x' ? 'z' : 'x',
                values = area.cells.map(cell => cell[axis]),
                min = Math.min(...values) - 2,
                max = Math.max(...values) + 2;
            const middle = (min + max) / 2,
                lines: number[] = [];
            for (let at = min + 4; at < max; at += 4) lines.push(at);
            lines.sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle));
            for (const at of lines) {
                const edge = area.cells.filter(cell => cell[axis] === at - 2);
                if (!edge.length) continue;
                const along = Math.round((Math.min(...edge.map(cell => cell[cross])) + Math.max(...edge.map(cell => cell[cross]))) / 8) * 4,
                    y = Math.fround(Math.min(...edge.map(cell => cell.y)));
                const position: [number, number, number] = axis === 'x' ? [at, y, along] : [along, y, at],
                    rotation: [number, number, number] = [0, axis === 'x' ? 90 : 0, 0];
                if (blankRoomSpaces(withCut(position, rotation)).areas.length > count) return {position, rotation};
            }
        }
}
/** First 4×4 interior door that divides an area's floor into two areas. */
export function firstInteriorDoor(design: BlankRoomDesign): BlankRoomInteriorDoor | undefined {
    const id = uniqueBlankRoomOpeningId(design, 'door');
    const pose = middleCut(design, (position, rotation) => ({
        ...design,
        interiorDoors: [...(design.interiorDoors ?? []), {id, position, rotation, size: '4x4'}]
    }));
    return pose && {id, ...pose, size: '4x4'};
}
