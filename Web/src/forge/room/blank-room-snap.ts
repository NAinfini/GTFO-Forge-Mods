import type {BlankRoomDesign, BlankRoomPiece} from './blank-room-design.ts';
import {blankRoomDetailKinds, blankRoomPieceKind} from './blank-room-parts.ts';

/** Grid steps of a room: structural pieces step `structure` metres, lamps and props `small`, heights `vertical`, turns `rotate` degrees. */
export interface BlankRoomSnapSteps {
    structure: number;
    small: number;
    vertical: number;
    rotate: number;
}
export const defaultBlankRoomSnapSteps: BlankRoomSnapSteps = {structure: 4, small: 0.5, vertical: 1, rotate: 90};

/** Structural pieces snap to the coarse grid; lamps and props to the fine one. */
export const isStructuralPiece = (piece: BlankRoomPiece) => !blankRoomDetailKinds.has(blankRoomPieceKind(piece));

/** Each named piece rounded to the grid: horizontal position to its step, height to `vertical`, every angle to `rotate`. */
export function snapBlankRoomPieces(design: BlankRoomDesign, ids: ReadonlySet<string>, step: BlankRoomSnapSteps): BlankRoomDesign {
    const round = (value: number, by: number) => (by > 0 ? Math.round(value / by) * by : value),
        float = (values: readonly number[]) => values.map(value => Math.fround(value)) as [number, number, number];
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
