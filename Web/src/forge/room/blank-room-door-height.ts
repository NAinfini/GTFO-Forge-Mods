import {blankRoomExitPose, type BlankRoomDesign, type BlankRoomExit} from './blank-room-design.ts';
import {blankRoomColliders} from './blank-room-spaces.ts';

/** A doorway above or below its floor by less than this (metres) counts as on the floor; the original game's own doorways sit within it. */
export const doorwayGroundTolerance = 0.05;

/**
 * The floor a doorway looks onto: the highest walkable top (a box's upper face, a ramp excluded) under the point one metre inside the room
 * from the doorway, no higher than half a metre above the doorway. Null when no floor stands there. The original game puts every doorway at
 * floor level, which is what the official connectors' stairs are built against; a doorway off its floor shifts every join to a neighbour
 * by the same amount.
 */
export function doorwayGround(design: Pick<BlankRoomDesign, 'parts'>, exit: Pick<BlankRoomExit, 'position' | 'yaw' | 'pitch'>): number | null {
    const {position, outward} = blankRoomExitPose(exit),
        x = position[0] - outward[0],
        z = position[2] - outward[2];
    let top: number | null = null;
    for (const {box, surface} of blankRoomColliders(design.parts)) {
        if (surface === 'ramp' || x < box.min[0] || x > box.max[0] || z < box.min[2] || z > box.max[2] || box.max[1] > position[1] + 0.5) continue;
        if (top === null || box.max[1] > top) top = box.max[1];
    }
    return top;
}
