import {roomComponentById, type RoomComponentBounds, type RoomComponentEntry} from './room-component-catalog.ts';
import type {BlankRoomPiece} from './blank-room-design.ts';
import {roomAirWallMode} from './room-air-wall.ts';

// 空白房间零件的几何事实：零件引用的组件目录条目、它在房间里的包围盒、能不能站人、是不是实心。

export type Vector3 = [number, number, number];
export interface Box3 {
    min: Vector3;
    max: Vector3;
}
type Matrix3 = readonly [Vector3, Vector3, Vector3];

const radians = Math.PI / 180;
/** Unity `Quaternion.Euler(x,y,z)` as rows of R = Ry·Rx·Rz. */
export function unityRotationMatrix([x, y, z]: readonly number[]): Matrix3 {
    const [sx, cx, sy, cy, sz, cz] = [
        Math.sin(x! * radians),
        Math.cos(x! * radians),
        Math.sin(y! * radians),
        Math.cos(y! * radians),
        Math.sin(z! * radians),
        Math.cos(z! * radians)
    ];
    return [
        [cy * cz + sy * sx * sz, -cy * sz + sy * sx * cz, sy * cx],
        [cx * sz, cx * cz, -sx],
        [-sy * cz + cy * sx * sz, sy * sz + cy * sx * cz, cy * cx]
    ];
}
const apply = (m: Matrix3, v: readonly number[]): Vector3 => [
    m[0][0] * v[0]! + m[0][1] * v[1]! + m[0][2] * v[2]!,
    m[1][0] * v[0]! + m[1][1] * v[1]! + m[1][2] * v[2]!,
    m[2][0] * v[0]! + m[2][1] * v[1]! + m[2][2] * v[2]!
];

/** Room-space box of a root-local box after the piece's scale, rotation and position. */
function transformedBox(bounds: Pick<RoomComponentBounds, 'minimum' | 'maximum'>, piece: Pick<BlankRoomPiece, 'position' | 'rotation' | 'scale'>): Box3 {
    const m = unityRotationMatrix(piece.rotation),
        min: Vector3 = [Infinity, Infinity, Infinity],
        max: Vector3 = [-Infinity, -Infinity, -Infinity];
    for (let corner = 0; corner < 8; corner++) {
        const local = [0, 1, 2].map(axis => ((corner >> axis) & 1 ? bounds.maximum[axis]! : bounds.minimum[axis]!) * piece.scale[axis]!);
        const world = apply(m, local);
        for (let axis = 0; axis < 3; axis++) {
            const value = world[axis]! + piece.position[axis]!;
            min[axis] = Math.min(min[axis]!, value);
            max[axis] = Math.max(max[axis]!, value);
        }
    }
    return {min, max};
}

export function blankRoomPieceEntry(piece: Pick<BlankRoomPiece, 'component'>): RoomComponentEntry | undefined {
    return piece.component === undefined ? undefined : roomComponentById.get(piece.component);
}
const collisionBounds = (entry: RoomComponentEntry) => entry.binding?.bounds.collision ?? entry.binding?.bounds.render ?? entry.bounds;
const renderBounds = (entry: RoomComponentEntry) => entry.binding?.bounds.render ?? entry.bounds ?? entry.binding?.bounds.collision;

/** Row-major 3x4 affine matrices. */
type Affine = readonly number[];
function pieceMatrix(piece: Pick<BlankRoomPiece, 'position' | 'rotation' | 'scale'>): number[] {
    const m = unityRotationMatrix(piece.rotation);
    return [0, 1, 2].flatMap(row => [m[row][0] * piece.scale[0], m[row][1] * piece.scale[1], m[row][2] * piece.scale[2], piece.position[row]!]);
}
function multiply(a: Affine, b: Affine): number[] {
    return [0, 1, 2].flatMap(row =>
        [0, 1, 2, 3].map(
            column => a[row * 4]! * b[column]! + a[row * 4 + 1]! * b[4 + column]! + a[row * 4 + 2]! * b[8 + column]! + (column === 3 ? a[row * 4 + 3]! : 0)
        )
    );
}
function invert(m: Affine): number[] | undefined {
    const [a, b, c, , d, e, f, , g, h, i] = m as number[];
    const det = a! * (e! * i! - f! * h!) - b! * (d! * i! - f! * g!) + c! * (d! * h! - e! * g!);
    if (!Number.isFinite(det) || Math.abs(det) < 1e-12) return undefined;
    const r = [
        (e! * i! - f! * h!) / det,
        (c! * h! - b! * i!) / det,
        (b! * f! - c! * e!) / det,
        (f! * g! - d! * i!) / det,
        (a! * i! - c! * g!) / det,
        (c! * d! - a! * f!) / det,
        (d! * h! - e! * g!) / det,
        (b! * g! - a! * h!) / det,
        (a! * e! - b! * d!) / det
    ];
    const t = [m[3]!, m[7]!, m[11]!];
    return [0, 1, 2].flatMap(row => [
        r[row * 3]!,
        r[row * 3 + 1]!,
        r[row * 3 + 2]!,
        -(r[row * 3]! * t[0]! + r[row * 3 + 1]! * t[1]! + r[row * 3 + 2]! * t[2]!)
    ]);
}
function matrixBox(bounds: Pick<RoomComponentBounds, 'minimum' | 'maximum'>, m: Affine): Box3 {
    const min: Vector3 = [Infinity, Infinity, Infinity],
        max: Vector3 = [-Infinity, -Infinity, -Infinity];
    for (let corner = 0; corner < 8; corner++) {
        const local = [0, 1, 2].map(axis => ((corner >> axis) & 1 ? bounds.maximum[axis]! : bounds.minimum[axis]!));
        for (let axis = 0; axis < 3; axis++) {
            const value = m[axis * 4]! * local[0]! + m[axis * 4 + 1]! * local[1]! + m[axis * 4 + 2]! * local[2]! + m[axis * 4 + 3]!;
            min[axis] = Math.min(min[axis]!, value);
            max[axis] = Math.max(max[axis]!, value);
        }
    }
    return {min, max};
}
/** A part whose vanilla node is the component's mesh itself (`piece.geometry`, a baked renderer): it draws only that mesh, in its
 *  own frame, so it is measured by the mesh's own bounds; `turn` takes the component's own directions (its spawn frame) to the room. */
function ownMesh(piece: BlankRoomPiece, entry: RoomComponentEntry): {box: Box3; matrix: number[]; turn: Matrix3; local: Matrix3} | undefined {
    if (!piece.geometry || !entry.meshBounds) return undefined;
    const matrix = multiply(pieceMatrix(piece), piece.geometry),
        spawn = entry.geometry && invert(entry.geometry),
        frame = spawn ? multiply(matrix, spawn) : matrix,
        inner = spawn ? multiply(piece.geometry, spawn) : piece.geometry;
    const linear = (m: Affine) => [0, 1, 2].map(row => [m[row * 4]!, m[row * 4 + 1]!, m[row * 4 + 2]!]) as unknown as Matrix3;
    return {box: matrixBox(entry.meshBounds, matrix), matrix, turn: linear(frame), local: linear(inner)};
}
/** The box, in the piece's own frame, of the mesh a part whose vanilla node is that mesh draws; undefined for every other part. */
export function blankRoomOwnMeshBox(piece: BlankRoomPiece, entry: RoomComponentEntry | undefined): Box3 | undefined {
    return piece.geometry && entry?.meshBounds ? matrixBox(entry.meshBounds, piece.geometry) : undefined;
}
const unit = (v: Vector3): Vector3 => {
    const length = Math.hypot(...v) || 1;
    return [v[0] / length, v[1] / length, v[2] / length];
};

const packedBox = (box: readonly number[]) => ({
    minimum: [box[0]!, box[1]!, box[2]!] as [number, number, number],
    maximum: [box[3]!, box[4]!, box[5]!] as [number, number, number]
});
/** Room-space render box; undefined when the catalog measures nothing for this piece (an effect, an unknown object). */
export function blankRoomPieceRenderBox(piece: BlankRoomPiece, entry = blankRoomPieceEntry(piece)): Box3 | undefined {
    if (piece.measured?.render) return transformedBox(packedBox(piece.measured.render), piece);
    const own = entry && ownMesh(piece, entry);
    if (own) return own.box;
    const bounds = entry && renderBounds(entry);
    return bounds ? transformedBox(bounds, piece) : undefined;
}
/** Room-space render box, or a 0.5 m marker box when the catalog has no bounds for this piece. */
export function blankRoomPieceBox(piece: BlankRoomPiece, entry = blankRoomPieceEntry(piece)): Box3 {
    const box = blankRoomPieceRenderBox(piece, entry);
    if (box) return box;
    const [x, y, z] = piece.position;
    return {min: [x - 0.25, y, z - 0.25], max: [x + 0.25, y + 0.5, z + 0.25]};
}
const hasCollision = (entry: RoomComponentEntry) => entry.tagIds.includes('collision:has');
/** Room-space collision box, if the component collides. */
export function blankRoomSolidBox(piece: BlankRoomPiece, entry = blankRoomPieceEntry(piece)): Box3 | undefined {
    if (piece.measured) return piece.measured.collision ? transformedBox(packedBox(piece.measured.collision), piece) : undefined;
    if (!entry || !hasCollision(entry)) return undefined;
    const own = ownMesh(piece, entry);
    if (own) return own.box;
    const bounds = collisionBounds(entry);
    return bounds ? transformedBox(bounds, piece) : undefined;
}

/** The root-local axis that points up in the component's own vanilla room; its walking surface faces that way. */
function naturalUp(entry: RoomComponentEntry): Vector3 {
    const m = unityRotationMatrix(entry.binding?.natural.rotation ?? [0, 0, 0]);
    let best: Vector3 = [0, 1, 0],
        score = -Infinity;
    for (const axis of [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
        [-1, 0, 0],
        [0, -1, 0],
        [0, 0, -1]
    ] as Vector3[]) {
        const up = apply(m, axis)[1];
        if (up > score) {
            score = up;
            best = axis;
        }
    }
    return best;
}
/** Collision box and top height of a walkable piece standing upright; undefined for everything else (a floor tile turned into
 *  a ceiling faces down and is not ground). */
/** Whether the piece stands the way its component stands in its vanilla room (its walking side up). */
const upright = (piece: BlankRoomPiece, entry: RoomComponentEntry | undefined) => pieceUp(piece, entry)[1] >= 0.5;
/** The room direction the piece turns one of its component's own directions to. */
function pieceDirection(piece: BlankRoomPiece, entry: RoomComponentEntry, local: Vector3): Vector3 {
    const own = ownMesh(piece, entry);
    return own ? unit(apply(own.turn, local)) : apply(unityRotationMatrix(piece.rotation), local);
}
/** The room direction the component's walking side faces in this piece. */
function pieceUp(piece: BlankRoomPiece, entry: RoomComponentEntry | undefined): Vector3 {
    if (piece.measured?.up) return apply(unityRotationMatrix(piece.rotation), piece.measured.up);
    return entry ? pieceDirection(piece, entry, naturalUp(entry)) : [0, -1, 0];
}
type Shell = 'floor' | 'ceiling' | 'wall';
/** The shell use the catalog read from the component's vanilla pose (Tools/Forge/build-room-component-catalog.ts, posedShell). */
function catalogShell(entry: RoomComponentEntry | undefined): Shell | undefined {
    const tags = entry?.tagIds ?? [];
    if (tags.includes('use:wall')) return 'wall';
    if (tags.includes('use:ceiling')) return 'ceiling';
    return tags.includes('use:floor') || tags.includes('use:platform') || entry?.walkable ? 'floor' : undefined;
}
/** The component's own direction its shell surface faces as its vanilla spawner stands it: up for a floor, down for a ceiling; for a
 *  wall its drawn side, or when it is drawn from both sides its thinnest side among those lying level. */
function naturalFacing(entry: RoomComponentEntry, shell: Shell): Vector3 {
    const up = naturalUp(entry);
    if (shell !== 'wall') return shell === 'floor' ? up : [-up[0], -up[1], -up[2]];
    if (entry.front) return entry.front;
    const bounds = entry.source.kind === 'native' ? entry.bounds : renderBounds(entry),
        m = unityRotationMatrix(entry.binding?.natural.rotation ?? [0, 0, 0]);
    let facing: Vector3 = [0, 0, 1],
        thinnest = Infinity;
    for (const axis of [0, 1, 2]) {
        const direction: Vector3 = [0, 0, 0];
        direction[axis] = 1;
        const side = bounds ? bounds.maximum[axis]! - bounds.minimum[axis]! : 1;
        if (Math.abs(apply(m, direction)[1]) < 0.5 && side < thinnest) [facing, thinnest] = [direction, side];
    }
    return facing;
}
/** The room direction a shell piece's surface faces, and its shell in the catalog's vanilla pose. */
function pieceFacing(piece: BlankRoomPiece, entry: RoomComponentEntry | undefined): {facing: Vector3; shell: Shell} | undefined {
    const shell = catalogShell(entry);
    if (!shell) return undefined;
    return {shell, facing: piece.measured?.up ? pieceUp(piece, entry) : pieceDirection(piece, entry!, naturalFacing(entry!, shell))};
}
/** The room direction a shell piece's surface faces (floor up, ceiling down, a wall its drawn side) and its shell; undefined for other parts. */
export const blankRoomPieceFacing = (piece: BlankRoomPiece, entry = blankRoomPieceEntry(piece)) => pieceFacing(piece, entry);
/** What a shell piece is where it stands: facing sideways a wall, up a floor, down a ceiling (a wall drawn from both sides lying level is a floor). */
function standingShell(piece: BlankRoomPiece, entry: RoomComponentEntry | undefined): Shell | undefined {
    const read = pieceFacing(piece, entry);
    if (!read) return undefined;
    if (Math.abs(read.facing[1]) < 0.5) return 'wall';
    return read.facing[1] > 0 || (read.shell === 'wall' && !entry?.front) ? 'floor' : 'ceiling';
}
type Matrix = readonly (readonly number[])[];
const product = (a: Matrix, b: Matrix) =>
    [0, 1, 2].map(row =>
        [0, 1, 2].map(column => a[row]![0]! * b[0]![column]! + a[row]![1]! * b[1]![column]! + a[row]![2]! * b[2]![column]!)
    ) as unknown as Matrix3;
const transpose = (m: Matrix) => [0, 1, 2].map(row => [0, 1, 2].map(column => m[column]![row]!)) as unknown as Matrix3;
/** The pose a new piece of a component is added in ({@link blankRoomNewPiece}): its vanilla spawner's tilt, turned to the heading `yaw`:
 *  the piece's own rotation y (what room.movePart and the property bar call y), not an offset from the spawner's heading. */
export function blankRoomAddedRotation(entry: RoomComponentEntry, yaw = 0): Vector3 {
    const natural = entry.binding?.natural.rotation ?? [0, 0, 0];
    return [Math.fround(natural[0]), Math.fround(((yaw % 360) + 360) % 360), Math.fround(natural[2])];
}
/**
 * The rotation a replacement component takes in `piece`'s place: it stands relative to the pose it is added in as the piece stood relative to
 * its own; a replacement of the same kind then turns to face exactly where the piece faced. A floor stays a floor (a floor tile turned into
 * a ceiling is replaced by a ceiling facing down) and a wall stays upright facing the same side, whatever axis each mesh was authored along.
 */
function replacedRotation(piece: BlankRoomPiece, entry: RoomComponentEntry | undefined, next: RoomComponentEntry): Vector3 {
    if (!entry) return piece.rotation;
    const own = ownMesh(piece, entry),
        // The piece's turn of its component's own frame, without its scale.
        turn = own ? transpose(transpose(own.turn).map(column => unit(column as Vector3))) : unityRotationMatrix(piece.rotation);
    let rotation = product(product(turn, transpose(unityRotationMatrix(blankRoomAddedRotation(entry)))), unityRotationMatrix(blankRoomAddedRotation(next)));
    const was = pieceFacing(piece, entry),
        shell = catalogShell(next);
    // A replacement of the same kind turns, the shortest way, to face exactly where the piece faced.
    if (was && shell && shell === standingShell(piece, entry))
        rotation = product(turnBetween(apply(rotation, naturalFacing(next, shell)), was.facing), rotation);
    return unityEulerOf(rotation);
}
/**
 * The pose a replacement component takes in `piece`'s place: turned as {@link replacedRotation} says, and moved so it fills the piece's
 * place, centred where the piece stood and on the same base. Components keep their pivot in different spots (one wall panel hangs down
 * from a corner), so keeping the bare position could put the replacement beside the piece or below the floor.
 */
export function blankRoomReplacedPose(
    piece: BlankRoomPiece,
    entry: RoomComponentEntry | undefined,
    next: RoomComponentEntry
): {rotation: Vector3; position: Vector3} {
    const rotation = replacedRotation(piece, entry, next);
    const {node: _node, geometry: _geometry, moreMeshes: _more, measured: _measured, ...rest} = piece;
    const was = blankRoomPieceRenderBox(piece, entry),
        now = blankRoomPieceRenderBox({...rest, component: next.id, rotation}, next);
    if (!was || !now) return {rotation, position: piece.position};
    const centre = (box: Box3, axis: number) => (box.min[axis]! + box.max[axis]!) / 2;
    const shift = [centre(was, 0) - centre(now, 0), was.min[1]! - now.min[1]!, centre(was, 2) - centre(now, 2)];
    return {rotation, position: piece.position.map((value, axis) => Math.fround(value + shift[axis]!)) as Vector3};
}
/** The shortest rotation taking unit direction `from` onto `to`; opposite directions turn half round about a level axis (about the upright for a wall). */
function turnBetween(from: Vector3, to: Vector3): Matrix3 {
    const [a, b] = [unit(from), unit(to)],
        c = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    if (c > 1 - 1e-6) return unityRotationMatrix([0, 0, 0]);
    if (c < -1 + 1e-6) {
        const n = Math.abs(a[1]) > 0.7 ? [1, 0, 0] : [0, 1, 0];
        return [0, 1, 2].map(row => [0, 1, 2].map(column => 2 * n[row]! * n[column]! - (row === column ? 1 : 0))) as unknown as Matrix3;
    }
    const v = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
        k = [
            [0, -v[2]!, v[1]!],
            [v[2]!, 0, -v[0]!],
            [-v[1]!, v[0]!, 0]
        ],
        k2 = product(k, k);
    return [0, 1, 2].map(row => [0, 1, 2].map(column => (row === column ? 1 : 0) + k[row]![column]! + k2[row]![column]! / (1 + c))) as unknown as Matrix3;
}
export function blankRoomGroundBox(piece: BlankRoomPiece, entry = blankRoomPieceEntry(piece)): Box3 | undefined {
    if (piece.measured) return piece.measured.up && upright(piece, entry) ? blankRoomSolidBox(piece, entry) : undefined;
    // Render bounds cannot prove that a downward navigation probe will hit a floor.
    if (!entry?.walkable || !entry.binding?.bounds.collision || !upright(piece, entry)) return undefined;
    return blankRoomSolidBox(piece, entry);
}

/**
 * The piece as the space checks read it: its collision box, and its walkable surface when it is upright ground — a ramp for stairs and
 * for ground tilted off level, else a flat top. Undefined when the component does not collide.
 */
export function blankRoomPieceCollider(piece: BlankRoomPiece, entry = blankRoomPieceEntry(piece)): {box: Box3; surface?: 'flat' | 'ramp'} | undefined {
    const box = blankRoomSolidBox(piece, entry);
    if (!box) return undefined;
    if (!blankRoomGroundBox(piece, entry)) return {box};
    const level = pieceUp(piece, entry)[1] >= Math.cos(radians);
    return {box, surface: entry?.tagIds.includes('use:stairs') || !level ? 'ramp' : 'flat'};
}
/** A collision box with the piece's own rotation kept: its world-axis box (`Box3`) of a turned thin wall is a fat diagonal square, this is the wall. */
export interface OrientedBox {
    centre: Vector3;
    axes: readonly [readonly number[], readonly number[], readonly number[]];
    half: Vector3;
}
function matrixOrientedBox(bounds: Pick<RoomComponentBounds, 'minimum' | 'maximum'>, m: Affine): OrientedBox {
    const columns = [0, 1, 2].map(axis => [m[axis]!, m[4 + axis]!, m[8 + axis]!] as Vector3),
        mid = [0, 1, 2].map(axis => (bounds.minimum[axis]! + bounds.maximum[axis]!) / 2);
    return {
        centre: [0, 1, 2].map(row => m[row * 4]! * mid[0]! + m[row * 4 + 1]! * mid[1]! + m[row * 4 + 2]! * mid[2]! + m[row * 4 + 3]!) as Vector3,
        axes: columns.map(unit) as [Vector3, Vector3, Vector3],
        half: [0, 1, 2].map(axis => (Math.hypot(...columns[axis]!) * (bounds.maximum[axis]! - bounds.minimum[axis]!)) / 2) as Vector3
    };
}
/** The piece's render (or collision) box with its own rotation kept. */
function pieceOrientedBox(piece: BlankRoomPiece, entry: RoomComponentEntry, bounds: Pick<RoomComponentBounds, 'minimum' | 'maximum'>): OrientedBox {
    const own = ownMesh(piece, entry);
    return own ? matrixOrientedBox(entry.meshBounds!, own.matrix) : orientedBox(bounds, piece);
}
/** The collision box of a piece that is not ground (a wall or a prop), with the piece's own rotation kept. */
export function blankRoomObstacleShape(piece: BlankRoomPiece, entry = blankRoomPieceEntry(piece)): OrientedBox | undefined {
    const collider = blankRoomPieceCollider(piece, entry);
    if (!collider || collider.surface || !entry) return undefined;
    const bounds = collisionBounds(entry);
    return bounds ? pieceOrientedBox(piece, entry, bounds) : undefined;
}
function orientedBox(bounds: Pick<RoomComponentBounds, 'minimum' | 'maximum'>, piece: Pick<BlankRoomPiece, 'position' | 'rotation' | 'scale'>): OrientedBox {
    const m = unityRotationMatrix(piece.rotation),
        mid = [0, 1, 2].map(axis => ((bounds.minimum[axis]! + bounds.maximum[axis]!) / 2) * piece.scale[axis]!),
        offset = apply(m, mid);
    return {
        centre: [offset[0] + piece.position[0], offset[1] + piece.position[1], offset[2] + piece.position[2]],
        axes: [
            [m[0][0], m[1][0], m[2][0]],
            [m[0][1], m[1][1], m[2][1]],
            [m[0][2], m[1][2], m[2][2]]
        ],
        half: [0, 1, 2].map(axis => (Math.abs(piece.scale[axis]!) * (bounds.maximum[axis]! - bounds.minimum[axis]!)) / 2) as Vector3
    };
}
/** The way the drawn side of a one-sided piece faces, in the room's frame; undefined for a piece drawn from both sides. */
export function blankRoomPieceFront(piece: BlankRoomPiece, entry = blankRoomPieceEntry(piece)): Vector3 | undefined {
    const front = entry?.front;
    if (!front) return undefined;
    const own = ownMesh(piece, entry!);
    return own
        ? unit(apply(own.turn, front))
        : apply(
              unityRotationMatrix(piece.rotation),
              front.map((value, axis) => value * Math.sign(piece.scale[axis]!))
          );
}
/** The drawn side of a one-sided piece in the piece's own frame, so the piece's transform takes it to the room: the component's
 *  front, or for a part that is its mesh itself, that front taken through the mesh's own matrix. */
export function blankRoomPieceLocalFront(piece: BlankRoomPiece, entry = blankRoomPieceEntry(piece)): Vector3 | undefined {
    const front = entry?.front,
        own = front && ownMesh(piece, entry!);
    return own ? apply(own.local, front) : front && [front[0], front[1], front[2]];
}
/** Unity Euler degrees (Ry·Rx·Rz) of a rotation matrix, without negative zero. */
export function unityEulerOf(m: Matrix3): Vector3 {
    const clean = (value: number) => {
        const degrees = Math.round((value / radians) * 1e4) / 1e4;
        return degrees === 0 ? 0 : degrees;
    };
    const x = Math.asin(Math.max(-1, Math.min(1, -m[1][2])));
    return Math.abs(m[1][2]) < 0.99999
        ? [clean(x), clean(Math.atan2(m[0][2], m[2][2])), clean(Math.atan2(m[1][0], m[1][1]))]
        : [clean(x), clean(Math.atan2(-m[2][0], m[0][0])), 0];
}
/** The piece turned half round about a level axis through the middle of its box, so it faces the other way and keeps its place:
 *  about the upright when it faces sideways (a wall), about the room's x axis when it faces up or down (a floor or ceiling). */
export function blankRoomFlippedPiece(piece: BlankRoomPiece): BlankRoomPiece {
    const box = blankRoomPieceBox(piece),
        centre = [0, 1, 2].map(axis => box.min[axis]! + box.max[axis]!),
        front = blankRoomPieceFront(piece);
    if (!front || Math.abs(front[1]) < 0.7)
        return {
            ...piece,
            position: [Math.fround(centre[0]! - piece.position[0]), piece.position[1], Math.fround(centre[2]! - piece.position[2])],
            rotation: [piece.rotation[0], (piece.rotation[1] + 180) % 360, piece.rotation[2]]
        };
    const m = unityRotationMatrix(piece.rotation);
    return {
        ...piece,
        position: [piece.position[0], Math.fround(centre[1]! - piece.position[1]), Math.fround(centre[2]! - piece.position[2])],
        rotation: unityEulerOf([m[0], [-m[1][0], -m[1][1], -m[1][2]], [-m[2][0], -m[2][1], -m[2][2]]])
    };
}

/** Catalog use group a piece belongs to in the structure list and in "select the same kind". */
export const blankRoomPieceKinds = [
    'floor',
    'wall',
    'ceiling',
    'stairs',
    'light',
    'door',
    'airWall',
    'playerWall',
    'decal',
    'effect',
    'spawn',
    'occluder',
    'other'
] as const;
export type BlankRoomPieceKind = (typeof blankRoomPieceKinds)[number];
/** Kinds that are not room structure: placing them never snaps to the build grid. */
export const blankRoomDetailKinds: ReadonlySet<BlankRoomPieceKind> = new Set(['light', 'decal', 'effect', 'spawn', 'occluder', 'other']);
const nodeName = (piece: BlankRoomPiece) => piece.node?.path.split('/').pop() ?? '';
export function blankRoomPieceKind(piece: BlankRoomPiece, entry = blankRoomPieceEntry(piece)): BlankRoomPieceKind {
    const air = roomAirWallMode(piece);
    if (air) return air === 'all' ? 'airWall' : 'playerWall';
    // Vanilla nodes the catalog has no component for: the player spawn points and the sky occlusion volume of the copied room.
    if (!entry && /^LG_PlayerSpawn/i.test(nodeName(piece))) return 'spawn';
    if (!entry && /^SkyOcclusionVolume/i.test(nodeName(piece))) return 'occluder';
    const tags = entry?.tagIds ?? [];
    if (tags.includes('use:stairs')) return 'stairs';
    if (tags.includes('use:light')) return 'light';
    if (tags.includes('use:door')) return 'door';
    // A floor tile turned upside down is a ceiling, stood on its edge a wall.
    return standingShell(piece, entry) ?? roomEffectKind(entry?.nativeName) ?? 'other';
}
/** Projected decals and particle effects carry no use tag and the game draws no mesh for them; their prefab names say what they are
 *  (infested_blood_decal_01, FXC_Elevator_Rain_1). The one rule for the part list, the viewport marker and the add dialog. */
export function roomEffectKind(nativeName: string | undefined): 'decal' | 'effect' | undefined {
    if (!nativeName) return undefined;
    if (/decal/i.test(nativeName)) return 'decal';
    return /^FXC?_/i.test(nativeName) ? 'effect' : undefined;
}

/** Next unused `p<n>` id. */
export function nextBlankRoomPieceNumber(parts: readonly Pick<BlankRoomPiece, 'id'>[]): number {
    let next = 1;
    for (const part of parts) {
        const match = /^p(\d+)$/.exec(part.id);
        if (match) next = Math.max(next, Number(match[1]) + 1);
    }
    return next;
}
/** Highest top of every piece, at least one door height, unrounded: what is actually solid (whether a room above is blocked). */
export function blankRoomPieceTop(parts: readonly BlankRoomPiece[]): number {
    let top = 4;
    for (const piece of parts) top = Math.max(top, blankRoomPieceBox(piece).max[1]);
    return top;
}
/** `blankRoomPieceTop` rounded up to whole metres; the room box the map and the editor frame. */
export function blankRoomTop(parts: readonly BlankRoomPiece[]): number {
    return Math.ceil(blankRoomPieceTop(parts) - 1e-6);
}
