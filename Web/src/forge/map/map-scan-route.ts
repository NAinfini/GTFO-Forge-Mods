/** 移动扫描的路线（合同 §4.2.9）：一条扫描覆盖行上的点与速度倍数。点是房间 + 房间里的发布坐标，与定点物品同一种坐标，
 *  在 3D 视图里像物品一样拖动。这里只做工程级的纯编辑；块归属（先复制成本工程自己的扫描）由写覆盖的调用方负责。 */
import type {MapProject, MapScanCoverage, MapScanRoutePoint} from './map-types.ts';
import {scanCoverageMinimumRoutePoints, scanCoverageMovableTypes} from './map-scan-coverage.ts';
import {fixedGroundProblem, placementGround} from './map-placement-ground.ts';
import {hasScanSettings} from './map-scan-appearance.ts';
import {isRecord} from '../json.ts';

/** 路线点在画布与选中里的身份：扫描块、组件序号、点序号。 */
interface ScanRoutePointKey {
    puzzle: string;
    component: number;
    index: number;
}
export const scanRoutePointId = (key: ScanRoutePointKey): string => JSON.stringify([key.puzzle, key.component, key.index]);
export function parseScanRoutePointId(id: string): ScanRoutePointKey | null {
    try {
        const value: unknown = JSON.parse(id);
        if (!Array.isArray(value) || value.length !== 3) return null;
        const [puzzle, component, index] = value;
        return typeof puzzle === 'string' && Number.isInteger(component) && Number.isInteger(index) ? {puzzle, component, index} : null;
    } catch {
        return null;
    }
}

/** 这种扫描组件（ChainedPuzzleType）会不会移动。 */
export const scanComponentMoves = (type: number): boolean => scanCoverageMovableTypes.includes(type);

/** 新路线：在给定房间里左右各一个点、原速。 */
function newScanRoute(roomId: string): NonNullable<MapScanCoverage['route']> {
    return {
        points: [
            {roomId, position: [-2, 0, 0]},
            {roomId, position: [2, 0, 0]}
        ],
        speed: 1
    };
}

/** 给一个组件开始画路线：没写过覆盖的组件用 `preset`（保持扫描自己的范围）。 */
export function withScanRoute(rows: readonly MapScanCoverage[], component: number, roomId: string): MapScanCoverage[] {
    const row = rows.find(item => item.component === component);
    const next: MapScanCoverage = row ? {...row, route: newScanRoute(roomId)} : {component, coverage: 'preset', route: newScanRoute(roomId)};
    return sortRows([...rows.filter(item => item.component !== component), next]);
}
/** 去掉组件的路线：只为路线存在的 `preset` 行整行删掉。 */
export function withoutScanRoute(rows: readonly MapScanCoverage[], component: number): MapScanCoverage[] {
    return sortRows(
        rows.flatMap(item => {
            if (item.component !== component) return [item];
            const {route: _, ...rest} = item;
            return hasScanSettings(rest) ? [rest] : [];
        })
    );
}
/** 在点后插入：默认水平挪 2 米；上下插入只传 Y 偏移，保留 X/Z。 */
export function withRoutePointAdded(
    rows: readonly MapScanCoverage[],
    component: number,
    after: number,
    offset: readonly [number, number, number] = [2, 0, 0]
): MapScanCoverage[] {
    return editRoute(rows, component, route => {
        const base = route.points[Math.min(after, route.points.length - 1)];
        const point: MapScanRoutePoint = {
            roomId: base.roomId,
            position: [base.position[0] + offset[0], base.position[1] + offset[1], base.position[2] + offset[2]]
        };
        return {...route, points: [...route.points.slice(0, after + 1), point, ...route.points.slice(after + 1)]};
    });
}
/** Inspector 与画布使用相同的房间内三维坐标，不投影、不修正高度。 */
export function withRoutePointChanged(rows: readonly MapScanCoverage[], component: number, index: number, point: MapScanRoutePoint): MapScanCoverage[] {
    return editRoute(rows, component, route => ({
        ...route,
        points: route.points.map((current, at) => (at === index ? {roomId: point.roomId, position: [...point.position]} : current))
    }));
}
export function withRoutePointRemoved(rows: readonly MapScanCoverage[], component: number, index: number): MapScanCoverage[] {
    return editRoute(rows, component, route =>
        route.points.length <= scanCoverageMinimumRoutePoints ? route : {...route, points: route.points.filter((_, at) => at !== index)}
    );
}
export function withRouteSpeed(rows: readonly MapScanCoverage[], component: number, speed: number): MapScanCoverage[] {
    return editRoute(rows, component, route => ({...route, speed}));
}

/** 序号 -1 是扫描自己的位置，其余是路线点。 */
export const scanPointAt = (row: MapScanCoverage | undefined, index: number): MapScanRoutePoint | undefined =>
    index === -1 ? row?.position : row?.route?.points[index];

/** 拖动一个路线点（画布上的移动）：换房间或换位置。点不存在就返回 false，不猜。 */
export function moveScanRoutePoint(project: MapProject, key: ScanRoutePointKey, roomId: string, position: readonly number[]): boolean {
    const row = project.scanCoverage?.find(entry => entry.puzzle === key.puzzle)?.rows.find(item => item.component === key.component);
    const point = scanPointAt(row, key.index);
    if (!point || !project.rooms.some(room => room.id === roomId) || position.length !== 3 || !position.every(Number.isFinite)) return false;
    point.roomId = roomId;
    point.position = [position[0], position[1], position[2]];
    return true;
}

/** 路线所属的门：入口扫描引用这个扫描块的区域的入口门。场景扫描或找不到时是 undefined。 */
export function scanRouteDoorId(project: Pick<MapProject, 'zones'>, puzzle: string): string | undefined {
    const zone = project.zones.find(row => {
        const ref = row.nativeFields.ChainedPuzzleToEnter;
        return isRecord(ref) && ref.$ref === 'block' && ref.id === puzzle;
    });
    return zone?.entryDoorId ?? undefined;
}

interface ScanRouteWarning {
    code: 'behind-door' | 'outside-room' | 'wall' | 'off-floor' | 'ground-unverified';
    index: number;
}
/** 作者点原样保留。区域树只能证明先经过哪扇门；渲染几何只能提示地面/墙体，不能证明导航可达。 */
export function scanRouteWarnings(
    project: Pick<MapProject, 'zones' | 'rooms'>,
    puzzle: string,
    route: NonNullable<MapScanCoverage['route']>
): ScanRouteWarning[] {
    const warnings: ScanRouteWarning[] = [];
    const doorId = scanRouteDoorId(project, puzzle),
        doorZone = doorId ? project.zones.find(zone => zone.entryDoorId === doorId) : undefined;
    const zones = new Map(project.zones.map(zone => [zone.id, zone]));
    const rooms = new Map(project.rooms.map(room => [room.id, room]));
    for (const [index, point] of route.points.entries()) {
        const room = rooms.get(point.roomId);
        if (!room) continue; // 缺失引用由既有工程校验拒绝。
        let zone = zones.get(room.zoneId);
        const visited = new Set<string>();
        while (zone && !visited.has(zone.id)) {
            if (zone === doorZone) {
                warnings.push({code: 'behind-door', index});
                break;
            }
            visited.add(zone.id);
            zone = zone.parentZoneId ? zones.get(zone.parentZoneId) : undefined;
        }
        const problem = fixedGroundProblem(room, point.position);
        if (problem)
            warnings.push({code: problem === 'fixed_position_outside' ? 'outside-room' : problem === 'fixed_position_wall' ? 'wall' : 'off-floor', index});
        else if (!placementGround(room)) warnings.push({code: 'ground-unverified', index});
    }
    return warnings;
}

/** 路线长度：同一房间里的相邻两点用房间坐标直接算（与房间落在哪里无关，所以准）；跨房间的段只计段数——
 *  房间在关卡里的落点由游戏生成时决定，编辑器里的摆放算出来的距离不是游戏里的距离。 */
export function scanRouteLength(route: NonNullable<MapScanCoverage['route']>): {metres: number; crossRoom: number} {
    let metres = 0,
        crossRoom = 0;
    for (let index = 1; index < route.points.length; index++) {
        const from = route.points[index - 1],
            to = route.points[index];
        if (from.roomId !== to.roomId) {
            crossRoom++;
            continue;
        }
        metres += Math.hypot(to.position[0] - from.position[0], to.position[1] - from.position[1], to.position[2] - from.position[2]);
    }
    return {metres, crossRoom};
}

/** 工程里全部路线点，按房间给画布画。 */
export function scanRoutePoints(project: Pick<MapProject, 'scanCoverage'>): {key: ScanRoutePointKey; point: MapScanRoutePoint}[] {
    return (project.scanCoverage ?? []).flatMap(entry =>
        entry.rows.flatMap(row => (row.route?.points ?? []).map((point, index) => ({key: {puzzle: entry.puzzle, component: row.component, index}, point})))
    );
}

function editRoute(
    rows: readonly MapScanCoverage[],
    component: number,
    update: (route: NonNullable<MapScanCoverage['route']>) => NonNullable<MapScanCoverage['route']>
): MapScanCoverage[] {
    return rows.map(item => (item.component === component && item.route ? {...item, route: update(item.route)} : item));
}
const sortRows = (rows: MapScanCoverage[]) => rows.sort((a, b) => a.component - b.component);
