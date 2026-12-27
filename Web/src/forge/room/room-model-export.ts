import {multiplyMatrices, type Matrix16} from '../affine-matrix.ts';
import type {ComposedModelPart, ModelPartAppearance, RoomPartLocator} from '../composed-model.ts';
import type {ModelAttachmentSource} from '../model-assembly.ts';
import type {ResourceReference, ResourceTransform} from '../resource-contracts.ts';
import {decomposeRoomMatrix, nearestRoomTransform, roomLocalMatrix} from './room-part-transform.ts';
import {nestedModelAppearance} from '../composed-model.ts';

// 把房间里选中的零件与装饰连同相对位置变成模型工坊里的一个整体模型（ComposedModel）。
// 原点取选中部分包围盒的底面中心；每个零件的变换是它在房间文档帧里的完整位姿（几何残差已折入）减去这个原点。

export class RoomModelExportError extends Error {
    readonly name = 'RoomModelExportError';
    constructor(
        readonly code: 'shear' | 'empty' | 'unlocated' | 'centre',
        readonly part?: string
    ) {
        super(code + (part ? ': ' + part : ''));
    }
}

export interface RoomModelExportBox {
    min: readonly [number, number, number];
    max: readonly [number, number, number];
}
/** A skewed part exported as its nearest rotation + scale; `deviation` is the largest vertex shift in metres. */
export interface RoomModelApproximation {
    part: string;
    deviation: number;
}
const maxSkewDeviation = 0.01,
    silentSkewDeviation = 0.001;
export interface RoomModelExportPart {
    /** The part's own box in the document frame, used to measure the skew approximation. */ box?: RoomModelExportBox;
    label: string;
    resource: ResourceReference;
    locator: RoomPartLocator;
    /** 完整位姿，文档帧，列主序。 */ matrix: Matrix16;
    appearance?: ModelPartAppearance;
}
export interface RoomModelExportDecoration {
    source: ModelAttachmentSource;
    transform: ResourceTransform;
    appearance?: ModelPartAppearance;
}

/** 包围盒底面中心的平移矩阵取反：把文档帧的位姿搬到以这个点为原点的模型帧。 */
export function roomModelOrigin(box: RoomModelExportBox): [number, number, number] {
    return [(box.min[0] + box.max[0]) / 2, box.min[1], (box.min[2] + box.max[2]) / 2];
}

/** 模型的零件：房间零件与装饰都是一层，组合模型做的装饰展开成它的零件。 */
export function roomModelParts(
    parts: readonly RoomModelExportPart[],
    decorations: readonly RoomModelExportDecoration[],
    box: RoomModelExportBox
): {parts: ComposedModelPart[]; approximations: RoomModelApproximation[]} {
    if (!parts.length && !decorations.length) throw new RoomModelExportError('empty');
    const origin = roomModelOrigin(box),
        shift: Matrix16 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -origin[0], -origin[1], -origin[2], 1];
    const approximations: RoomModelApproximation[] = [];
    /** A skewed pose is exported as its nearest rotation + scale when no vertex of the part's box moves more than 1 cm; a shift of 1 mm or more is reported with the part, under 1 mm (float noise) it is silent. */
    const relative = (matrix: Matrix16, label: string, box?: RoomModelExportBox): ResourceTransform => {
        const exact = multiplyMatrices(shift, matrix),
            transform = decomposeRoomMatrix(exact);
        if (transform) return transform;
        const corners = [0, 1, 2, 3, 4, 5, 6, 7].map(
            corner =>
                [0, 1, 2].map(axis => (box ? ((corner >> axis) & 1 ? box.max[axis]! : box.min[axis]!) - origin[axis]! : ((corner >> axis) & 1) - 0.5)) as [
                    number,
                    number,
                    number
                ]
        );
        const near = nearestRoomTransform(
            exact,
            box
                ? corners
                : corners.map(
                      local =>
                          [0, 1, 2].map(row => exact[row]! * local[0]! + exact[4 + row]! * local[1]! + exact[8 + row]! * local[2]! + exact[12 + row]!) as [
                              number,
                              number,
                              number
                          ]
                  )
        );
        if (!near || near.deviation > maxSkewDeviation) throw new RoomModelExportError('shear', label);
        if (near.deviation >= silentSkewDeviation) approximations.push({part: label, deviation: near.deviation});
        return near.transform;
    };
    const result: ComposedModelPart[] = [];
    for (const part of parts)
        result.push({
            id: 'part:' + crypto.randomUUID(),
            source: {kind: 'room-part', resource: structuredClone(part.resource), locator: structuredClone(part.locator)},
            transform: relative(part.matrix, part.label, part.box),
            ...(part.appearance ? {appearance: structuredClone(part.appearance)} : {})
        });
    for (const row of decorations) {
        if (row.source.kind === 'native') {
            result.push({
                id: 'part:' + crypto.randomUUID(),
                source: structuredClone(row.source),
                transform: relative(roomLocalMatrix(row.transform), 'decoration'),
                ...(row.appearance ? {appearance: structuredClone(row.appearance)} : {})
            });
            continue;
        }
        const placement = roomLocalMatrix(row.transform);
        for (const part of row.source.snapshot.parts) {
            const look = nestedModelAppearance(row.appearance, part.appearance);
            result.push({
                id: 'part:' + crypto.randomUUID(),
                source: structuredClone(part.source),
                transform: relative(multiplyMatrices(placement, roomLocalMatrix(part.transform)), 'decoration'),
                ...(look ? {appearance: look} : {})
            });
        }
    }
    return {parts: result, approximations};
}
