import {composeMatrix, identityMatrix, multiplyMatrices} from '../../forge/affine-matrix.ts';
import type {ComposedModel} from '../../forge/composed-model.ts';
import type {BlankRoomPiece} from '../../forge/room/blank-room-design.ts';
import {blankRoomPieceBox, blankRoomPieceEntry} from '../../forge/room/blank-room-parts.ts';
import type {RoomDocument} from '../../forge/room/room-library-model.ts';
import {
    roomModelParts,
    RoomModelExportError,
    type RoomModelApproximation,
    type RoomModelExportBox,
    type RoomModelExportDecoration,
    type RoomModelExportPart
} from '../../forge/room/room-model-export.ts';
import {roomLocalMatrix} from '../../forge/room/room-part-transform.ts';
import {newComposedModel, saveComposedModel} from '../../shared/storage/composed-models.ts';
import {blankRoomPieceDraws, loadRoomComponentDraws} from '../../forge/room/room-component-draws.ts';
import {blankRoomSceneParts} from './blank-room-scene.ts';
import {unityQuaternion} from '../../forge/rotation.ts';
import type {RoomSession} from './room-session.ts';

/**
 * 选中的零件与装饰存成模型工坊里的一个整体模型。零件的定位是它的组件在原版房间里的那个生成器。位姿是它现在在房间里的完整位姿，原点取包围盒的底面中心；`box` 是视口量出的包围盒（文档帧），
 * 没有就用各零件原点的范围。
 */
export async function exportRoomToModelWork(
    session: RoomSession,
    document: RoomDocument,
    pieces: readonly BlankRoomPiece[],
    decorationIds: readonly string[],
    box: RoomModelExportBox | null
): Promise<{model: ComposedModel; approximations: RoomModelApproximation[]}> {
    const parts: RoomModelExportPart[] = [],
        decorations: RoomModelExportDecoration[] = [];
    await loadRoomComponentDraws(pieces.map(blankRoomPieceEntry));
    if (pieces.length) parts.push(...blankRoomExportParts(session, document, pieces));
    const chosen = new Set(decorationIds);
    for (const row of document.modelAttachments ?? [])
        if (chosen.has(row.id)) decorations.push({source: row.source, transform: row.transform, ...(row.appearance ? {appearance: row.appearance} : {})});
    const points = [
        ...parts.map(part => [part.matrix[12]!, part.matrix[13]!, part.matrix[14]!] as const),
        ...decorations.map(row => row.transform.position as readonly [number, number, number])
    ];
    const range: RoomModelExportBox = box ?? {
        min: [0, 1, 2].map(axis => Math.min(...points.map(point => point[axis]!))) as [number, number, number],
        max: [0, 1, 2].map(axis => Math.max(...points.map(point => point[axis]!))) as [number, number, number]
    };
    const built = roomModelParts(parts, decorations, range),
        model = newComposedModel(document.name);
    model.parts = built.parts;
    return {model: await saveComposedModel(model), approximations: built.approximations};
}

/** 空白房间零件按它的组件绑定的原版生成器定位：源房间是生成器所在的 geomorph，网格是画布画它用的那些模型（原版预制体画几个网格就导出几件），`source` 是生成器在源房间里的位姿。
 *  空白房间的文档帧就是 Unity 房间帧，零件位姿直接取作者摆的位置、欧拉角与缩放。 */
function blankRoomExportParts(session: RoomSession, document: RoomDocument, pieces: readonly BlankRoomPiece[]): RoomModelExportPart[] {
    const models = session.sources.models,
        byAsset = new Map(models.map(model => [model.assetId, model]));
    const labels = new Map(blankRoomSceneParts(document.build!, models).map(part => [part.id, part.label]));
    const rooms = new Map(
        session.sources.templates.flatMap(template =>
            template.sourcePrefab ? [[template.sourcePrefab.toLowerCase(), {id: template.id, prefab: template.sourcePrefab}] as const] : []
        )
    );
    return pieces.flatMap(piece => {
        const label = labels.get(piece.id) ?? piece.id,
            entry = blankRoomPieceEntry(piece),
            binding = entry?.binding,
            draws = blankRoomPieceDraws(piece, entry, byAsset);
        // A part split out of a prefab has no spawner of its own: it is located by the vanilla object it clones, and one with no model adds nothing to a model.
        if (piece.measured && !draws.length) return [];
        // No component and no mesh (lights, markers, invisible walls, sound emitters): nothing to add to a model.
        if (!entry && !draws.length) return [];
        // A generator inside a marker composition (not a geomorph template) is located by that composition prefab itself.
        const room = piece.measured
            ? {id: piece.node!.prefab, prefab: piece.node!.prefab}
            : binding && (rooms.get(binding.prefab.toLowerCase()) ?? {id: binding.prefab, prefab: binding.prefab});
        if ((!piece.measured && !binding) || !room || !draws.length) throw new RoomModelExportError('unlocated', label);
        const natural =
            piece.measured || !binding
                ? identityMatrix()
                : composeMatrix(binding.natural.position, unityQuaternion(binding.natural.rotation), binding.natural.scale);
        const source = Array.from({length: 16}, (_, i) => {
            const value = Number(natural[(i % 4) * 4 + Math.floor(i / 4)]!.toFixed(6));
            return value === 0 ? 0 : value;
        });
        const placed = roomLocalMatrix({position: [...piece.position], rotation: unityQuaternion(piece.rotation), scale: [...piece.scale]});
        return draws.map(({model, geometryTransform}) => {
            const resource = session.sources.modelReferences.get(model.assetId);
            if (!resource) throw new RoomModelExportError('unlocated', label);
            return {
                label,
                box: blankRoomPieceBox(piece, entry),
                resource: structuredClone(resource),
                locator: {room: room.id, resourceName: room.prefab, assetId: model.assetId, selection: {childPath: [model.name]}, source},
                matrix: multiplyMatrices(placed, geometryTransform ?? identityMatrix()),
                ...(piece.appearance ? {appearance: piece.appearance} : {})
            };
        });
    });
}
