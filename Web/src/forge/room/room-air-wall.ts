import type {BlankRoomPiece} from './blank-room-design.ts';

// 空气墙（M21）：原版的做法是一个只有 BoxCollider、没有渲染器也没有脚本的空物体，挡什么只由它所在的物理层决定
// （catalog/native/invisible-wall-facts.json）。房间里它是普通零件，导出时不当作原版 spawner 零件，而是写进配方的 airWalls。

/** Room recipe rows (catalog `recipe:*`); the layer each one stands on in the game is in ForgeMap `RoomRecipeAirWalls`. */
export const roomAirWallComponentIds = {all: 'recipe:air-wall', players: 'recipe:player-wall'} as const;
/** The translucent box colours: everyone vs players only. */
export const roomAirWallColors = {all: 0x4cc9f0, players: 0xf06ec8} as const;
export type RoomAirWallMode = keyof typeof roomAirWallComponentIds;

/** What an air wall blocks, or undefined for any other piece. */
export function roomAirWallMode(piece: Pick<BlankRoomPiece, 'component'>): RoomAirWallMode | undefined {
    return piece.component === roomAirWallComponentIds.all ? 'all' : piece.component === roomAirWallComponentIds.players ? 'players' : undefined;
}
