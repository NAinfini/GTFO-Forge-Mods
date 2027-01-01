import {blankRoomInstanceDesign, blankRoomPlacementGround} from './map-blank-room-ground.ts';
import {Vector3, Mesh} from 'three';
import {modelFile} from '../asset-paths.ts';
import {readPublicData} from '../public-data.ts';
import {excludeRoomPreviewVolumes} from './map-room-preview-mesh.ts';
import type {MapModelSource} from './map-catalog.ts';
import type {MapRoom, NativeRoomTemplate} from './map-types.ts';
import {
    groundHeight,
    headroom,
    nearestGroundHeight,
    placementGround,
    rememberPlacementGround,
    type PlacementGround,
    type GroundTriangle,
    type GroundBox
} from './map-placement-ground.ts';
import {mapPartMatrix} from './map-part-matrix.ts';
import {nativeRoomCenters} from './map-room-locators.ts';
import {publishedToUnityLocal} from './room-pose.ts';

/** 房间地面服务编辑：2D 平面图取高度、默认落点与物品「不在地面上」的提示。定点对象放在哪里就写在哪里（所有者裁定），
 *  导出与检查不为它们读地面；只有维度落点例外（游戏拒绝传送到不能落脚的地方，`loadLandingFloors`），读不出地面也不判。 */

/** 资源类别是 `Tools/Models/inventory-environment.py` 按网格名正则猜的，不是能否站人的证据：原版房间真正的地面主网格
 *  （`g_main`、`g_main_gravel`、挖掘区的 `area_A_1`…）名字里没有 floor/ground，全落进 `architecture-props`，只按地板类挑
 *  地面时挖掘区 64×64 m 房间的 1 m 网格只有 245/4096 格有高度。所以地面取房间里全部静态几何的真实朝上三角，只去掉两类：
 *  天花板（朝上的是房间外壳的顶面）与墙（另作墙体排除盒）。不足 10 cm² 的水平投影是螺栓、边角这类细节，
 *  去掉后覆盖格数不变、三角数减半。 */
const nonFloorCategories = new Set(['architecture-ceilings', 'architecture-walls']);
const wallCategories = new Set(['architecture-walls']);
const minimumTriangleArea = 1e-3;
const projectedArea = (row: readonly number[]) => Math.abs((row[3]! - row[0]!) * (row[8]! - row[2]!) - (row[6]! - row[0]!) * (row[5]! - row[2]!)) / 2;
const geometry = new Map<string, Promise<GroundTriangle[]>>();
/** Forgets the decoded geometry of every model file (see releasePlacementGrounds). */
export const releasePlacementGeometry = (): void => geometry.clear();
/** `revision` is given for model files only, so a browser reader can share the 3D preview's versioned model cache. */
export type PlacementAssetReader = (path: string, revision?: string) => Promise<ArrayBuffer>;
const fetchAsset: PlacementAssetReader = async (path, revision) => {
    const response = await fetch('/' + path + (revision === undefined ? '' : '?v=' + revision));
    if (!response.ok) throw Error('fixed_floor_missing');
    return response.arrayBuffer();
};

/** Strip materials before parsing: only geometry is decoded, no textures, shaders or 3D renderer. */
export async function modelTriangles(model: MapModelSource, readAsset: PlacementAssetReader = fetchAsset): Promise<GroundTriangle[]> {
    const path = modelFile(model.id),
        key = path + '@' + model.revision;
    let pending = geometry.get(key);
    if (pending) return pending;
    pending = (async () => {
        // Geometry-only: materials are stripped below, so no texture is downloaded or decoded.
        const bytes = await readAsset(path, model.revision),
            view = new DataView(bytes);
        if (view.getUint32(0, true) !== 0x46546c67 || view.getUint32(4, true) !== 2) throw Error('fixed_floor_missing');
        const length = view.getUint32(12, true),
            json = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 20, length)));
        excludeRoomPreviewVolumes(json);
        for (const mesh of json.meshes ?? []) for (const primitive of mesh.primitives ?? []) delete primitive.material;
        delete json.materials;
        delete json.textures;
        delete json.images;
        delete json.samplers;
        json.extensionsUsed = (json.extensionsUsed ?? []).filter((name: string) => name === 'EXT_meshopt_compression');
        json.extensionsRequired = (json.extensionsRequired ?? []).filter((name: string) => name === 'EXT_meshopt_compression');
        const encoded = new TextEncoder().encode(JSON.stringify(json)),
            padded = (encoded.length + 3) & ~3,
            binaryStart = 20 + length;
        const clean = new ArrayBuffer(20 + padded + bytes.byteLength - binaryStart),
            target = new DataView(clean);
        target.setUint32(0, 0x46546c67, true);
        target.setUint32(4, 2, true);
        target.setUint32(8, clean.byteLength, true);
        target.setUint32(12, padded, true);
        target.setUint32(16, 0x4e4f534a, true);
        new Uint8Array(clean, 20, padded).fill(32);
        new Uint8Array(clean, 20, encoded.length).set(encoded);
        new Uint8Array(clean, 20 + padded).set(new Uint8Array(bytes, binaryStart));
        const [{GLTFLoader}, {MeshoptDecoder}] = await Promise.all([import('three/addons/loaders/GLTFLoader.js'), import('meshoptimizer')]);
        const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(clean, ''),
            triangles: GroundTriangle[] = [],
            point = new Vector3();
        gltf.scene.updateMatrixWorld(true);
        gltf.scene.traverse(node => {
            if (!(node instanceof Mesh)) return;
            const buffer = node.geometry.getAttribute('position'),
                index = node.geometry.getIndex();
            if (!buffer) return;
            const count = index?.count ?? buffer.count;
            for (let i = 0; i + 2 < count; i += 3) {
                const row: number[] = [];
                for (let k = 0; k < 3; k++) {
                    node.getVertexPosition(index ? index.getX(i + k) : i + k, point).applyMatrix4(node.matrixWorld);
                    row.push(point.x, point.y, point.z);
                }
                triangles.push(row as unknown as GroundTriangle);
            }
            node.geometry.dispose();
            for (const material of Array.isArray(node.material) ? node.material : [node.material]) material.dispose();
        });
        return triangles;
    })();
    geometry.set(key, pending);
    try {
        return await pending;
    } catch (error) {
        geometry.delete(key);
        throw error;
    }
}

/** 每隔半米一根竖线，记下它穿过的各层地板高度：一间花园房有两百万个面，逐个面去找正下方的地板要十几秒，查这张表不到一秒。 */
function floorColumns(floor: readonly GroundTriangle[]): (x: number, z: number) => readonly number[] {
    const step = 0.5,
        columns = new Map<number, number[]>(),
        key = (column: number, row: number) => column * 65536 + row;
    for (const triangle of floor) {
        const [ax, , az, bx, , bz, cx, , cz] = triangle,
            lastRow = Math.floor(Math.max(az, bz, cz) / step),
            lastColumn = Math.floor(Math.max(ax, bx, cx) / step);
        for (let column = Math.ceil(Math.min(ax, bx, cx) / step); column <= lastColumn; column++)
            for (let row = Math.ceil(Math.min(az, bz, cz) / step); row <= lastRow; row++) {
                const height = groundHeight(triangle, column * step, row * step);
                if (height === null) continue;
                const heights = columns.get(key(column, row));
                if (heights) heights.push(height);
                else columns.set(key(column, row), [height]);
            }
    }
    return (x, z) => columns.get(key(Math.round(x / step), Math.round(z / step))) ?? [];
}
/** 接近水平的面（倾斜不到约 18 度）。 */
const level = ([ax, ay, az, bx, by, bz, cx, cy, cz]: GroundTriangle) => {
    const x = (by - ay) * (cz - az) - (bz - az) * (cy - ay),
        y = (bz - az) * (cx - ax) - (bx - ax) * (cz - az),
        z = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    return Math.abs(y) > 0.95 * Math.hypot(x, y, z);
};
/** 地形类里既有铺在脚下的地面和石头，也有挂在头顶的石顶和崖壁，类别分不出来，看它在这间房里的位置：一种地形零件朝上的面多数比下方
 *  地板高出一人以上、又坑坑洼洼（多数面不接近水平，高处的地皮是平的），它就是挂着的，只留贴着地板露头的那些面。下方没有别的地板的面
 *  （挖掘区的主地面）算它是地面的证据。 */
function withoutHangingTerrain(floor: GroundTriangle[], terrain: ReadonlyMap<string, GroundTriangle[]>): GroundTriangle[] {
    const floorsAt = floorColumns(floor),
        kept = [...floor];
    for (const triangles of terrain.values()) {
        const near: GroundTriangle[] = [];
        let flatArea = 0,
            groundArea = 0,
            highArea = 0;
        for (const row of triangles) {
            const y = (row[1] + row[4] + row[7]) / 3,
                below = nearestGroundHeight(floorsAt((row[0] + row[3] + row[6]) / 3, (row[2] + row[5] + row[8]) / 3), y, true);
            if (level(row)) flatArea += projectedArea(row);
            if (below !== null && y - below > headroom) highArea += projectedArea(row);
            else {
                groundArea += projectedArea(row);
                if (below !== null) near.push(row);
            }
        }
        for (const row of highArea > groundArea && flatArea < (highArea + groundArea) / 2 ? near : triangles) kept.push(row);
    }
    return kept;
}

/** All transforms match map-view; renderer AABBs are used only as conservative wall exclusions. The room's parts are drawn in the view's
 *  frame, so each triangle is turned into game coordinates (the frame stored positions use) as it is kept. */
export async function loadPlacementGround(
    room: MapRoom,
    templates: readonly NativeRoomTemplate[],
    models: readonly MapModelSource[],
    readAsset: PlacementAssetReader = fetchAsset
): Promise<PlacementGround> {
    const cached = placementGround(room);
    if (cached) return cached;
    const design = blankRoomInstanceDesign(room);
    if (design) {
        return rememberPlacementGround(room, blankRoomPlacementGround(design));
    }
    if (!room.items) throw Error('fixed_floor_missing');
    const byAsset = new Map(models.filter(model => model.available).map(model => [model.assetId ?? model.familyId ?? model.id.replace(/-low$/, ''), model]));
    const parts = room.items.filter(part => {
        const category = byAsset.get(part.assetId)?.category;
        return category !== undefined && !nonFloorCategories.has(category);
    });
    if (!parts.length) throw Error('fixed_floor_missing');
    const assets = [...new Set(parts.map(part => part.assetId))];
    const meshes = new Map(await Promise.all(assets.map(async asset => [asset, await modelTriangles(byAsset.get(asset)!, readAsset)] as const)));
    const center = (room.sourcePrefab && nativeRoomCenters(templates).get(room.sourcePrefab)) || ([0, 0, 0] as const),
        floor: GroundTriangle[] = [],
        terrain = new Map<string, GroundTriangle[]>(),
        point = new Vector3(),
        ab = new Vector3(),
        ac = new Vector3();
    for (const part of parts) {
        const matrix = mapPartMatrix(part);
        const orientation = Math.sign(matrix.determinant());
        let rows = floor;
        if (byAsset.get(part.assetId)!.category === 'architecture-terrain') {
            rows = terrain.get(part.assetId) ?? [];
            terrain.set(part.assetId, rows);
        }
        for (const raw of meshes.get(part.assetId)!) {
            const row: number[] = [];
            for (let i = 0; i < 9; i += 3) {
                point.set(raw[i]!, raw[i + 1]!, raw[i + 2]!).applyMatrix4(matrix);
                row.push(point.x, point.y, point.z);
            }
            ab.set(row[3]! - row[0]!, row[4]! - row[1]!, row[5]! - row[2]!);
            ac.set(row[6]! - row[0]!, row[7]! - row[1]!, row[8]! - row[2]!);
            const normal = ab.cross(ac).normalize();
            if (normal.y * orientation > 0.5 && projectedArea(row) >= minimumTriangleArea)
                rows.push([0, 3, 6].flatMap(i => publishedToUnityLocal(row.slice(i, i + 3), center)) as unknown as GroundTriangle);
        }
    }
    const template = templates.find(value => value.sourcePrefab === room.sourcePrefab && !value.sourceArea),
        walls: GroundBox[] = [];
    // Bounds are published in the view's frame like the parts. Modified rooms use their floor geometry, but cannot reuse old wall bounds.
    if (template && !room.overrides?.items) {
        const index = await readPublicData<{entries: {templateId: string; path: string}[]}>('data/maps/layouts/index.json');
        const entry = index.entries.find(row => row.templateId === template.id);
        if (entry) {
            const layout = await readPublicData<{parts: {itemBounds: [string, number, number, number, number, number, number][]}[]}>(entry.path),
                partById = new Map(room.items.map(part => [part.id, part]));
            for (const area of layout.parts)
                for (const [id, x, y, z, X, Y, Z] of area.itemBounds) {
                    const asset = partById.get(room.bindings?.parts[id] ?? id)?.assetId;
                    if (asset && wallCategories.has(byAsset.get(asset)?.category ?? '') && Math.min(X - x, Z - z) < 1.5 && Y - y > 0.3)
                        walls.push([center[0] - X, y, center[2] + z, X - x, Y - y, Z - z]);
                }
        }
    }
    const triangles = withoutHangingTerrain(floor, terrain),
        ground = {triangles, walls, center};
    if (!triangles.length) throw Error('fixed_floor_missing');
    return rememberPlacementGround(room, ground);
}
