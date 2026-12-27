/** 回环（合同 §4.2.2）：两间房各有一扇没接上的洞口，在网格上位置重合、朝向相对，作者可以在连接图里把它们连通成一条回环。
 *  没选过的一对按原版封住（两侧各放原版封口件）；选了才在 `MapProject.roomLinks` 存一行，只有无门或弱门（弱门的锁由游戏随机）。
 *  回环不在连接树里，不改变房间属于哪个区。编辑器、检查与导出读同一份 `roomLinkCandidates` / `projectRoomLinks`：网格上对不上的存档行不生效。 */
import {isImmutableForgeJson} from '../json.ts';
import type {RoomDoorProfile} from '../room/room-door-match.ts';
import {resolveSeam, seamMeets, seamTolerance, type Seam} from '../room/room-seam.ts';
import {connectorParts, seamEnd} from './map-room-altitude.ts';
import {roomExitStates, turnPoint, type RoomExitState} from './map-room-layout.ts';
import {outwardYaw, sameYaw} from './yaw.ts';
import type {MapProject, MapRoom, MapRoomLink} from './map-types.ts';

type End = MapRoomLink['a'];
const endKey = (end: End) => end.roomId + '\n' + end.doorwayId;
/** 一对洞口的稳定身份：两端按房间、洞口排序后拼起来，存档与导出都用它。 */
export function roomLinkId(a: End, b: End): string {
    const [first, second] = [a, b].sort((x, y) => (endKey(x) < endKey(y) ? -1 : 1));
    return 'link:' + first!.roomId + '/' + first!.doorwayId + '~' + second!.roomId + '/' + second!.doorwayId;
}
const ordered = (a: End, b: End): [End, End] => (endKey(a) < endKey(b) ? [a, b] : [b, a]);

/** 网格上对上的洞口对（`grid` 是 `withResolvedPlacements` 的结果，房间都有格位）。 */
export function alignedDoorwayPairs(grid: MapProject, profileOf: (room: MapRoom) => RoomDoorProfile): [End, End][] {
    // 没接上的洞口（空着或被对面房间挡住）按位置分桶；同一桶里两间不同房的洞口就是一对。
    const open: {end: End; at: [number, number, number]; yaw: number}[] = [],
        align = seamTolerance.horizontal;
    for (const room of grid.rooms)
        for (const state of roomExitStates(grid, room, profileOf).exits)
            if (state.state === 'free' || state.state === 'covered') {
                const [ox, , oz] = turnPoint(state.exit.doorway.outward, room.tile!.rotation);
                open.push({end: {roomId: room.id, doorwayId: state.exit.doorway.id}, at: state.exit.at, yaw: outwardYaw(ox, oz)});
            }
    const buckets = new Map<string, typeof open>(),
        pairs = new Map<string, [End, End]>();
    const cell = (at: readonly number[]) => Math.round(at[0]! / align) + ',' + Math.round(at[2]! / align);
    for (const row of open) {
        const key = cell(row.at);
        buckets.set(key, [...(buckets.get(key) ?? []), row]);
    }
    for (const row of open) {
        const [x, y, z] = row.at,
            [cx, cz] = [Math.round(x / align), Math.round(z / align)];
        for (let dx = -1; dx <= 1; dx++)
            for (let dz = -1; dz <= 1; dz++)
                for (const other of buckets.get(cx + dx + ',' + (cz + dz)) ?? []) {
                    if (
                        other.end.roomId === row.end.roomId ||
                        !seamMeets(other.at[0] - x, other.at[2] - z) ||
                        Math.abs(other.at[1] - y) >= seamTolerance.loopHeight ||
                        !sameYaw(row.yaw + 180, other.yaw)
                    )
                        continue;
                    const pair = ordered(row.end, other.end);
                    pairs.set(roomLinkId(...pair), pair);
                }
    }
    return [...pairs.values()];
}

/** 一对对齐洞口上作者的选择：封住（没存行）、无门或弱门。 */
export type RoomLinkChoice = 'sealed' | MapRoomLink['kind'];
/** 一对对上的洞口与作者存的那一行；`link` 为 null 就是封住。 */
export interface RoomLinkCandidate {
    id: string;
    a: End;
    b: End;
    link: MapRoomLink | null;
}
export const roomLinkChoice = (candidate: RoomLinkCandidate): RoomLinkChoice => candidate.link?.kind ?? 'sealed';

const candidateMemo = new WeakMap<MapProject, {profileOf: unknown; stored: unknown; value: RoomLinkCandidate[]}>();
/** 网格上每一对对上的洞口，带作者存的选择。不可变网格在同一档案读法、同一份存档行下只算一次（检查器、菜单与图同一帧都要读）。 */
export function roomLinkCandidates(project: MapProject, grid: MapProject, profileOf: (room: MapRoom) => RoomDoorProfile): RoomLinkCandidate[] {
    const memo = isImmutableForgeJson(grid),
        known = memo ? candidateMemo.get(grid) : undefined;
    if (known && known.profileOf === profileOf && known.stored === project.roomLinks) return known.value;
    const stored = new Map((project.roomLinks ?? []).map(link => [link.id, link]));
    const value = alignedDoorwayPairs(grid, profileOf).map(([a, b]): RoomLinkCandidate => {
        const id = roomLinkId(a, b);
        return {id, a, b, link: stored.get(id) ?? null};
    });
    if (memo) candidateMemo.set(grid, {profileOf, stored: project.roomLinks, value});
    return value;
}

/** 生效的回环：作者选了连通、网格上也对得上的那些行。没选的对齐洞口不在这里，导出按原版封住。 */
export function projectRoomLinks(project: MapProject, grid: MapProject, profileOf: (room: MapRoom) => RoomDoorProfile): MapRoomLink[] {
    return roomLinkCandidates(project, grid, profileOf).flatMap(candidate => (candidate.link ? [candidate.link] : []));
}

/** 出口所在那一对对齐洞口：对面房间与洞口、作者的选择。 */
export interface RoomExitLink {
    id: string;
    a: End;
    b: End;
    roomId: string;
    doorwayId: string;
    choice: RoomLinkChoice;
}
/** 一间房每个出口的状态，对齐的洞口另带它那一对（`link`）。包在 `roomExitStates` 外面，因为对齐本身就是从出口状态算出来的。 */
export type RoomExitLinkState = RoomExitState & {link?: RoomExitLink};
export function roomExitLinkStates(
    project: MapProject,
    grid: MapProject,
    room: MapRoom,
    profileOf: (room: MapRoom) => RoomDoorProfile
): {exits: RoomExitLinkState[]; reason: ReturnType<typeof roomExitStates>['reason']} {
    const states = roomExitStates(grid, room, profileOf),
        mine = new Map<string, RoomExitLink>();
    for (const candidate of roomLinkCandidates(project, grid, profileOf)) {
        const choice = roomLinkChoice(candidate),
            pair = {id: candidate.id, a: candidate.a, b: candidate.b, choice};
        if (candidate.a.roomId === room.id) mine.set(candidate.a.doorwayId, {...pair, ...candidate.b});
        if (candidate.b.roomId === room.id) mine.set(candidate.b.doorwayId, {...pair, ...candidate.a});
    }
    if (!mine.size) return states;
    return {
        reason: states.reason,
        exits: states.exits.map(state => (mine.has(state.exit.doorway.id) ? {...state, link: mine.get(state.exit.doorway.id)!} : state))
    };
}

/** 一条回环的门缝：导出定死的连接件读这里，身份是关卡与回环本身。 */
export function roomLinkSeam(
    project: Pick<MapProject, 'rooms'> & Partial<MapProject>,
    link: MapRoomLink,
    profileOf: (room: MapRoom) => RoomDoorProfile
): Seam | null {
    const roomOf = (id: string) => project.rooms.find(room => room.id === id),
        a = roomOf(link.a.roomId),
        b = roomOf(link.b.roomId);
    const source = a && seamEnd(project, a, link.a.doorwayId, profileOf),
        target = b && seamEnd(project, b, link.b.doorwayId, profileOf);
    if (!source || !target) return null;
    const delta = target.door.position[1] - source.door.position[1];
    return resolveSeam({
        source,
        target,
        gated: link.kind === 'weak',
        pinned: link.plugPrefab ?? null,
        ...(project.id === undefined ? {} : {identity: project.id + '\n' + link.id}),
        ...connectorParts(
            [
                {room: a!, doorwayId: link.a.doorwayId, lower: delta > 0},
                {room: b!, doorwayId: link.b.doorwayId, lower: !(delta > 0)}
            ],
            Math.abs(delta),
            !!link.plugPrefab
        )
    });
}

/** 写一对对齐洞口的选择：无门或弱门存一行（保留已钉住的连接件），封住就删掉那一行；对不上的旧存档行一并去掉。 */
export function setRoomLink(project: MapProject, pair: Pick<RoomLinkCandidate, 'a' | 'b'>, choice: RoomLinkChoice, aligned: ReadonlySet<string>): void {
    const id = roomLinkId(pair.a, pair.b),
        [a, b] = ordered(pair.a, pair.b),
        kept = project.roomLinks?.find(row => row.id === id);
    const rest = (project.roomLinks ?? []).filter(row => row.id !== id && aligned.has(row.id));
    const next = choice === 'sealed' ? rest : [...rest, {...kept, id, a, b, kind: choice}];
    if (next.length) project.roomLinks = next;
    else delete project.roomLinks;
}

/** 回环绕过的区入口：两端所在区往上走到共同祖先之前经过的区，它们的入口门被这条回环绕开了。 */
export function roomLinkBypassedZones(project: MapProject, link: Pick<MapRoomLink, 'a' | 'b'>): string[] {
    const zoneOf = (roomId: string) => project.rooms.find(room => room.id === roomId)?.zoneId ?? null;
    const chain = (zoneId: string | null) => {
        const out: string[] = [];
        let current = zoneId;
        const seen = new Set<string>();
        while (current && !seen.has(current)) {
            seen.add(current);
            out.push(current);
            current = project.zones.find(zone => zone.id === current)?.parentZoneId ?? null;
        }
        return out;
    };
    const left = chain(zoneOf(link.a.roomId)),
        right = chain(zoneOf(link.b.roomId));
    const shared = new Set(left.filter(id => right.includes(id)));
    return [...left, ...right].filter(id => !shared.has(id));
}

/** 存档形状：字段、引用、门型、身份与一对一行。网格对不对上由编辑器和导出判定。 */
export function roomLinkIssues(project: MapProject): string[] {
    const links = (project as {roomLinks?: unknown}).roomLinks;
    if (links === undefined) return [];
    if (!Array.isArray(links)) return ['roomLinks'];
    const issues: string[] = [],
        rooms = new Set(project.rooms?.map(room => room.id)),
        seen = new Set<string>();
    const end = (value: unknown): value is End =>
        typeof value === 'object' &&
        value !== null &&
        Object.keys(value).every(key => key === 'roomId' || key === 'doorwayId') &&
        typeof (value as End).roomId === 'string' &&
        typeof (value as End).doorwayId === 'string' &&
        rooms.has((value as End).roomId);
    links.forEach((value: unknown, index) => {
        const path = `roomLinks[${index}]`,
            row = value as Record<string, unknown>;
        if (typeof value !== 'object' || value === null || Object.keys(row).some(key => !['id', 'a', 'b', 'kind', 'plugPrefab'].includes(key))) {
            issues.push(path);
            return;
        }
        if (!end(row.a) || !end(row.b) || row.a.roomId === row.b.roomId) {
            issues.push(path + '.a');
            return;
        }
        if (row.kind !== 'none' && row.kind !== 'weak') issues.push(path + '.kind');
        if (row.plugPrefab !== undefined && (typeof row.plugPrefab !== 'string' || !row.plugPrefab)) issues.push(path + '.plugPrefab');
        if (row.id !== roomLinkId(row.a, row.b) || seen.has(row.id)) issues.push(path + '.id');
        seen.add(String(row.id));
    });
    return issues;
}
