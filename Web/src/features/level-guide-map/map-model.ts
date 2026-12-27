import {readOptionalPublicData} from '../../forge/public-data.ts';
import {guideUplinkPointId} from '../../forge/level-guide/guide-uplink.ts';
import {queryOptions} from '@tanstack/react-query';
import {
    GUIDE_DOOR_CLEARANCE,
    guideBoxAxis,
    layoutItemKey,
    layoutItemUses,
    publicLevelLayout,
    separateGuideBoxes,
    type LayoutItem,
    type LayoutZone,
    type PublicLevelLayout
} from '../../forge/level-guide/guide-layout.ts';
import {levelGuideDataRoot, type PublicObject} from '../../forge/level-guide/guide-public.ts';
import {t, getLanguage} from '../../shared/i18n/i18n.ts';
import {readGuideResource} from '../../shared/level-guide/guide-data.ts';
import type {PublicGuideReferences} from '../../forge/level-guide/guide-reference.ts';
import {guideAnimationFile, guideLayers} from '../../forge/level-guide/guide-source.ts';
import type {
    Bounds,
    BulkheadMarker,
    DoorAnchor,
    MapChip,
    MapGroup,
    MapModel,
    MapRelation,
    PlacedDoor,
    PlacedZone,
    Point,
    ZoneFrame,
    ZoneLog,
    ZoneSide
} from './map-types.ts';
import {pathLengths} from './map-types.ts';
import {formatNumber} from './map-format.ts';
import type {RoomTemplates} from './map-terrain.ts';
import {placeTerrainZones, terrainDoorOf, type TerrainPlan} from './map-terrain-place.ts';
import {assignGateCells, cellNumberColor, mapBulkheadIdentities, mapKeyIdentities, objectiveCellLinks} from './map-dependencies.ts';
import {buildMapMechanisms} from './map-mechanisms.ts';
import type {MapStep} from './map-steps.ts';
import {doorMarker} from './map-door.ts';
import type {MissingComponent} from './map-assets.ts';

/** Group the full issue inventory without exposing native prefab names or one row per transform. */
export function groupGuideSceneIssues(issues: readonly MissingComponent[]) {
    const groups = new Map<string, {zone: string | null; kind: string; reason: MissingComponent['reason']; count: number; issues: MissingComponent[]}>();
    for (const issue of issues) {
        const name = (issue.prefab ?? issue.displayName ?? '').toLowerCase();
        const kind =
            issue.kind === 'part'
                ? 'materials'
                : issue.kind === 'piece'
                  ? 'rooms'
                  : issue.kind === 'ground' || issue.kind === 'footprint'
                    ? 'ground'
                    : issue.kind === 'door' || issue.kind === 'route'
                      ? 'doors'
                      : issue.kind === 'terminal'
                        ? 'terminals'
                        : issue.kind === 'generator'
                          ? 'generators'
                          : issue.kind === 'ladder'
                            ? 'ladders'
                            : issue.kind === 'container'
                              ? /locker/i.test(name)
                                  ? 'lockers'
                                  : 'containers'
                              : /hydrostasis|(?:^|_)hsu(?:_|$)/.test(name)
                                ? 'hsu'
                                : /ladder/.test(name)
                                  ? 'ladders'
                                  : /terminal/.test(name)
                                    ? 'terminals'
                                    : /generator/.test(name)
                                      ? 'generators'
                                      : /locker/.test(name)
                                        ? 'lockers'
                                        : /boxweaklock/.test(name)
                                          ? 'containers'
                                          : /(?:submarker|marker|functionmarker)/.test(name)
                                            ? 'markers'
                                            : /sign|poster/.test(name)
                                              ? 'signs'
                                              : /wall/.test(name)
                                                ? 'walls'
                                                : /debris|gravel|rubble/.test(name)
                                                  ? 'debris'
                                                  : /(?:ground|floor)/.test(name)
                                                    ? 'ground'
                                                    : /ceiling|roof/.test(name)
                                                      ? 'ceilings'
                                                      : /pipe/.test(name)
                                                        ? 'pipes'
                                                        : /shelf|storage_open/.test(name)
                                                          ? 'shelves'
                                                          : /crate|box/.test(name)
                                                            ? 'crates'
                                                            : /rock/.test(name)
                                                              ? 'debris'
                                                              : /beam|pillar|column|frame/.test(name)
                                                                ? 'structure'
                                                                : /light|lamp/.test(name)
                                                                  ? 'lights'
                                                                  : /gate|door/.test(name)
                                                                    ? 'doors'
                                                                    : 'furnishings';
        // A connector belongs to both adjacent zones, but its missing items are counted once.
        const zone = issue.zones.length === 1 ? issue.zones[0]! : null,
            key = JSON.stringify([zone, kind, issue.reason]);
        const group = groups.get(key) ?? {zone, kind, reason: issue.reason, count: 0, issues: []};
        group.count += issue.count ?? 1;
        group.issues.push(issue);
        groups.set(key, group);
    }
    return [...groups.values()].sort((a, b) => (a.zone ?? '').localeCompare(b.zone ?? '') || a.kind.localeCompare(b.kind) || a.reason.localeCompare(b.reason));
}

export const generatorAddress = (door: string) => 'generator/' + door;
const itemAddress = (index: number, zone: string) => `item/${index}/${zone}`;

export const layoutQuery = (level: string) =>
    queryOptions({
        queryKey: ['level-guide', 'layout', level],
        queryFn: async ({signal}) => {
            const resource = `${levelGuideDataRoot}/layout/${encodeURIComponent(level)}.json`;
            return readGuideResource(
                resource,
                async () => {
                    const document = await readOptionalPublicData(resource.slice(1), signal);
                    if (document === null) return null;
                    const result = publicLevelLayout.parse(document);
                    if (result.level !== level) throw new Error('Guide layout does not match level');
                    return result;
                },
                signal
            );
        },
        staleTime: Infinity,
        retry: false
    });

/** 动画用的原生波次投影（每扇警报门与任务事件的波次敌群、刷怪规则）；没有这份资料的关卡返回 null，动画按布局里的波次敌群与区域的门演。 */
export const animationQuery = (level: string) =>
    queryOptions({
        queryKey: ['level-guide', 'animation', level],
        queryFn: async ({signal}) => {
            const resource = `${levelGuideDataRoot}/animation/${encodeURIComponent(level)}.json`;
            return readGuideResource(
                resource,
                async () => {
                    const document = await readOptionalPublicData(resource.slice(1), signal);
                    if (document === null) return null;
                    const result = guideAnimationFile.parse(document);
                    if (result.level !== level) throw new Error('Guide animation data does not match level');
                    return result;
                },
                signal
            );
        },
        staleTime: Infinity,
        retry: false
    });

/** 区域矩形内部的排版尺寸（画布坐标，随缩放一起缩放）。 */
const ZONE_PAD = 12;
const LABEL_FONT = 18;
/** 为标题、终端与日志行留白；设备和物品逐格排在下方。 */
const ZONE_HEADING = 224,
    MARKER_SLOT = 128,
    MARKER_PITCH = 160;

/** 一组物品在某个候选区域里至少会生成几个：其余候选区都装满上限后剩下的必然落在这里。
 *  只有一个候选区时就是全部数量；没有每区上限时视为可以全部挤进其他区域。 */
/** 位置随机、本代采集也不记录的推进物品（电池、钥匙卡）：只画到候选区。任务物品与任务装置仍只按采集位置画。 */
const isZoneLevelItem = (item: Pick<LayoutItem, 'kind'>) => item.kind === 'power-cell' || item.kind === 'keycard';

function guaranteedInZone(item: Pick<LayoutItem, 'count' | 'maxPerZone' | 'zones'>): number {
    if (item.zones.length <= 1) return item.count;
    return Math.max(0, item.count - (item.zones.length - 1) * (item.maxPerZone ?? item.count));
}

/** 攻略路线走进一个候选区域时按几块计：原生只给总数和每区上限，不给每区的实际数量，
 *  所以按平均分布取整，不低于必有的数量，不超过每区上限，至少一块；只有一个候选区时就是全部。
 *  这样一个区域不会被算出比平均更多的物品（7 块分在 6 个区、每区最多 2 块时，每区按 1 块计）。 */
export function plannedPerZone(item: Pick<LayoutItem, 'count' | 'maxPerZone' | 'zones'>): number {
    if (item.zones.length <= 1) return item.count;
    return Math.min(item.maxPerZone ?? item.count, Math.max(guaranteedInZone(item), Math.floor(item.count / item.zones.length), 1));
}

/** 静态维度只有一个原生合成的区域（编号 0、没有门），按维度称呼，不叫「ZONE 0」。 */
export const isStaticZone = (zone: Pick<LayoutZone, 'dimension' | 'sources'>) =>
    zone.dimension !== 0 &&
    zone.sources.some(source => source.kind === 'datablock' && source.block === 'Dimension' && source.field === 'DimensionData.IsStaticDimension');
/** 维度的称呼：0 是现实。 */
export const dimensionName = (dimension: number) =>
    dimension === 0 ? t('levelGuide.levelGuideMap.reality') : t('levelGuide.levelGuideMap.dimension', {number: formatNumber(dimension)});
/** 区域的称呼：「ZONE 112」，静态维度的唯一区域用维度名。 */
export const zoneTitle = (zone: Pick<LayoutZone, 'zone' | 'dimension' | 'sources'>) =>
    isStaticZone(zone) ? dimensionName(zone.dimension) : t('levelGuide.object.zone', {zone: formatNumber(zone.zone)});

/** 按等宽字体估算标签宽度，决定矩形里放「ZONE 112」「112」还是什么都不放。 */
function zoneLabel(zone: LayoutZone, width: number): string {
    if (isStaticZone(zone)) return zoneTitle(zone);
    const room = width - ZONE_PAD * 2 - 18,
        full = 'ZONE ' + zone.zone,
        short = String(zone.zone);
    const glyph = LABEL_FONT * 0.62;
    return full.length * glyph <= room ? full : short.length * glyph <= room + 18 ? short : '';
}

/** 区域里一行放得下几个物品图标，放不下的合成「+N」。 */
function chipCapacity(zone: Pick<PlacedZone, 'contentBounds'>) {
    return Math.max(1, Math.floor((zone.contentBounds.width - ZONE_PAD * 2 + 16) / (MARKER_SLOT + 16)));
}

/** 这一关的日志按区域分好：位置只写了区域号，取现实维度里这个编号的区域（其他维度同号的区域不算，日志资料不分维度）。 */
function zoneLogs(layout: PublicLevelLayout, references: PublicGuideReferences | undefined): Map<string, ZoneLog[]> {
    const result = new Map<string, ZoneLog[]>();
    const names = new Map(references?.achievements.map(achievement => [achievement.id, achievement.name]) ?? []);
    for (const log of references?.logs ?? [])
        for (const location of log.locations) {
            if (location.expedition !== layout.level) continue;
            for (const number of location.zoneNumbers) {
                const zone = layout.zones.find(entry => entry.dimension === 0 && entry.zone === number);
                if (!zone) continue;
                const list = result.get(zone.address) ?? [];
                if (!list.some(entry => entry.id === log.id))
                    list.push({
                        id: log.id,
                        filename: location.filename,
                        readCommand: location.readCommand,
                        achievements: log.achievementIds.map(id => names.get(id) ?? id)
                    });
                result.set(zone.address, list);
            }
        }
    return result;
}

const middle = (box: Bounds): Point => ({x: box.x + box.width / 2, y: box.y + box.height / 2});
const normal: Record<ZoneSide, Point> = {left: {x: -1, y: 0}, right: {x: 1, y: 0}, top: {x: 0, y: -1}, bottom: {x: 0, y: 1}};
const opposite: Record<ZoneSide, ZoneSide> = {left: 'right', right: 'left', top: 'bottom', bottom: 'top'};
const ROUTE_MARGIN = GUIDE_DOOR_CLEARANCE;
const routePoint = (points: readonly Point[], at: number): Point => {
    const lengths = pathLengths(points),
        distance = Math.max(0, Math.min(lengths.at(-1)!, at));
    const index = Math.max(0, lengths.findIndex(length => length >= distance) - 1),
        a = points[index]!,
        b = points[index + 1] ?? a;
    const u = (distance - lengths[index]!) / (lengths[index + 1]! - lengths[index]! || 1);
    return {x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u};
};
/** 正交门通道避开所有其他区域；短直连优先，只有必要时才在区域间的空隙绕行。 */
function guideDoorRoute(exit: DoorAnchor, entry: DoorAnchor, boxes: readonly Bounds[], reserved: readonly (readonly Point[])[] = []): Point[] {
    const obstacles = boxes.map(box => ({
        x: box.x - ROUTE_MARGIN,
        y: box.y - ROUTE_MARGIN,
        width: box.width + ROUTE_MARGIN * 2,
        height: box.height + ROUTE_MARGIN * 2
    }));
    const segments = reserved.flatMap(path => path.slice(1).map((b, index) => [path[index]!, b] as const));
    const clear = (a: Point, b: Point) =>
        !obstacles.some(
            box =>
                Math.min(a.x, b.x) < box.x + box.width - 1e-6 &&
                Math.max(a.x, b.x) > box.x + 1e-6 &&
                Math.min(a.y, b.y) < box.y + box.height - 1e-6 &&
                Math.max(a.y, b.y) > box.y + 1e-6
        ) &&
        !segments.some(
            ([c, d]) =>
                (a.x === b.x &&
                    c.x === d.x &&
                    a.x === c.x &&
                    Math.min(Math.max(a.y, b.y), Math.max(c.y, d.y)) - Math.max(Math.min(a.y, b.y), Math.min(c.y, d.y)) > 1e-6) ||
                (a.y === b.y &&
                    c.y === d.y &&
                    a.y === c.y &&
                    Math.min(Math.max(a.x, b.x), Math.max(c.x, d.x)) - Math.max(Math.min(a.x, b.x), Math.min(c.x, d.x)) > 1e-6)
        );
    const finish = (points: Point[]) =>
        [exit.point, ...points, entry.point].filter((point, index, list) => !index || point.x !== list[index - 1]!.x || point.y !== list[index - 1]!.y);
    const from = exit.outside,
        to = entry.outside;
    if ((Math.abs(exit.point.x - entry.point.x) < 1e-6 || Math.abs(exit.point.y - entry.point.y) < 1e-6) && clear(from, to)) return [exit.point, entry.point];
    for (const path of [
        [from, {x: to.x, y: from.y}, to],
        [from, {x: from.x, y: to.y}, to]
    ])
        if (path.slice(1).every((b, index) => clear(path[index]!, b))) return finish(path);
    const rails = segments.flatMap(([a, b]) => [a, b]);
    const xs = [
        ...new Set([from.x, to.x, ...obstacles.flatMap(box => [box.x, box.x + box.width]), ...rails.flatMap(point => [point.x - 16, point.x + 16])])
    ].sort((a, b) => a - b);
    const ys = [
            ...new Set([from.y, to.y, ...obstacles.flatMap(box => [box.y, box.y + box.height]), ...rails.flatMap(point => [point.y - 16, point.y + 16])])
        ].sort((a, b) => a - b),
        columns = xs.length;
    const start = ys.indexOf(from.y) * columns + xs.indexOf(from.x),
        end = ys.indexOf(to.y) * columns + xs.indexOf(to.x);
    const point = (node: number): Point => ({x: xs[node % columns]!, y: ys[Math.floor(node / columns)]!});
    const open = [start],
        cost = new Map([[start, 0]]),
        previous = new Map<number, number>();
    while (open.length) {
        open.sort(
            (a, b) =>
                cost.get(a)! +
                    Math.abs(point(a).x - to.x) +
                    Math.abs(point(a).y - to.y) -
                    (cost.get(b)! + Math.abs(point(b).x - to.x) + Math.abs(point(b).y - to.y)) || a - b
        );
        const node = open.shift()!;
        if (node === end) {
            const path = [point(end)];
            let at = end;
            while (previous.has(at)) {
                at = previous.get(at)!;
                path.push(point(at));
            }
            return finish(path.reverse());
        }
        const col = node % columns,
            row = Math.floor(node / columns),
            a = point(node);
        for (const next of [
            ...(col ? [node - 1] : []),
            ...(col + 1 < columns ? [node + 1] : []),
            ...(row ? [node - columns] : []),
            ...(row + 1 < ys.length ? [node + columns] : [])
        ]) {
            const b = point(next);
            if (!clear(a, b)) continue;
            const value = cost.get(node)! + Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
            if (value >= (cost.get(next) ?? Infinity)) continue;
            cost.set(next, value);
            previous.set(next, node);
            if (!open.includes(next)) open.push(next);
        }
    }
    throw Error('Guide door has no clear connector');
}

/** 分隔矩形之间的门通道也是所属区域的可行走面积，容纳门前四人扫描站位。 */
export const GUIDE_PASSAGE_WIDTH = 128;

/** 门牌也要完全落在区间空隙内；避开轮廓拐角时选距离通道中点最近的合法位置。 */
function guideDoorPoint(path: Point[], info: NonNullable<LayoutZone['door']>, side: ZoneSide, boxes: readonly Bounds[]) {
    const lengths = pathLengths(path),
        half = lengths.at(-1)! / 2,
        offset = doorMarker(info, {x: 0, y: 0}, side).bounds;
    const candidates = [half];
    for (let index = 1; index < path.length; index++) {
        const a = path[index - 1]!,
            b = path[index]!,
            horizontal = a.y === b.y,
            axis = horizontal ? 'x' : 'y',
            cross = horizontal ? 'y' : 'x';
        const size = horizontal ? 'width' : 'height',
            crossSize = horizontal ? 'height' : 'width',
            min = Math.min(a[axis], b[axis]),
            max = Math.max(a[axis], b[axis]);
        candidates.push((lengths[index - 1]! + lengths[index]!) / 2);
        for (const box of boxes) {
            if (a[cross] + offset[cross] + offset[crossSize] <= box[cross] || a[cross] + offset[cross] >= box[cross] + box[crossSize]) continue;
            for (const coordinate of [box[axis] - offset[axis] - offset[size] - 1, box[axis] + box[size] - offset[axis] + 1]) {
                if (coordinate >= min && coordinate <= max) candidates.push(lengths[index - 1]! + Math.abs(coordinate - a[axis]));
            }
        }
    }
    for (const at of candidates.sort((a, b) => Math.abs(a - half) - Math.abs(b - half) || a - b)) {
        const point = routePoint(path, at),
            box = {...offset, x: point.x + offset.x, y: point.y + offset.y};
        if (!boxes.some(zone => box.x < zone.x + zone.width && box.x + box.width > zone.x && box.y < zone.y + zone.height && box.y + box.height > zone.y))
            return {point, at};
    }
    throw Error('Guide door marker has no space in its connector');
}

/** 2D 的区域、门、内容内区与命中范围只在模型层生成。
 *  有实机地形时直接用真实楼层：原生占地轮廓、原生门位置与楼层路线、原生坐标，一律不挪动、不放大；
 *  地形里没有任何位置的静态维度另起一组示意框。没有地形时才用 DataBlock 示意矩形分隔排开。 */
function guideGeometry(layout: PublicLevelLayout, heights: Map<string, number>, nativePlan?: TerrainPlan, templates?: RoomTemplates) {
    // 模板尺寸是米，placement 是示意格；不能把模板的 64 米直接当作 64 个画布单位。
    // 未导入地形的示意图使用同一尺度，不随是否传入房间目录改变。
    const room = [280, 320] as const;
    const schematic = (zone: LayoutZone): ZoneFrame => {
        const width = Math.max(280, zone.placement.w * room[0]!),
            height = Math.max(heights.get(zone.address) ?? 0, zone.placement.h * room[1]!);
        const bounds = {x: zone.placement.x * room[0]! - width / 2, y: -zone.placement.y * room[1]! - height / 2, width, height};
        return {zone, ...bounds, contentBounds: bounds, rooms: [bounds], ...(nativePlan ? {placeholder: true} : {})};
    };
    return nativePlan ? terrainGeometry(layout, nativePlan, heights, schematic) : schematicGeometry(layout, schematic);
}

function terrainGeometry(layout: PublicLevelLayout, nativePlan: TerrainPlan, heights: Map<string, number>, schematic: (zone: LayoutZone) => ZoneFrame) {
    const source = placeTerrainZones(layout.zones, nativePlan, heights),
        banded = new Set(nativePlan.groups.map(group => group.dimension));
    // 地形里没有任何位置的区域（静态维度）各成一组示意框，排在实机楼层下方，不混进真实坐标。
    const groups = [...source.groups],
        extra: ZoneFrame[] = [];
    let top = Math.max(0, ...nativePlan.groups.map(group => group.y + group.height)) + 180;
    for (const zone of source.unplaced) {
        const frame = schematic(zone),
            bounds = {x: 48, y: top + 64, width: frame.width, height: frame.height};
        extra.push({...frame, ...bounds, contentBounds: bounds, rooms: [bounds]});
        groups.push({dimension: zone.dimension, x: 0, y: top, width: bounds.width + 96, height: bounds.height + 112});
        top += bounds.height + 112 + 180;
    }
    const zones = [...source.zones, ...extra],
        placed = new Map(zones.map(box => [box.zone.address, box]));
    const nativePoints = new Map<string, Point>();
    const rows = [
        ...nativePlan.terrain.objects,
        ...nativePlan.terrain.points,
        ...(nativePlan.terrain.uplinkBindings?.pairs ?? []).flatMap(pair =>
            [pair.sender, pair.receiver].map(terminal => ({
                id: guideUplinkPointId(nativePlan.terrain.generationId, terminal.nativePath),
                zoneId: terminal.zone,
                position: terminal.position
            }))
        )
    ];
    for (const row of rows) {
        const zone = placed.get(row.zoneId ?? '')?.zone;
        if (zone && banded.has(zone.dimension)) nativePoints.set(row.id, nativePlan.project(zone.dimension, row.position[0], row.position[2]));
    }
    for (const door of source.doors.values()) {
        const native = terrainDoorOf(nativePlan.terrain, placed.get(door.zone)!.zone);
        if (native) nativePoints.set(native.id, door.point);
    }
    const plan: TerrainPlan = {
        ...nativePlan,
        groups,
        zones: new Map(zones.map(box => [box.zone.address, box.rooms])),
        project: (dimension, x, z) =>
            banded.has(dimension) ? nativePlan.project(dimension, x, z) : middle(extra.find(box => box.zone.dimension === dimension)!.contentBounds)
    };
    return {zones, doors: source.doors, groups, unplaced: source.unplaced, plan, nativePoints};
}

function schematicGeometry(layout: PublicLevelLayout, schematic: (zone: LayoutZone) => ZoneFrame) {
    const frames = layout.zones.map(schematic),
        originals = new Map(frames.map(box => [box.zone.address, box]));
    const sideOf = (child: ZoneFrame, parent: ZoneFrame): ZoneSide => {
        const a = middle(child),
            b = middle(parent);
        return guideBoxAxis(parent, child) === 'x' ? (a.x >= b.x ? 'left' : 'right') : a.y >= b.y ? 'top' : 'bottom';
    };
    const fallback: Record<string, ZoneSide> = {left: 'right', right: 'left', forward: 'bottom', backward: 'top'};
    const connections = frames
        .filter(box => box.zone.door)
        .map(child => {
            const parent = originals.get(child.zone.parent ?? '');
            return {child, parent, side: fallback[child.zone.placement.from] ?? (parent ? sideOf(child, parent) : 'bottom'), entry: 0.5, exit: 0.5};
        });
    const separated = separateGuideBoxes(
        frames.map(box => ({...box, width: Math.max(box.width, 280)})),
        connections.flatMap(({child, parent, side, entry, exit}) =>
            parent ? [{child: child.zone.address, parent: parent.zone.address, side, entry, exit}] : []
        )
    );
    const shifts = new Map<number, Point>();
    let left = 48;
    for (const dimension of [...new Set(separated.map(box => box.zone.dimension))].sort((a, b) => a - b)) {
        const members = separated.filter(box => box.zone.dimension === dimension),
            minX = Math.min(...members.map(box => box.x)),
            minY = Math.min(...members.map(box => box.y));
        shifts.set(dimension, {x: left - minX, y: 64 - minY});
        left += Math.max(...members.map(box => box.x + box.width)) - minX + 180;
    }
    const boxes = separated.map(box => {
        const shift = shifts.get(box.zone.dimension)!,
            bounds = {x: box.x + shift.x, y: box.y + shift.y, width: box.width, height: box.height};
        return {...box, ...bounds, contentBounds: bounds, rooms: [bounds]};
    });
    const placed = new Map(boxes.map(box => [box.zone.address, box])),
        anchors = new Map<string, DoorAnchor>();
    const slots = new Map<string, string[]>();
    for (const {child, parent, side} of connections)
        for (const [zone, edge] of [[child.zone.address, side], ...(parent ? [[parent.zone.address, opposite[side]] as const] : [])] as const) {
            const key = zone + '|' + edge,
                list = slots.get(key) ?? [];
            list.push(child.zone.door!.address);
            slots.set(key, list);
        }
    for (const {child, parent, side, entry, exit} of connections) {
        const anchor = (address: string, side: ZoneSide, fraction: number) => {
            const list = slots.get(address + '|' + side)!;
            if (list.length > 1) fraction = (list.indexOf(child.zone.door!.address) + 1) / (list.length + 1);
            const box = placed.get(address)!,
                vertical = side === 'left' || side === 'right',
                at = middle(box),
                direction = normal[side];
            const point = {
                x: vertical ? at.x + (direction.x * box.width) / 2 : box.x + box.width * fraction,
                y: vertical ? box.y + box.height * fraction : at.y + (direction.y * box.height) / 2
            };
            anchors.set(address + '|' + child.zone.door!.address, {
                point,
                outside: {x: point.x + direction.x * ROUTE_MARGIN, y: point.y + direction.y * ROUTE_MARGIN},
                side
            });
        };
        anchor(child.zone.address, side, entry);
        if (parent) anchor(parent.zone.address, opposite[side], exit);
    }
    const doors = new Map<string, PlacedDoor>();
    for (const {child, parent} of connections) {
        const address = child.zone.door!.address,
            entry = anchors.get(child.zone.address + '|' + address)!,
            exit = parent ? anchors.get(parent.zone.address + '|' + address)! : null;
        const path = exit
                ? guideDoorRoute(
                      exit,
                      entry,
                      boxes,
                      [...doors.values()].flatMap(door => (door.link ? [door.link] : []))
                  )
                : [entry.outside, entry.point],
            lengths = pathLengths(path);
        const {point, at} = exit ? guideDoorPoint(path, child.zone.door!, entry.side, boxes) : {point: entry.outside, at: 0};
        const index = lengths.findIndex(length => length >= at);
        path.splice(index, 0, point);
        doors.set(address, {address, zone: child.zone.address, parent: parent?.zone.address ?? null, point, side: entry.side, entry, exit, link: path});
    }
    const groups: MapGroup[] = [...new Set(boxes.map(box => box.zone.dimension))].map(dimension => {
        const members = boxes.filter(box => box.zone.dimension === dimension),
            y = Math.min(...members.map(box => box.y)) - 64;
        const x = Math.min(...members.map(box => box.x)) - 48;
        return {
            dimension,
            x,
            y,
            width: Math.max(...members.map(box => box.x + box.width)) + 48 - x,
            height: Math.max(...members.map(box => box.y + box.height)) + 48 - y
        };
    });
    return {zones: boxes, doors, groups, unplaced: [] as LayoutZone[], plan: undefined, nativePoints: new Map<string, Point>()};
}

/** 没有坐标的标记在区域空旷矩形里的格子：标题行以下逐行居中排开。
 *  真实楼层上标题行按区域高度收窄，并跳过离原生设备不足一格的位置；放不下时往下续行，不叠在一起。 */
function markerSlots(area: Bounds, count: number): Point[] {
    if (!count) return [];
    const capacity = chipCapacity({contentBounds: area}),
        rows = Math.ceil(count / capacity);
    const firstY = area.y + ZONE_HEADING + Math.max(MARKER_SLOT / 2, (area.height - ZONE_HEADING - rows * MARKER_PITCH) / 2 + MARKER_PITCH / 2);
    return Array.from({length: count}, (_, index) => {
        const row = Math.floor(index / capacity),
            slot = index % capacity,
            slots = Math.min(capacity, count - row * capacity),
            rowWidth = slots * MARKER_SLOT + (slots - 1) * 16;
        return {x: area.x + (area.width - rowWidth) / 2 + MARKER_SLOT / 2 + slot * (MARKER_SLOT + 16), y: firstY + row * MARKER_PITCH};
    });
}
/** 真实楼层上的格子：先排在空旷矩形里（标题行以下），不够再排进这个区域的其他房间；离原生设备不足一格的位置跳过。
 *  格距放不下时逐步收紧，始终落在这个区域的真实房间里，不排到墙外。 */
function floorSlots(area: Bounds, rooms: readonly Bounds[], count: number, avoid: readonly Point[]): Point[] {
    if (!count) return [];
    const heading = Math.min(ZONE_HEADING, area.height * 0.3),
        centre = middle(area);
    for (const scale of [1, 0.75, 0.55, 0.4]) {
        const slot = MARKER_SLOT * scale,
            pitchX = (MARKER_SLOT + 16) * scale,
            pitchY = MARKER_PITCH * scale,
            half = slot / 2;
        const clear = (point: Point, taken: readonly Point[]) =>
            [...avoid, ...taken].every(other => Math.abs(other.x - point.x) >= slot || Math.abs(other.y - point.y) >= slot);
        const grid = (box: Bounds, top: number) => {
            const columns = Math.floor((box.width - slot) / pitchX) + 1,
                lines = Math.floor((box.height - top - slot) / pitchY) + 1;
            if (columns < 1 || lines < 1) return [];
            const x0 = box.x + (box.width - (columns - 1) * pitchX) / 2,
                y0 = box.y + top + half + (box.height - top - slot - (lines - 1) * pitchY) / 2;
            return Array.from({length: columns * lines}, (_, index) => ({x: x0 + (index % columns) * pitchX, y: y0 + Math.floor(index / columns) * pitchY}));
        };
        const inner = grid(area, heading);
        const outer = rooms
            .flatMap(room => grid(room, 0))
            .filter(point => !(point.x > area.x && point.x < area.x + area.width && point.y > area.y && point.y < area.y + area.height))
            .sort((a, b) => Math.hypot(a.x - centre.x, a.y - centre.y) - Math.hypot(b.x - centre.x, b.y - centre.y));
        const result: Point[] = [];
        for (const point of [...inner, ...outer]) {
            if (result.length === count) break;
            if (clear(point, result)) result.push(point);
        }
        if (result.length === count) return result;
    }
    // 区域小到连最紧的格子都放不下：在空旷矩形中线上等距排开（可能重叠，但不出墙）。
    return Array.from({length: count}, (_, index) => ({x: area.x + (area.width * (index + 1)) / (count + 1), y: centre.y}));
}

/** 有实机地形时区域、门与原生设备都是真实楼层；缺地形时用 DataBlock 示意矩形和同源门通道。 */
export function buildMapModel(layout: PublicLevelLayout, references?: PublicGuideReferences, plan?: TerrainPlan, templates?: RoomTemplates): MapModel {
    const keyIdentities = mapKeyIdentities(layout);
    const mechanismData = buildMapMechanisms(layout),
        mechanisms = mechanismData.markers;
    const fixedMarkers = guideFixedMarkers({plan});
    const bulkheadCount = (zone: string) =>
        layout.bulkheads.keys.filter(key => key.zones.includes(zone)).length +
        layout.bulkheads.controllers.filter(controller => controller.zone === zone).length;
    const progressionCount = (zone: string) =>
        layout.items.filter(item => isZoneLevelItem(item) && item.zones.includes(zone)).length +
        layout.zones.filter(entry => entry.door?.lock.kind === 'generator' && entry.door.lock.zone === zone).length;
    const minimumHeights = new Map(
        layout.zones.map(zone => {
            const count =
                mechanisms.filter(marker => marker.zone === zone.address).length +
                bulkheadCount(zone.address) +
                progressionCount(zone.address) +
                fixedMarkers.filter(marker => marker.zoneId === zone.address).length;
            const rooms = plan?.zones.get(zone.address) ?? [],
                width = Math.max(280, rooms.length ? Math.max(...rooms.map(room => room.x + room.width)) - Math.min(...rooms.map(room => room.x)) : 0);
            const capacity = chipCapacity({contentBounds: {x: 0, y: 0, width, height: 0}});
            return [zone.address, Math.max(244, ZONE_HEADING + ZONE_PAD * 2 + Math.ceil(count / capacity) * MARKER_PITCH)];
        })
    );
    // 实机地形局部缺失时只标出缺口：没有占地的区域是占位框，没有任何真实位置的区域不上图（unplaced），没有地形路线的门断开路线。
    const geometry = guideGeometry(layout, minimumHeights, plan, templates),
        {doors, groups, unplaced} = geometry;
    const zones: PlacedZone[] = geometry.zones.map(frame => ({...frame, label: zoneLabel(frame.zone, frame.contentBounds.width)}));
    const byAddress = new Map(zones.map(zone => [zone.zone.address, zone]));
    const points = new Map<string, Point>(
        zones.map(placed => [
            placed.zone.address,
            {x: placed.contentBounds.x + placed.contentBounds.width / 2, y: placed.contentBounds.y + placed.contentBounds.height / 2}
        ])
    );
    for (const door of doors.values()) points.set(door.address, door.point);
    // Object identity disambiguates identical X/Z positions on different floors or in different zones.
    for (const [address, point] of geometry.nativePoints) points.set(address, point);

    // 一条任务原生身份只画一次；缺失项、候选区域和同类模型都不提供坐标。
    const chips: MapChip[] = [];
    const tasks = geometry.plan?.terrain.taskLocations,
        missing = new Set(tasks?.missing.map(row => row.itemKey));
    const itemKeys = layout.items.map(layoutItemKey),
        usedAddresses = new Set<string>();
    for (const taskLocation of tasks?.locations ?? []) {
        const itemIndex = layout.items.findIndex(
            (item, index) => item.target === taskLocation.target && taskLocation.itemKeys.includes(itemKeys[index]!) && !missing.has(itemKeys[index]!)
        );
        const placed = byAddress.get(taskLocation.zoneId);
        if (itemIndex < 0 || !placed || !geometry.plan?.origins.has(placed.zone.dimension)) continue;
        const item = layout.items[itemIndex]!,
            zone = taskLocation.zoneId,
            base = itemAddress(itemIndex, zone);
        const address = usedAddresses.has(base) ? base + '/task/' + encodeURIComponent(taskLocation.nativePath) : base;
        usedAddresses.add(base);
        const point = geometry.plan.project(placed.zone.dimension, taskLocation.position[0], taskLocation.position[2]);
        chips.push({
            address,
            kind: item.kind,
            ...(item.objectiveKind ? {objectiveKind: item.objectiveKind} : {}),
            ...(item.kind === 'keycard' ? {keyIdentity: keyIdentities.get(item.target)} : {}),
            zone,
            itemIndex,
            taskLocation,
            position: taskLocation.position,
            point,
            count: 1,
            guaranteed: 1,
            certain: true,
            overflow: 0
        });
        points.set(address, point);
        if (taskLocation.terrainObjectId) points.set(taskLocation.terrainObjectId, point);
    }
    // 区域级图标（下面按区排进格子）：原生只给候选区的推进物品，每个候选区一个；只有一个候选区才算确定在这里。
    const gridChips = new Set<MapChip>();
    const located = new Set(chips.flatMap(chip => (chip.itemIndex === undefined ? [] : [chip.itemIndex])));
    layout.items.forEach((item, itemIndex) => {
        if (!isZoneLevelItem(item) || located.has(itemIndex)) return;
        const guaranteed = guaranteedInZone(item);
        for (const zone of item.zones)
            if (byAddress.has(zone)) {
                const chip: MapChip = {
                    address: itemAddress(itemIndex, zone),
                    kind: item.kind,
                    ...(item.objectiveKind ? {objectiveKind: item.objectiveKind} : {}),
                    ...(item.kind === 'keycard' ? {keyIdentity: keyIdentities.get(item.target)} : {}),
                    zone,
                    itemIndex,
                    point: {x: 0, y: 0},
                    count: Math.min(item.count, item.maxPerZone ?? item.count),
                    guaranteed,
                    certain: item.zones.length === 1,
                    overflow: 0
                };
                chips.push(chip);
                gridChips.add(chip);
            }
    });
    // 门锁发电机在门外的来源区（原生门锁数据）；采集到这扇门的电源外键时画在原件位置，否则是区域级图标。
    const powerOf = new Map(
        (geometry.plan?.terrain.doors ?? []).flatMap(door => {
            const power = door.snapshot?.powerRequirement,
                id = power?.status === 'observed' ? power.value?.terrainObjectId : undefined;
            return door.guideDoor && id ? [[door.guideDoor.address, id] as const] : [];
        })
    );
    for (const zone of layout.zones) {
        if (zone.door?.lock.kind !== 'generator' || !byAddress.has(zone.door.lock.zone)) continue;
        const address = generatorAddress(zone.door.address),
            id = powerOf.get(zone.door.address),
            point = id ? geometry.nativePoints.get(id) : undefined;
        const position = id ? geometry.plan?.terrain.objects.find(object => object.id === id)?.position : undefined;
        const chip: MapChip = {
            address,
            kind: 'generator',
            zone: zone.door.lock.zone,
            doorAddress: zone.door.address,
            point: point ?? {x: 0, y: 0},
            ...(point && position ? {position} : {}),
            count: 1,
            guaranteed: 1,
            certain: true,
            overflow: 0
        };
        chips.push(chip);
        if (point) points.set(address, point);
        else gridChips.add(chip);
    }

    const bulkheadMarkers: BulkheadMarker[] = [],
        perBulkheadZone = new Map<string, BulkheadMarker[]>();
    const addBulkhead = (marker: BulkheadMarker) => {
        const list = perBulkheadZone.get(marker.zone) ?? [];
        list.push(marker);
        perBulkheadZone.set(marker.zone, list);
        bulkheadMarkers.push(marker);
    };
    layout.bulkheads.keys.forEach((key, index) =>
        key.zones.forEach(zone => {
            if (byAddress.has(zone))
                addBulkhead({address: `bulkhead-key/${index}/${zone}`, kind: 'key', zone, index, certain: key.zones.length === 1, point: {x: 0, y: 0}});
        })
    );
    layout.bulkheads.controllers.forEach((controller, index) => {
        if (controller.zone && byAddress.has(controller.zone))
            addBulkhead({address: `bulkhead-dc/${index}`, kind: 'dc', zone: controller.zone, index, certain: true, point: {x: 0, y: 0}});
    });
    for (const placed of zones) {
        const nativeMarkers = mechanisms.filter(marker => marker.zone === placed.zone.address),
            bulkheads = perBulkheadZone.get(placed.zone.address) ?? [];
        const extra = fixedMarkers.filter(marker => marker.zoneId === placed.zone.address);
        // 任务物件始终保留精确位置；区域级图标与其他说明标记参与格子排版。
        const real = !!placed.outline;
        const anchored = real
            ? new Map(
                  extra.flatMap(marker => {
                      const point = geometry.nativePoints.get(marker.id);
                      return point ? [[marker.id, point] as const] : [];
                  })
              )
            : new Map<string, Point>();
        const zoneChips = [...gridChips].filter(chip => chip.zone === placed.zone.address);
        const gridded = [
            ...zoneChips.map(chip => chip.address),
            ...nativeMarkers.map(marker => marker.address),
            ...bulkheads.map(marker => marker.address),
            ...extra.filter(marker => !anchored.has(marker.id)).map(marker => marker.id)
        ];
        const slots = real
            ? floorSlots(placed.contentBounds, placed.rooms, gridded.length, [
                  ...anchored.values(),
                  ...chips.filter(chip => chip.zone === placed.zone.address && !gridChips.has(chip)).map(chip => chip.point)
              ])
            : markerSlots(placed.contentBounds, gridded.length);
        const pointOf = (address: string) => anchored.get(address) ?? slots[gridded.indexOf(address)]!;
        for (const chip of zoneChips) {
            chip.point = pointOf(chip.address);
            points.set(chip.address, chip.point);
        }
        for (const marker of nativeMarkers) {
            marker.point = pointOf(marker.address);
            points.set(marker.address, marker.point);
        }
        for (const marker of bulkheads) {
            marker.point = pointOf(marker.address);
            points.set(marker.address, marker.point);
        }
        for (const marker of extra) points.set(marker.id, pointOf(marker.id));
    }
    const bulkheadLinks: MapModel['bulkheadLinks'] = [];
    // 通用钥匙没有原生设备配对；key-dc 连线由 guideBulkheadPlan 按当前路线的实际插入生成。
    for (const marker of bulkheadMarkers.filter(entry => entry.kind === 'dc'))
        for (const gate of layout.bulkheads.controllers[marker.index]!.gates) {
            const to = points.get(gate);
            if (to)
                bulkheadLinks.push({
                    id: `bulkhead-link/${marker.address}/${gate}`,
                    source: marker.address,
                    target: gate,
                    from: marker.point,
                    to,
                    kind: 'dc-gate',
                    certain: true
                });
        }
    const bulkheadGates = new Set(bulkheadLinks.filter(link => link.kind === 'dc-gate').map(link => link.target));

    // 只连有来源的直接用途；“本层目标”是分组，不制造一个地图终点。
    // 通用电池能插任何一台门锁发电机：电池 → 发电机按搬运建议的编号连一条不确定线（不是原生消费关系），发电机 → 门是原生门锁。
    const relations: MapRelation[] = [];
    const {assignments: cellAssignments} = assignGateCells(layout);
    for (const assignment of cellAssignments) {
        const receiver = chips.find(candidate => candidate.kind === 'generator' && candidate.doorAddress === assignment.door);
        if (receiver) receiver.cellNumbers = [...(receiver.cellNumbers ?? []), assignment.number];
        for (const zone of assignment.zones) {
            const chip = chips.find(candidate => candidate.kind === 'power-cell' && candidate.itemIndex === assignment.item && candidate.zone === zone);
            if (!chip) continue;
            chip.cellNumbers = [...(chip.cellNumbers ?? []), assignment.number];
            if (receiver)
                relations.push({
                    id: `cell-link/${assignment.number}/${chip.address}`,
                    source: chip.address,
                    target: receiver.address,
                    itemIndex: chip.itemIndex,
                    from: chip.point,
                    to: receiver.point,
                    certain: false,
                    kind: 'power-cell',
                    cellNumber: assignment.number,
                    color: cellNumberColor(assignment.number)
                });
        }
    }
    const objectiveLinks = objectiveCellLinks(layout);
    for (const chip of chips) {
        if (chip.kind === 'objective-item') continue;
        if (chip.kind === 'power-cell' && chip.itemIndex !== undefined) {
            for (const {consumer} of objectiveLinks.filter(entry => entry.item === chip.itemIndex && entry.zone === chip.zone))
                for (const receiver of chips.filter(candidate => candidate.itemIndex === consumer.item && candidate.zone === consumer.zone))
                    relations.push({
                        id: 'relation-' + chip.address + '-' + receiver.address,
                        source: chip.address,
                        target: receiver.address,
                        // 来源固定不代表消费者也固定：配送任务的发电机也可能在多个候选区择一生成。
                        itemIndex: chip.itemIndex,
                        from: chip.point,
                        to: receiver.point,
                        certain: chip.certain && receiver.certain,
                        kind: chip.kind
                    });
            continue;
        }
        const target = chip.kind === 'generator' ? chip.doorAddress! : layout.items[chip.itemIndex!]!.target;
        // 钥匙卡只开实际门；终端密码/验证码是不同机制，不能复用钥匙卡箭头。
        if (chip.kind === 'keycard' && !doors.has(target)) continue;
        const to = points.get(target);
        if (to)
            relations.push({
                id: 'relation-' + chip.address,
                source: chip.address,
                target,
                itemIndex: chip.itemIndex,
                from: chip.point,
                to,
                certain: chip.certain,
                kind: chip.kind,
                color: chip.keyIdentity?.color
            });
    }

    for (const relation of mechanismData.relations) {
        const from = points.get(relation.source),
            to = points.get(relation.target);
        if (from && to) relations.push({...relation, from, to});
    }
    return {
        layout,
        zones,
        byAddress,
        groups,
        points,
        doors,
        chips,
        relations,
        cellAssignments,
        keyIdentities,
        mechanisms,
        bulkheadMarkers,
        bulkheadLinks,
        bulkheadGates,
        bulkheadIdentities: mapBulkheadIdentities(layout),
        logs: zoneLogs(layout, references),
        plan: geometry.plan,
        unplaced
    };
}

/** 搬运建议的图标高亮独立于确定用途线。 */
export function cellChipsFor(model: MapModel, doorAddress: string): string[] {
    return [
        ...new Set(
            model.cellAssignments
                .filter(assignment => assignment.door === doorAddress)
                .flatMap(assignment =>
                    assignment.zones.flatMap(zone =>
                        model.chips.filter(chip => chip.itemIndex === assignment.item && chip.zone === zone).map(chip => chip.address)
                    )
                )
        )
    ];
}

export type BulkheadKeyJob = {
    key: number;
    number: number;
    pickup: {step: string; order: number; at: number; zone: string; timing?: 'step-end-bound'} | null;
    use: {step: string; order: number; at: number; controller: string; gate: string | null; layer: LayoutZone['layer'] | null} | null;
};

/** 通用钥匙的攻略用途来自拾取和插入事件，不把用途写回原生投放记录。
 * 可选步骤是从主路前缀独立推演的；总览优先主路，剩余钥匙展示首次可选用途，选中分支时展示该分支。
 * 推演会裁掉主路用不到的拾取；分支 before 的已拾取身份可证明它在前缀里取过，再定位到该前缀的搜寻动作。 */
export function guideBulkheadPlan(model: MapModel, steps: readonly MapStep[], branch?: string) {
    const jobs: BulkheadKeyJob[] = model.layout.bulkheads.keys.map((_, key) => ({key, number: key + 1, pickup: null, use: null}));
    const preferred = steps.find(step => step.key === branch && step.optional);
    // 支路每一步只演自己那一段：看支路中的某一步时，同一段支路里前面的步骤也算在路线里。
    let branchStart = preferred ? steps.indexOf(preferred) : 0;
    while (preferred && branchStart > 0 && steps[branchStart - 1]!.optional) branchStart--;
    const route = preferred
        ? [...steps.slice(0, branchStart).filter(step => !step.optional), ...steps.slice(branchStart, steps.indexOf(preferred) + 1)]
        : [...steps.filter(step => !step.optional), ...steps.filter(step => step.optional)];
    const events = route
        .flatMap(step => step.motion.carries.filter(carry => carry.kind === 'bulkhead-key').map(carry => ({step, order: steps.indexOf(step), carry})))
        .sort(
            (a, b) =>
                Number(a.step.optional) - Number(b.step.optional) ||
                a.order - b.order ||
                (a.carry.start ?? a.carry.end ?? 0) - (b.carry.start ?? b.carry.end ?? 0)
        );
    for (const {step, order, carry} of events) {
        const key = Number(/^bulkhead\/(\d+)$/.exec(carry.id)?.[1]),
            job = jobs[key];
        if (!job) continue;
        const found = step.motion.acts.find(act => act.found.includes(carry.id));
        if (carry.start !== null && found && !job.pickup) job.pickup = {step: step.key, order, at: carry.start, zone: found.zone};
        if (carry.end === null || !carry.to || job.use) continue;
        const receiver = model.bulkheadMarkers.find(
            marker => marker.kind === 'dc' && Math.hypot(marker.point.x - carry.to!.x, marker.point.y - carry.to!.y) < 0.01
        );
        if (!receiver) continue;
        const gates = model.layout.bulkheads.controllers[receiver.index]!.gates;
        const insertion = step.motion.acts.find(
            act => act.kind === 'insert' && act.players.includes(carry.carrier) && Math.hypot(act.center.x - carry.to!.x, act.center.y - carry.to!.y) < 0.01
        );
        const gate =
            route
                .filter(next => steps.indexOf(next) >= order)
                .flatMap(next =>
                    next.motion.pulses
                        .filter(
                            pulse =>
                                pulse.done &&
                                gates.includes(pulse.address) &&
                                (next !== step || ((insertion?.players.includes(pulse.player) ?? pulse.player === carry.carrier) && pulse.at >= carry.end!))
                        )
                        .map(pulse => ({step: next, pulse}))
                )
                .sort((a, b) => steps.indexOf(a.step) - steps.indexOf(b.step) || a.pulse.at - b.pulse.at)[0]?.pulse.address ?? null;
        job.use = {
            step: step.key,
            order,
            at: carry.end,
            controller: receiver.address,
            gate,
            layer: model.layout.zones.find(zone => zone.door?.address === gate)?.layer ?? null
        };
        if (!job.pickup && carry.start === null && step.motion.before.bulkheadKeys.includes(key)) {
            // 拾取可能在主路线上，也可能在同一段支路的前面几步（支路每步只演自己那一段）或这一步自己的搜找里。
            let runStart = order;
            while (step.optional && runStart > 0 && steps[runStart - 1]!.optional) runStart--;
            const prefix = steps.slice(0, order + 1).filter((previous, index) => !previous.optional || (index >= runStart && step.optional));
            for (const previous of prefix) {
                const search = previous.motion.acts.find(
                    act => ['search', 'collect', 'supply'].includes(act.kind) && model.layout.bulkheads.keys[key]!.zones.includes(act.zone)
                );
                if (search) {
                    job.pickup = {step: previous.key, order: steps.indexOf(previous), at: search.at, zone: search.zone};
                    break;
                }
            }
            if (!job.pickup) {
                // 同一可选分支逐步重演，后一步会使用前一步原本被裁掉的备用钥匙。
                // before 已证明拾取；只在前缀明确访问了唯一来源区时恢复来源。
                // 拾取时刻未保留，以该步结束作上界，不补造搜寻或携带动画。
                const visits = prefix
                    .filter(previous => previous !== step)
                    .flatMap(previous =>
                        previous.targets
                            .filter(target => target.kind === 'zone' && model.layout.bulkheads.keys[key]!.zones.includes(target.address))
                            .map(target => ({previous, zone: target.address}))
                    );
                if (new Set(visits.map(visit => visit.zone)).size === 1) {
                    const {previous, zone} = visits[0]!;
                    job.pickup = {step: previous.key, order: steps.indexOf(previous), at: previous.motion.length, zone, timing: 'step-end-bound'};
                }
            }
        }
    }
    [...jobs]
        .sort(
            (a, b) => (a.pickup?.order ?? Infinity) - (b.pickup?.order ?? Infinity) || (a.pickup?.at ?? Infinity) - (b.pickup?.at ?? Infinity) || a.key - b.key
        )
        .forEach((job, index) => {
            job.number = index + 1;
        });
    const links: MapModel['bulkheadLinks'] = model.bulkheadLinks.filter(link => link.kind === 'dc-gate');
    for (const marker of model.bulkheadMarkers.filter(marker => marker.kind === 'key')) {
        const job = jobs[marker.index],
            receiver = model.bulkheadMarkers.find(candidate => candidate.address === job?.use?.controller);
        if (receiver && marker.zone === job?.pickup?.zone)
            links.push({
                id: `bulkhead-link/${marker.address}/${receiver.address}`,
                source: marker.address,
                target: receiver.address,
                from: marker.point,
                to: receiver.point,
                kind: 'key-dc',
                certain: marker.certain
            });
    }
    return {jobs, links, steps: route};
}

export const keyJobUse = (job: BulkheadKeyJob) =>
    job.use?.layer
        ? t(job.use.layer === 'third' ? 'levelGuide.keyJob.keep' : 'levelGuide.keyJob.open', {layer: t('levelGuide.levelGuideMap.layer.' + job.use.layer)})
        : t(job.use ? 'levelGuide.keyJob.insertJob' : 'levelGuide.keyJob.spare');
export const keyJobLabel = (job: BulkheadKeyJob) => t('levelGuide.keyJob.label', {number: formatNumber(job.number), job: keyJobUse(job)});

export function guideItemDescription(model: MapModel, chip: MapChip, name: string) {
    const item = chip.itemIndex === undefined ? undefined : model.layout.items[chip.itemIndex];
    const zones = (item?.zones ?? [chip.zone])
        .flatMap(address => {
            const zone = model.byAddress.get(address)?.zone;
            return zone ? [zoneTitle(zone)] : [];
        })
        .join(' / ');
    const description = t(chip.certain ? 'levelGuide.itemFact.known' : 'levelGuide.itemFact.candidates', {
        name,
        count: formatNumber(item?.count ?? chip.count),
        zones
    });
    if (!item || item.objectiveKind || !['keycard', 'power-cell', 'objective-item'].includes(item.kind)) return description;
    const use = layoutItemUses(model.layout, layoutItemKey(item))[0];
    const door = use?.target ? model.layout.zones.find(zone => zone.door?.address === use.target) : undefined;
    const layer = guideLayers.find(layer => use?.target === 'objective/' + layer);
    const need = model.layout.objectiveNeeds?.find(need => need.target === use?.target);
    const purpose =
        use?.basis === 'placement-purpose' && door
            ? t('levelGuide.itemFact.placementUse', {zone: zoneTitle(door)})
            : use?.basis === 'native-target' && door
              ? t('levelGuide.itemFact.doorUse', {zone: zoneTitle(door)})
              : use?.basis === 'native-target' && layer && need
                ? t('levelGuide.itemFact.objectiveUse', {layer: t('levelGuide.layer.' + layer)})
                : null;
    const details = [description, ...(purpose ? [purpose] : [])];
    if (item.kind === 'power-cell' && item.target === 'power-cell-pool') details.push(t('levelGuide.itemFact.transportOnly'));
    return details.join(t('glance.sentenceSeparator')) + t('glance.sentenceEnd');
}

/** Fixed interaction devices have no box search or portable inventory slot. */
export const isGuideDevice = (chip: Pick<MapChip, 'kind' | 'objectiveKind'>) =>
    chip.kind === 'generator' ||
    (chip.kind === 'objective-item' && ['hsu', 'reactor', 'generator', 'generator-cluster', 'terminal'].includes(chip.objectiveKind ?? ''));

/** The detail panel and content gate use the same physical item/device split. */
export function guideZoneItemGroups(model: MapModel, zone: string) {
    const chips = model.chips.filter(chip => chip.zone === zone);
    return {items: chips.filter(chip => !isGuideDevice(chip)), devices: chips.filter(isGuideDevice)};
}

/** 固定位置标注只保留撤离扫描和电梯落点；扫描流程仍使用原始地形证据。 */
export const isGuideFixedPoint = (point: {kind: string}) => point.kind === 'extractionScan' || point.kind === 'elevatorLanding';

export type GuideFixedMarker = TerrainPlan['terrain']['objects'][number] | TerrainPlan['terrain']['points'][number];
/** 普通设施与撤离点；任务只由 taskLocations 生成物品标记，装饰 HSU 不加标记。 */
export function guideFixedMarkers(model: {plan?: Pick<TerrainPlan, 'terrain'> | undefined}): GuideFixedMarker[] {
    const terrain = model.plan?.terrain;
    if (!terrain) return [];
    const taskIds = new Set(terrain.taskLocations?.locations.flatMap(row => (row.terrainObjectId ? [row.terrainObjectId] : [])));
    return [
        ...terrain.objects.filter(
            row =>
                row.kind !== 'terminal' &&
                row.kind !== 'container' &&
                row.kind !== 'hsu' &&
                row.kind !== 'hsuActivator' &&
                row.guideRole !== 'task' &&
                row.guideRole !== 'candidate' &&
                !taskIds.has(row.id)
        ),
        ...terrain.points.filter(isGuideFixedPoint)
    ];
}
/** 电梯撤离时，撤离区的降落电梯就是撤离点。 */
export const isExitLanding = (row: GuideFixedMarker, layout: Pick<PublicLevelLayout, 'extraction'>) =>
    row.kind === 'elevatorLanding' && layout.extraction?.kind === 'elevator' && row.zoneId === layout.extraction.zone;

/** 对象所在（或到达它要经过）的区域：门算作门前的父区域，终端算所在区域。 */
export function objectZone(model: MapModel, object: PublicObject): string | undefined {
    if (object.kind === 'zone') return object.address;
    if (object.kind === 'door') {
        const door = model.doors.get(object.address);
        return door?.parent ?? door?.zone;
    }
    if (object.kind === 'terminal') return 'zone/' + object.address.split('/').slice(1, 4).join('/') + '/zone';
    return undefined;
}

/** 沿区域树从 a 走到 b 经过的区域（含两端）。没有共同祖先时为空。 */
export function zoneWalk(model: MapModel, from: string, to: string): string[] {
    const chain = (address: string) => {
        const list: string[] = [];
        let current: string | null | undefined = address;
        while (current && !list.includes(current)) {
            list.push(current);
            current = model.byAddress.get(current)?.zone.parent;
        }
        return list;
    };
    const up = chain(from),
        down = chain(to),
        meet = up.find(address => down.includes(address));
    return meet === undefined ? [] : [...up.slice(0, up.indexOf(meet) + 1), ...down.slice(0, down.indexOf(meet)).reverse()];
}
