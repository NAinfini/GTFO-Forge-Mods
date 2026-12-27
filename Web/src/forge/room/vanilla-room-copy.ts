import {formatVersion} from '../forge-version.ts';
import {z} from 'zod';
import {assetPaths} from '../asset-paths.ts';
import {loadDataResource} from '../lib/data-resource.ts';
import {requireResource} from '../resource-schema.ts';
import {validateBlankRoomDesign, type BlankRoomDesign, type BlankRoomPiece} from './blank-room-design.ts';
import {withBlankRoomDesign} from './blank-room-document.ts';
import {Groups, tileExits, tileMarkers} from './geomorph-import.ts';
import {roomComponentById} from './room-component-catalog.ts';
import {createRoomDocument, type RoomDocument} from './room-library-model.ts';

// 复制原版房间（FORGE-FRAMEWORK §3.2 I-ROOM-BUILD）：副本就是一间普通的零件清单房间，和空白房间同一种文档、同一种配方。
// 原版房里每个可克隆的对象（资源层发布的完整清单）各成一件零件，`node` 指回原版对象，
// 游戏照它连子树一起克隆；目录里有对应组件的同时写上 `component`，编辑器靠它画出来、算可走地面。节点本身就是网格渲染器时带自己的
// `geometry`（组件的 `geometry` 是相对预制体根的），编辑器按它画、按网格自身包围盒量。插口变出口，功能摆放位变摆放位，
// 跳跃连接照搬。副本不记录来自哪间原版房，也不留原版的拷贝。

const v3 = z.tuple([z.number(), z.number(), z.number()]);
const tilesSchema = z
    .object({
        schemaVersion: z.literal(formatVersion),
        templateId: z.string().min(1).max(512),
        sourcePrefab: z
            .string()
            .regex(/^Assets\/.+\.prefab$/)
            .max(256),
        plugs: z.array(z.object({position: v3, forward: v3, subComplex: z.number().int().min(0).max(12)}).strict()).max(256),
        markers: z
            .array(
                z
                    .object({
                        position: v3,
                        yaw: z.number(),
                        functions: z.array(z.number().int().min(0).max(255)).max(64),
                        source: z
                            .object({producer: z.string().regex(/^(Mining|Service|Tech)\w*MarkerProducer$/), block: z.number().int().min(1).max(0xffffffff)})
                            .strict()
                            .optional()
                    })
                    .strict()
            )
            .max(65536),
        ladders: z
            .array(z.object({position: v3, rotation: v3, width: z.number().min(0), enemyOnly: z.boolean(), top: v3.optional()}).strict())
            .max(4096)
            .optional(),
        jumpLinks: z.array(z.object({start: v3, end: v3, bidirectional: z.boolean(), area: z.number().int().min(0).max(31)}).strict()).max(65536),
        nodes: z
            .array(
                z
                    .object({
                        path: z.string().min(1).max(1024),
                        position: v3,
                        rotation: v3,
                        scale: v3,
                        component: z.string().max(200).optional(),
                        geometry: z.array(z.number()).length(12).optional(),
                        // The other meshes the object draws (a prefab spawner of several renderers), as a split prefab piece lists them.
                        moreMeshes: z.array(z.object({assetId: z.string().min(1), geometry: z.array(z.number()).length(12)}).strict()).optional()
                    })
                    .strict()
            )
            .min(1)
            .max(65536)
    })
    .strict();
export type VanillaRoomTiles = z.infer<typeof tilesSchema>;
export const vanillaRoomTilesPath = (templateId: string) => `${assetPaths.maps}/rooms/tiles/${templateId}.json`;

/** What a vanilla room loses as a part-list room: plugs off the 4 m grid or with no door frame that fits, and functional placement
 *  points outside every walkable area. The copy is still made; the caller tells the author. */
export interface VanillaRoomCopyLoss {
    exits: number;
    markers: number;
}

/** The part-list design of one vanilla room. Needs the room component catalog loaded. */
export function vanillaRoomDesign(room: VanillaRoomTiles): {design: BlankRoomDesign; loss: VanillaRoomCopyLoss} {
    const groups = new Groups(),
        parts: BlankRoomPiece[] = [];
    for (const node of room.nodes) {
        // A zero scale draws nothing and the game cannot spawn it.
        if (node.scale.some(value => value === 0)) continue;
        const group = groups.of(node.path),
            component = node.component && roomComponentById.has(node.component) ? node.component : undefined;
        // A node that is its component's mesh itself carries its own mesh matrix: the component's `geometry` is relative to a prefab root.
        parts.push({
            id: 'p' + (parts.length + 1),
            ...(component ? {component} : {}),
            node: {prefab: room.sourcePrefab, path: node.path},
            position: node.position,
            rotation: node.rotation,
            scale: node.scale,
            ...(component && node.geometry ? {geometry: node.geometry} : {}),
            ...(component && node.moreMeshes?.length ? {moreMeshes: node.moreMeshes} : {}),
            ...(group ? {group} : {})
        });
    }
    const loss: VanillaRoomCopyLoss = {exits: 0, markers: 0},
        base = {parts, ...(groups.rows.length ? {groups: groups.rows} : {})};
    const design: BlankRoomDesign = {
        ...base,
        exits: tileExits(room.plugs, () => loss.exits++),
        ...(room.jumpLinks.length ? {jumpLinks: room.jumpLinks.map((link, index) => ({id: 'j' + (index + 1), ...link}))} : {}),
        ...(room.ladders?.length ? {ladders: room.ladders.map((row, index) => ({id: 'l' + (index + 1), ...row}))} : {})
    };
    const markers = tileMarkers(room.markers, design, () => loss.markers++);
    if (markers.length) design.markers = markers;
    validateBlankRoomDesign(design);
    return {design, loss};
}

/** A new authored room that is a part-list copy of the vanilla room `templateId`. */
export async function vanillaRoomCopy(templateId: string, name: string, signal?: AbortSignal): Promise<{document: RoomDocument; loss: VanillaRoomCopyLoss}> {
    const room = await loadDataResource(vanillaRoomTilesPath(templateId), value => tilesSchema.parse(value), signal);
    requireResource(room.templateId === templateId, 'Vanilla room parts belong to another room');
    const {design, loss} = vanillaRoomDesign(room);
    return {document: withBlankRoomDesign(createRoomDocument(name), design), loss};
}
