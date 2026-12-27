import {nativeSingleMax} from '../native-single.ts';
import {isFiniteNumber} from '../json.ts';
/** A room point in game coordinates (prefab-root Unity local metres, yaw in Unity degrees), like fixed items and dimension landings. */
export interface MapRoomPoint {
    roomId: string;
    position: [number, number, number];
    yaw: number;
}

/** The game reads these values as finite Singles; author values are never clamped. */
export const finiteSingle = (value: unknown): value is number => isFiniteNumber(value) && Math.abs(value) <= nativeSingleMax;
