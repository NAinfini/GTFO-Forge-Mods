import type {BlankRoomDesign, BlankRoomPiece} from '../../forge/room/blank-room-design.ts';
import {blankRoomDetailKinds, blankRoomPieceEntry, blankRoomPieceKind} from '../../forge/room/blank-room-parts.ts';
import type {ResourceTransform} from '../../forge/resource-contracts.ts';
import {unityEulerDegrees} from '../../forge/rotation.ts';

// 空白房间的编辑辅助：移动、复制、吸附格线。一笔修改本身（`editBlankRoomDesign`）在 forge/room/blank-room-document.ts。

const float = (values: readonly number[]) => values.map(value => Math.fround(value)) as [number, number, number];
/** A piece moved, turned or scaled to a canvas transform (Unity-local, quaternion rotation). */
export function pieceWithTransform(piece: BlankRoomPiece, local: ResourceTransform): BlankRoomPiece {
    return {...piece, position: float(local.position), rotation: float(unityEulerDegrees(local.rotation)), scale: float(local.scale)};
}

/** The arguments of `room.movePart` for a piece or door the canvas moved, turned or scaled to `local` (a door keeps no scale). */
export function movePartArgs(part: string, local: ResourceTransform, doorway: boolean): Record<string, unknown> {
    return {part, position: [...local.position], rotation: unityEulerDegrees(local.rotation), ...(doorway ? {} : {scale: [...local.scale]})};
}

/** Snapping in a blank room: on by default; structural pieces step `structure` metres, lamps and props `small`, heights `vertical`. */
export interface BlankRoomSnapSettings {
    enabled: boolean;
    structure: number;
    small: number;
    vertical: number;
    rotate: number;
}
export const defaultBlankRoomSnap: BlankRoomSnapSettings = {enabled: true, structure: 4, small: 0.5, vertical: 1, rotate: 90};
export const blankRoomStructureSteps = [8, 4, 2, 1, 0.5] as const;
export const blankRoomRotateSteps = [90, 15] as const;

/** Structural pieces snap to the coarse grid; lamps and props to the fine one. */
export const isStructuralPiece = (piece: BlankRoomPiece) => !blankRoomDetailKinds.has(blankRoomPieceKind(piece));

/** Each named piece rounded to the grid: horizontal position to its step, height to `vertical`, every angle to `rotate`. */
export function snapBlankRoomPieces(
    design: BlankRoomDesign,
    ids: ReadonlySet<string>,
    step: {structure: number; small: number; vertical: number; rotate: number}
): BlankRoomDesign {
    const round = (value: number, by: number) => (by > 0 ? Math.round(value / by) * by : value);
    return {
        ...design,
        parts: design.parts.map(piece => {
            if (!ids.has(piece.id)) return piece;
            const horizontal = isStructuralPiece(piece) ? step.structure : step.small;
            return {
                ...piece,
                position: float([round(piece.position[0], horizontal), round(piece.position[1], step.vertical), round(piece.position[2], horizontal)]),
                rotation: float(
                    piece.rotation.map(angle => {
                        const value = round(angle, step.rotate) % 360;
                        return value < 0 ? value + 360 : value;
                    })
                )
            };
        })
    };
}

/** Pieces with the same component as any of `ids`, or of the same kind (floor, wall, ...). */
export function sameComponentPieces(design: BlankRoomDesign, ids: ReadonlySet<string>): string[] {
    const components = new Set(design.parts.filter(piece => ids.has(piece.id)).map(piece => piece.component));
    return design.parts.filter(piece => components.has(piece.component)).map(piece => piece.id);
}
export function sameKindPieces(design: BlankRoomDesign, ids: ReadonlySet<string>): string[] {
    const kinds = new Set(design.parts.filter(piece => ids.has(piece.id)).map(piece => blankRoomPieceKind(piece)));
    return design.parts.filter(piece => kinds.has(blankRoomPieceKind(piece))).map(piece => piece.id);
}
/** The catalog entry every named piece shares, if they share one. */
export function sharedComponent(design: BlankRoomDesign, ids: readonly string[]) {
    const components = new Set(design.parts.filter(piece => ids.includes(piece.id)).map(piece => piece.component));
    return components.size === 1 ? blankRoomPieceEntry({component: [...components][0]!}) : undefined;
}
