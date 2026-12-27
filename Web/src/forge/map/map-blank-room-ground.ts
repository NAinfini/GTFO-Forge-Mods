import {validateBlankRoomDesign, isBlankRoomResourceKey, type BlankRoomDesign} from '../room/blank-room-design.ts';
import {isRecord} from '../json.ts';
import type {GroundBox, GroundTriangle, PlacementGround} from './map-placement-ground.ts';
import {blankRoomPieceEntry, blankRoomSolidBox} from '../room/blank-room-parts.ts';
import {blankRoomCellSize, blankRoomWalkableCells} from '../room/blank-room-spaces.ts';

/** build is a projection from the locked RoomDocument, never a stored map instance override. */
export function blankRoomInstanceDesign(room: unknown): BlankRoomDesign | null {
    if (!isRecord(room) || !isBlankRoomResourceKey(room.sourcePrefab) || room.build === undefined) return null;
    validateBlankRoomDesign(room.build);
    return room.build;
}
/** Walkable cells as flat 4 m squares at their top, and every other colliding piece as its box, in game coordinates (the room's
 *  Unity-local frame, the frame every stored position uses). */
export function blankRoomPlacementGround(design: BlankRoomDesign): PlacementGround {
    const triangles: GroundTriangle[] = [],
        walls: GroundBox[] = [],
        h = blankRoomCellSize / 2;
    for (const {x, y, z} of blankRoomWalkableCells(design)) {
        triangles.push([x - h, y, z - h, x + h, y, z + h, x - h, y, z + h], [x - h, y, z - h, x + h, y, z - h, x + h, y, z + h]);
    }
    for (const piece of design.parts) {
        const entry = blankRoomPieceEntry(piece);
        if (!entry || entry.walkable) continue;
        const box = blankRoomSolidBox(piece, entry);
        if (!box) continue;
        walls.push([box.min[0], box.min[1], box.min[2], box.max[0] - box.min[0], box.max[1] - box.min[1], box.max[2] - box.min[2]]);
    }
    return {triangles, walls};
}
