import type {MapProject, MapScanCoverage, MapScanRoutePoint, NativeBlock} from './map-types.ts';
import {isRecord} from '../json.ts';
import {nativeNumber, nativeObjects} from './map-native-values.ts';
import {scanRouteDoorId, scanRoutePoints} from './map-scan-route.ts';
import {zoneEntryRoom} from './map-room-topology.ts';
import {defineDataResource} from '../lib/data-resource.ts';
interface NativeScanPreset {
    id: number;
    name: string;
    prefab: string;
    clusterCount: number;
    scanners: {radius: number; players: number; speeds: number[]}[];
    /** `movable`: the scan ring travels (a moving scan). */
    cores: {movable: boolean}[];
    graphics: {radius: number; colors: {mode: number; color: [number, number, number, number]}[]; mesh: {projectedOutline: [number, number][]}[]}[];
}
export const nativeScanFacts = defineDataResource('data/native/scan-facts.json', value => value as {presets: NativeScanPreset[]});
import {scanShapeOutline} from './map-scan-appearance.ts';

/** 一套扫描（ChainedPuzzle 块）站着扫完要几秒：每轮按原版扫描器的速度表（每秒进度，按在圈人数取格）算 1 ÷ 速度；
 *  集群每个点由一人扫，`players` 人同时扫，按轮次分批。不含走位与打怪耽误的时间；有一轮读不到速度时返回 null。 */
export function scanSeconds(block: NativeBlock, players: number): number | null {
    let total = 0;
    for (const round of nativeObjects(block.ChainedPuzzle)) {
        const preset = nativeScanFacts.get().presets.find(p => p.id === nativeNumber(round.PuzzleType)),
            speeds = preset?.scanners[0]?.speeds ?? [];
        if (!speeds.length) return null;
        const cluster = preset!.clusterCount > 1 ? preset!.clusterCount : 0,
            speed = cluster ? speeds[0]! : speeds[Math.min(players, speeds.length) - 1]!;
        if (!(speed > 0)) return null;
        total += (cluster ? Math.ceil(cluster / players) : 1) / speed;
    }
    return total;
}

export function scanPreviewDefaults(project: MapProject, puzzle: string, component: number) {
    const block = project.native?.blocks.find(b => b.id === puzzle && b.type === 'ChainedPuzzle');
    let ordinal = 0;
    const rows = project.scanCoverage?.find(entry => entry.puzzle === puzzle)?.rows;
    for (const round of nativeObjects(block?.fields.ChainedPuzzle)) {
        const preset = nativeScanFacts.get().presets.find(p => p.id === nativeNumber(round.PuzzleType)),
            native = preset?.clusterCount ?? 1;
        const count = native > 1 ? (rows?.find(row => row.component === ordinal)?.points ?? native) : native;
        if (component < ordinal + count) return preset;
        ordinal += count;
    }
    return undefined;
}
/** 一个扫描组件在原版里从零扫满要几秒，按在圈 1–4 人各一格（1 ÷ 原版速度表）。速度表不是 4 格（如黑客扫描）时返回 undefined。
 *  作者填的秒数与存储的倍率互换：倍率 = 原版秒数 ÷ 作者秒数，运行时把倍率乘在速度表上。 */
export function scanNativeSeconds(project: MapProject, puzzle: string, component: number): number[] | undefined {
    const speeds = scanPreviewDefaults(project, puzzle, component)?.scanners[0]?.speeds;
    return speeds?.length === 4 && speeds.every(speed => speed > 0) ? speeds.map(speed => 1 / speed) : undefined;
}
/** Original-ring preview is a projection of the read native mesh, not a replacement game mesh. */
export function scanPreviewOutline(project: MapProject, puzzle: string, row: MapScanCoverage): [number, number][] {
    if (row.shape) return scanShapeOutline(row.shape);
    const preset = scanPreviewDefaults(project, puzzle, row.component),
        radius = row.radius ?? preset?.scanners[0]?.radius ?? 4;
    const outline = preset?.graphics[0]?.mesh[0]?.projectedOutline;
    return outline
        ? outline.map(([x, z]): [number, number] => [x * radius, z * radius])
        : scanShapeOutline({kind: 'circle', width: radius * 2, depth: radius * 2, yaw: 0});
}

/** Appearance preview only. A native door preset chooses its actual scan position during generation. */
export function scanPreviewPoint(project: MapProject, puzzle: string, row: MapScanCoverage): MapScanRoutePoint | undefined {
    if (row.route?.points[0]) return row.route.points[0];
    if (row.position) return row.position;
    for (const zone of project.zones)
        for (const scan of nativeObjects(zone.nativeFields.WorldEventChainedPuzzleDatas)) {
            const ref = scan.ChainedPuzzle,
                point = scan.authorPlacement;
            if (isRecord(ref) && ref.id === puzzle && isRecord(point) && typeof point.roomId === 'string' && Array.isArray(point.position))
                return {roomId: point.roomId, position: point.position as [number, number, number]};
        }
    const door = scanRouteDoorId(project, puzzle),
        zone = project.zones.find(z => z.entryDoorId === door && !!door);
    const entry = zone && zoneEntryRoom(project, zone.id),
        room = entry?.connection ? project.rooms.find(r => r.id === entry.connection!.fromRoomId) : entry;
    return room ? {roomId: room.id, position: [0, 0, 0]} : undefined;
}
export function scanDisplayPoints(project: MapProject): ReturnType<typeof scanRoutePoints> {
    return [
        ...scanRoutePoints(project),
        ...(project.scanCoverage ?? []).flatMap(entry =>
            entry.rows.flatMap(row => {
                const point = scanPreviewPoint(project, entry.puzzle, row);
                return point ? [{key: {puzzle: entry.puzzle, component: row.component, index: -1}, point}] : [];
            })
        )
    ];
}
