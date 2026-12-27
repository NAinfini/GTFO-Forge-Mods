import {readPublicData} from '../../forge/public-data.ts';
import {z} from 'zod';
import {assetPaths} from '../../forge/asset-paths.ts';
import {fetchSceneJson, type SceneLoadProgress} from '../../shared/render/load-progress.ts';
import {readGuideResource} from '../../shared/level-guide/guide-data.ts';
import {publicGuideTerrain, type PublicGuideTerrain, type ReadyGuideTerrain} from '../../forge/level-guide/guide-terrain.ts';
import {guideCoverageAffectsDrawing} from '../../forge/level-guide/guide-coverage.ts';
import type {LayoutZone} from '../../forge/level-guide/guide-layout.ts';
import type {Bounds, MapGroup, Point} from './map-types.ts';
import {boundsOf, pairs, terrainDoorOf, TERRAIN_SCALE, type Plane, type TerrainPlan} from './map-terrain-place.ts';
import type {MissingComponent} from './map-assets.ts';
import {toPosix} from '../../forge/lib/posix-path.ts';

const plane = z.tuple([z.number(), z.number()]);
/** 原版地形块的俯视占地：size 是 [x 宽, z 深]（米，64×64 或 32×32），center 是占地中心在 prefab 本地平面上的位置。
 *  其余字段原样保留：3D 门口按模板自己的插口（`descriptor.connectors`）解析。 */
const roomCatalog = z.object({
    templates: z.array(z.looseObject({sourcePrefab: z.string(), detail: z.string(), coverage: z.object({footprint: z.object({size: plane, center: plane})})}))
});
type Template = z.infer<typeof roomCatalog>['templates'][number];
export type RoomTemplates = ((prefab: string) => Template | undefined) & {defaultSize: readonly [number, number]};

export async function fetchGuideTerrain(level: string, signal: AbortSignal): Promise<PublicGuideTerrain> {
    const url = `/data/level-guides/terrain/${encodeURIComponent(level)}.json`;
    return readGuideResource(url, async () => publicGuideTerrain.parse(await readPublicData(url.slice(1), signal)), signal);
}

/** 原版房间模板目录（模型库 rooms.json）：2D 取地形块的真实占地，3D 取房间零件。整站只读一次，失败后下次重读。 */
let templatesTask: Promise<RoomTemplates> | null = null;
export function loadRoomTemplates(): Promise<RoomTemplates> {
    return roomTemplates();
}
function roomTemplates(progress?: SceneLoadProgress): Promise<RoomTemplates> {
    const reused = !!templatesTask;
    templatesTask ??= (async () => {
        const url = `/${assetPaths.maps}/rooms.json`;
        return readGuideResource(url, async () => {
            // Check the shape only: the frozen catalogue is used as read, not copied into a second tree.
            const catalog = (await fetchSceneJson(url, undefined, progress)) as z.infer<typeof roomCatalog>;
            roomCatalog.parse(catalog);
            return sourceTemplates(catalog.templates);
        });
    })().catch((error: unknown) => {
        templatesTask = null;
        throw error;
    });
    return templatesTask.then(value => {
        if (reused) progress?.cached(`/${assetPaths.maps}/rooms.json`);
        return value;
    });
}

// ───────────── 2D 俯视投影 ─────────────
// 攻略 2D 图在有实机地形时直接画真实楼层，朝向与 3D「俯视」一致：Unity 俯视 X 向右、Z 向上，按固定比例投到画布；每个维度上下排开，互不重叠。
// 每块房间用实机位姿与目录尺寸形成外框；共享房间按区域的实机占地外框分段。门与固定物件的坐标不挪动。

const GROUP_PAD = 48,
    GROUP_TOP = 64,
    DIMENSION_GAP = 180;
/** Clip exported occupancy to one room's envelope, solely to derive its rectangle (never to draw a contour). */
function roomEnvelope(rings: Point[][], box: Bounds): Bounds | undefined {
    const clipped = rings.flatMap(ring => {
        let points = ring;
        for (const [axis, edge, sign] of [
            ['x', box.x, 1],
            ['x', box.x + box.width, -1],
            ['y', box.y, 1],
            ['y', box.y + box.height, -1]
        ] as const) {
            const result: Point[] = [];
            for (let index = 0; index < points.length; index++) {
                const a = points[index]!,
                    b = points[(index + 1) % points.length]!,
                    insideA = sign * (a[axis] - edge) >= 0,
                    insideB = sign * (b[axis] - edge) >= 0;
                if (insideA) result.push(a);
                if (insideA !== insideB) {
                    const u = (edge - a[axis]) / (b[axis] - a[axis]);
                    result.push({x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u});
                }
            }
            points = result;
        }
        const area = Math.abs(
            points.reduce((sum, a, index) => {
                const b = points[(index + 1) % points.length]!;
                return sum + a.x * b.y - b.x * a.y;
            }, 0)
        );
        return area > 1 ? points : [];
    });
    return clipped.length ? boundsOf(clipped) : undefined;
}

/** 与 Three.js `Vector3.applyQuaternion` 相同，避免 2D 视图引入 three。 */
function rotateVec3ByQuat(x: number, y: number, z: number, [qx, qy, qz, qw]: readonly number[]): [number, number, number] {
    const ix = qw * x + qy * z - qz * y,
        iy = qw * y + qz * x - qx * z,
        iz = qw * z + qx * y - qy * x,
        iw = -qx * x - qy * y - qz * z;
    return [ix * qw + iw * -qx + iy * -qz - iz * -qy, iy * qw + iw * -qy + iz * -qx - ix * -qz, iz * qw + iw * -qz + ix * -qy - iy * -qx];
}

/** 地形块方框的四个角（Unity 平面坐标）：占地矩形在 prefab 本地平面上，按实机朝向（四元数）转到世界。 */
function pieceCorners(piece: ReadyGuideTerrain['pieces'][number], template: Template): Plane[] {
    const {size, center} = template.coverage.footprint;
    return (
        [
            [-1, -1],
            [1, -1],
            [1, 1],
            [-1, 1]
        ] as const
    ).map(([u, v]) => {
        const local = rotateVec3ByQuat((center[0] + (u * size[0]) / 2) * piece.scale[0], 0, (center[1] + (v * size[1]) / 2) * piece.scale[2], piece.rotation);
        return [piece.position[0] + local[0], piece.position[2] + local[2]] as const;
    });
}

/** 一份地形一份投影：画布范围按地形块方框与区域占地取并集；2D 图层、区域与门放置、3D 路线共用。 */
export function terrainPlan(terrain: ReadyGuideTerrain, templates: RoomTemplates): TerrainPlan {
    const missingPrefabs = new Set<string>(),
        corners: {piece: ReadyGuideTerrain['pieces'][number]; corners: Plane[]}[] = [];
    for (const piece of terrain.pieces) {
        const template = templates(piece.prefab);
        if (template) corners.push({piece, corners: pieceCorners(piece, template)});
        else missingPrefabs.add(piece.prefab);
    }
    const extents = new Map(terrain.bounds.map(bound => [bound.dimension, {minX: bound.min[0], minZ: bound.min[1], maxX: bound.max[0], maxZ: bound.max[1]}]));
    for (const {piece, corners: points} of corners) {
        const extent = extents.get(piece.dimension);
        if (!extent) continue;
        for (const [x, z] of points) {
            extent.minX = Math.min(extent.minX, x);
            extent.maxX = Math.max(extent.maxX, x);
            extent.minZ = Math.min(extent.minZ, z);
            extent.maxZ = Math.max(extent.maxZ, z);
        }
    }
    const origins = new Map<number, {x: number; y: number; minX: number; maxZ: number}>(),
        groups: MapGroup[] = [];
    let top = 0;
    for (const [dimension, extent] of [...extents].sort((a, b) => a[0] - b[0])) {
        const width = (extent.maxX - extent.minX) * TERRAIN_SCALE,
            height = (extent.maxZ - extent.minZ) * TERRAIN_SCALE;
        origins.set(dimension, {x: GROUP_PAD, y: top + GROUP_TOP, minX: extent.minX, maxZ: extent.maxZ});
        groups.push({dimension, x: 0, y: top, width: width + GROUP_PAD * 2, height: height + GROUP_TOP + GROUP_PAD});
        top += height + GROUP_TOP + GROUP_PAD + DIMENSION_GAP;
    }
    const origin = (dimension: number) => {
        const value = origins.get(dimension);
        if (!value) throw Error(`Guide terrain has no bounds for dimension ${dimension}`);
        return value;
    };
    const project = (dimension: number, x: number, z: number): Point => {
        const o = origin(dimension);
        return {x: o.x + (x - o.minX) * TERRAIN_SCALE, y: o.y + (o.maxZ - z) * TERRAIN_SCALE};
    };
    const unproject = (dimension: number, point: Point): [number, number] => {
        const o = origin(dimension);
        return [o.minX + (point.x - o.x) / TERRAIN_SCALE, o.maxZ - (point.y - o.y) / TERRAIN_SCALE];
    };
    const pieces = corners
        .filter(({piece}) => origins.has(piece.dimension))
        .map(({piece, corners: points}) => ({
            id: piece.id,
            zone: piece.zoneId,
            dimension: piece.dimension,
            corners: points.map(([x, z]) => project(piece.dimension, x, z))
        }));
    const zones = new Map<string, Bounds[]>();
    for (const zone of terrain.zones) {
        if (!zone.footprint) continue;
        const occupied = zone.footprint.rings.map(ring => pairs(ring).map(([x, z]) => project(zone.dimension, x, z))),
            floor = boundsOf(occupied.flat());
        const rooms = pieces
            .filter(piece => piece.dimension === zone.dimension)
            .flatMap(piece => {
                const box = roomEnvelope(occupied, boundsOf(piece.corners));
                return box ? [box] : [];
            });
        if (!rooms.length) rooms.push(floor);
        // Exported fixtures may protrude from the nominal room footprint (elevator cabinets, edge gates).
        // Extend the nearest room, never move the recorded object to fit an approximate rectangle.
        const markers = [
            ...terrain.objects.filter(row => row.zoneId === zone.id),
            ...terrain.points.filter(row => row.zoneId === zone.id),
            ...terrain.doors.filter(row => row.zoneIds.includes(zone.id))
        ];
        for (const marker of markers) {
            const point = project(zone.dimension, marker.position[0], marker.position[2]);
            const room = [...rooms].sort(
                (a, b) =>
                    Math.hypot(point.x - Math.max(a.x, Math.min(a.x + a.width, point.x)), point.y - Math.max(a.y, Math.min(a.y + a.height, point.y))) -
                    Math.hypot(point.x - Math.max(b.x, Math.min(b.x + b.width, point.x)), point.y - Math.max(b.y, Math.min(b.y + b.height, point.y)))
            )[0]!;
            const right = Math.max(room.x + room.width, point.x + 28),
                bottom = Math.max(room.y + room.height, point.y + 28);
            room.x = Math.min(room.x, point.x - 28);
            room.y = Math.min(room.y, point.y - 28);
            room.width = right - room.x;
            room.height = bottom - room.y;
        }
        rooms.sort((a, b) => b.width * b.height - a.width * a.height);
        zones.set(zone.id, rooms);
    }
    return {terrain, origins, project, unproject, groups, missingPrefabs: [...missingPrefabs], zones, pieces};
}

/** Coverage of geometry only; provenance is recorded in sourceCoverage, outside the page drawing gate. */
export function terrainCoverageGaps(coverage: ReadyGuideTerrain['coverage'], listed: ReadonlySet<string> = new Set()): MissingComponent[] {
    return coverage.missing
        .filter(row => guideCoverageAffectsDrawing(row.kind) && !listed.has(row.kind))
        .map(row => ({id: 'coverage/' + row.kind, category: 'terrain', reason: 'export', kind: row.kind, zones: [], count: row.count}));
}

/** 地形局部缺口逐个列出：没有占地的区域（有占位框时可定位到游戏给出的区域中心）与没有地形路线的进区门（定位到真实门）。 */
export function terrainGaps(input: readonly LayoutZone[], plan: TerrainPlan, placed: ReadonlySet<string>): MissingComponent[] {
    const terrain = plan.terrain,
        exported = new Map(terrain.zones.map(zone => [zone.id, zone]));
    const rows: MissingComponent[] = [];
    for (const zone of input) {
        const native = exported.get(zone.address);
        // 有占位框的区域可以定位；没有占位框的区域（所在维度在地图上没有可定位的位置）只在清单里列出。
        if (!native?.footprint)
            rows.push({
                id: 'gap/zone/' + zone.address,
                category: 'terrain',
                reason: native && placed.has(zone.address) ? 'footprint' : 'listed',
                kind: 'footprint',
                zones: [zone.address],
                ...(native && placed.has(zone.address) ? {dimension: native.dimension, position: native.center} : {})
            });
        const door = terrainDoorOf(terrain, zone);
        if (zone.door && door && !door.guideDoor)
            rows.push({
                id: 'gap/door/' + zone.door.address,
                category: 'terrain',
                reason: 'route',
                kind: 'route',
                zones: [...(zone.parent ? [zone.parent] : []), zone.address],
                ...(placed.has(zone.address) || (zone.parent && placed.has(zone.parent)) ? {dimension: zone.dimension, position: door.position} : {})
            });
    }
    return rows;
}

const basename = (value: string) =>
    toPosix(value)
        .split('/')
        .at(-1)!
        .replace(/\.prefab$/i, '')
        .toLowerCase();
/** 实机给完整资源路径（大小写不定）时按路径找模板；旧导出只有文件名，重名时不猜。 */
function sourceTemplates(templates: Template[]): RoomTemplates {
    const byName = new Map<string, Template | null>(),
        byPath = new Map<string, Template>();
    for (const template of templates) {
        const name = basename(template.sourcePrefab);
        byName.set(name, byName.has(name) ? null : template);
        byPath.set(
            toPosix(template.sourcePrefab)
                .toLowerCase()
                .replace(/\.prefab$/, ''),
            template
        );
    }
    const resolve = (prefab: string) => {
        const path = toPosix(prefab)
            .toLowerCase()
            .replace(/\.prefab$/, '');
        return path.includes('/') ? byPath.get(path) : (byName.get(path) ?? undefined);
    };
    const median = (axis: number) =>
        templates.map(template => template.coverage.footprint.size[axis]!).sort((a, b) => a - b)[Math.floor(templates.length / 2)]!;
    // Schematic layouts use four canvas units per catalog metre; captured layouts use eight.
    return Object.assign(resolve, {defaultSize: [median(0) * 4, median(1) * 4] as const});
}
