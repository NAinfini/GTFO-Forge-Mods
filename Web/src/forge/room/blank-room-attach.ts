import {Vector3} from 'three';
import {unityEulerDegrees, unityTurn} from '../rotation.ts';
import type {BlankRoomDesign, BlankRoomPiece} from './blank-room-design.ts';
import {roomAirWallMode} from './room-air-wall.ts';

// 零件挂在零件上（效果挂在灯上，灯挂在墙上）：挂载只记在子件的 `host`，零件始终存房间坐标，所以导出的清单仍是平的；
// 宿主动、转时，挂在它身上的零件（含再往下挂的）整体跟着走。缩放不传给子件：把灯放大不该把挂在上面的粒子特效也放大。

type Design = Pick<BlankRoomDesign, 'parts'>;
type Pose = Pick<BlankRoomPiece, 'position' | 'rotation'>;
const clean = (value: number, step: number) => {
    const rounded = Math.round(value * step) / step;
    return rounded === 0 ? 0 : rounded;
};

/** Every piece hanging on `id`, directly or through other pieces, nearest first. */
export function blankRoomAttachedPieces(design: Design, id: string): string[] {
    const below = new Map<string, string[]>();
    for (const piece of design.parts) if (piece.host) below.set(piece.host, [...(below.get(piece.host) ?? []), piece.id]);
    const found: string[] = [];
    for (let at = 0, queue = [id]; at < queue.length; at++)
        for (const child of below.get(queue[at]!) ?? []) {
            if (child !== id && !found.includes(child)) {
                found.push(child);
                queue.push(child);
            }
        }
    return found;
}

/** Why `ids` cannot hang on `host`, or null. An air wall is not a part of the game room, so nothing hangs on it or as one. */
export function blankRoomAttachProblem(design: Design, ids: readonly string[], host: string): string | null {
    const byId = new Map(design.parts.map(piece => [piece.id, piece]));
    if (!byId.has(host)) return 'host-missing';
    if (roomAirWallMode(byId.get(host)!)) return 'air-wall';
    for (const id of ids) {
        const piece = byId.get(id);
        if (!piece) return 'piece-missing';
        if (roomAirWallMode(piece)) return 'air-wall';
        if (id === host || blankRoomAttachedPieces(design, id).includes(host)) return 'ring';
    }
    return null;
}

/** The design with `ids` hung on `host`, or taken off whatever they hang on when `host` is undefined. Poses do not change. */
export function attachBlankRoomPieces(design: BlankRoomDesign, ids: ReadonlySet<string>, host: string | undefined): BlankRoomDesign {
    return {
        ...design,
        parts: design.parts.map(piece => {
            if (!ids.has(piece.id)) return piece;
            if (host === undefined) {
                const {host: _taken, ...rest} = piece;
                return rest;
            }
            return {...piece, host};
        })
    };
}

/** Moves what hangs on `id` along with it: `before` and `after` are the host's pose around the change. The pieces are changed in place. */
export function followBlankRoomHost(design: Design, id: string, before: Pose, after: Pose): void {
    const followers = blankRoomAttachedPieces(design, id);
    if (!followers.length) return;
    const turn = unityTurn(after.rotation).multiply(unityTurn(before.rotation).invert()),
        origin = new Vector3(...before.position),
        target = new Vector3(...after.position);
    const byId = new Map(design.parts.map(piece => [piece.id, piece])),
        turned = Math.abs(turn.w) < 1 - 1e-9;
    for (const follower of followers) {
        const piece = byId.get(follower)!;
        const position = new Vector3(...piece.position).sub(origin).applyQuaternion(turn).add(target);
        piece.position = [Math.fround(clean(position.x, 1e5)), Math.fround(clean(position.y, 1e5)), Math.fround(clean(position.z, 1e5))];
        if (!turned) continue;
        piece.rotation = unityEulerDegrees(turn.clone().multiply(unityTurn(piece.rotation)).toArray()).map(Math.fround) as [number, number, number];
    }
}
