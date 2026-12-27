import {formatVersion} from '../forge-version.ts';
import {z} from 'zod';
import {getCurrentDataResourceLoader, loadDataResource, type DataResourceLoader} from '../lib/data-resource.ts';
import {maxBlankRoomParts, prefabRootNode, type BlankRoomDesign, type BlankRoomPiece} from './blank-room-design.ts';
import {groupNumber} from './blank-room-groups.ts';
import {nextBlankRoomPieceNumber, unityEulerOf, unityRotationMatrix} from './blank-room-parts.ts';
import {readableName} from '../library-names.ts';
import {RoomEditRefusal} from './room-edit-refusal.ts';
import type {RoomComponentEntry} from './room-component-catalog.ts';

// 大型预制件放进房间就全拆开（所有者 2026-11-04）：一放进去就是一堆单个模型，每件都能单独调。拆法由
// Tools/Forge/extract-room-prefab-pieces.py 从游戏文件读出，按预制件一份发布，放入时才读。

export const roomComponentPiecesDirectory = 'data/catalogs/room-component-pieces';
export const roomComponentPiecesFormat = 'forge-room-component-pieces';
export const roomComponentPiecesPath = (prefabRoot: string) => roomComponentPiecesDirectory + '/' + prefabRoot.replace(/[^A-Za-z0-9_.-]/g, '-') + '.json';

const v3 = z.tuple([z.number(), z.number(), z.number()]);
const box = z.array(z.number()).length(6);
const matrix = z.array(z.number()).length(12);
const pieceRow = z
    .object({
        node: z.string().min(1).max(1024),
        position: v3,
        rotation: v3,
        scale: v3,
        component: z.string().max(200).optional(),
        geometry: matrix.optional(),
        moreMeshes: z.array(z.object({assetId: z.string().min(1), geometry: matrix}).strict()).optional(),
        measured: z.object({collision: box.nullable(), up: v3.optional(), render: box.optional()}).strict()
    })
    .strict();
const sheetSchema = z
    .object({
        format: z.literal(roomComponentPiecesFormat),
        formatVersion: z.literal(formatVersion),
        prefabRoot: z.string().min(1),
        prefab: z
            .string()
            .regex(/^Assets\/.+\.prefab$/)
            .max(256),
        /** Renderers the game draws that the model library has no mesh for: they stay in the game, the editor cannot show them. */
        unpublished: z.number().int().nonnegative(),
        pieces: z.array(pieceRow).min(1)
    })
    .strict();
export type RoomComponentPieceSheet = z.infer<typeof sheetSchema>;

const loaded = new WeakMap<DataResourceLoader, Map<string, RoomComponentPieceSheet>>();
const cache = () => {
    const loader = getCurrentDataResourceLoader();
    let rows = loaded.get(loader);
    if (!rows) {
        rows = new Map();
        loaded.set(loader, rows);
    }
    return rows;
};

/** Whether placing this component splits it into single models: a prefab drawn by several meshes, or any marker composition. */
export const roomComponentExplodes = (entry: RoomComponentEntry | undefined) =>
    !!entry && entry.source.kind === 'prefab' && ((entry.drawCount ?? 0) >= 2 || entry.binding?.spawner === prefabRootNode);
/** The split of a prefab once loadRoomComponentPieces has read it. */
export function roomComponentPieces(entry: RoomComponentEntry): RoomComponentPieceSheet | undefined {
    return entry.source.kind === 'prefab' ? cache().get(entry.source.prefabRoot) : undefined;
}
/** Reads the split of each listed prefab that has one (each once per resource context). */
export async function loadRoomComponentPieces(entries: readonly (RoomComponentEntry | undefined)[], signal?: AbortSignal): Promise<void> {
    const rows = cache();
    await Promise.all(
        entries.filter(roomComponentExplodes).map(async entry => {
            const prefabRoot = (entry!.source as {prefabRoot: string}).prefabRoot;
            if (!rows.has(prefabRoot))
                rows.set(
                    prefabRoot,
                    await loadDataResource(
                        roomComponentPiecesPath(prefabRoot),
                        value => {
                            const sheet = sheetSchema.parse(value);
                            if (sheet.prefabRoot !== prefabRoot) throw Error('Room component pieces belong to another prefab: ' + prefabRoot);
                            return sheet;
                        },
                        signal
                    )
                );
        })
    );
}

/** The name of the group a placed prefab becomes: the prefab's own name, readable. */
export const roomComponentGroupName = (entry: RoomComponentEntry) =>
    readableName(entry.nativeName ?? entry.id)
        .slice(0, 120)
        .trim() || entry.id.slice(-120);
/** A prefab whose whole tree is one model has nothing to split: it is placed as an ordinary piece. */
export const isSinglePieceSheet = (sheet: RoomComponentPieceSheet) => sheet.pieces.length === 1 && sheet.pieces[0]!.node === prefabRootNode;

export interface PlacedPrefabPieces {
    pieces: string[];
    group: string;
    /** Parts without a model the editor can draw, shown as translucent boxes. */ withoutModel: number;
}
/** Puts every part of `sheet` into the design as one group, each where the prefab has it below `root` (the pose a whole prefab would have stood at). */
export function placePrefabPieces(
    design: BlankRoomDesign,
    sheet: RoomComponentPieceSheet,
    root: Pick<BlankRoomPiece, 'position' | 'rotation'>,
    name: string
): PlacedPrefabPieces {
    const count = sheet.pieces.length,
        remaining = Math.max(0, maxBlankRoomParts - design.parts.length);
    if (count > remaining)
        throw new RoomEditRefusal('room-edit-prefab-too-large', `This prefab is ${count} parts and the room has room for ${remaining} more`, undefined, {
            count,
            remaining
        });
    const turn = unityRotationMatrix(root.rotation),
        clean = (value: number) => Math.fround(value);
    const group = 'g' + groupNumber(design);
    let number = nextBlankRoomPieceNumber(design.parts),
        withoutModel = 0;
    const pieces = sheet.pieces.map((row): BlankRoomPiece => {
        const own = unityRotationMatrix(row.rotation);
        const rotated = [0, 1, 2].map(line =>
            [0, 1, 2].map(column => turn[line]![0] * own[0]![column]! + turn[line]![1] * own[1]![column]! + turn[line]![2] * own[2]![column]!)
        ) as unknown as Parameters<typeof unityEulerOf>[0];
        const position = [0, 1, 2].map(line =>
            clean(turn[line]![0] * row.position[0] + turn[line]![1] * row.position[1] + turn[line]![2] * row.position[2] + root.position[line]!)
        ) as [number, number, number];
        if (!row.geometry) withoutModel++;
        return {
            id: 'p' + number++,
            ...(row.component ? {component: row.component} : {}),
            node: {prefab: sheet.prefab, path: row.node},
            position,
            rotation: unityEulerOf(rotated).map(clean) as [number, number, number],
            scale: row.scale.map(clean) as [number, number, number],
            ...(row.geometry ? {geometry: row.geometry} : {}),
            ...(row.moreMeshes ? {moreMeshes: structuredClone(row.moreMeshes)} : {}),
            measured: structuredClone(row.measured),
            group
        };
    });
    design.parts.push(...pieces);
    (design.groups ??= []).push({id: group, name});
    return {pieces: pieces.map(piece => piece.id), group, withoutModel};
}
