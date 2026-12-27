import type {Track} from './map-journey.ts';
import type {GuideScene} from './map-scene.ts';
import type {GuideFloor} from './map-floor.ts';
import type {Point} from './map-types.ts';
import {PARTY_MIN_GAP, PartyStandError, partySweepGap, separateParty, type PartySection, type PartyTrackPlan} from './map-stand.ts';
import {WALK_SPEED} from './blocks/library.ts';
export type {PartySection, PartyTrackPlan} from './map-stand.ts';
const EPS = 1e-5;
const SLOT = 12;
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const permutations = (values: number[]): number[][] =>
    values.length < 2 ? [values] : values.flatMap(value => permutations(values.filter(other => other !== value)).map(rest => [value, ...rest]));
function at(track: Track, value: number): Point {
    if (value <= track.lengths[0]!) return track.points[0]!;
    if (value >= track.lengths.at(-1)!) return track.points.at(-1)!;
    let low = 0,
        high = track.lengths.length - 1;
    while (high - low > 1) {
        const middle = (low + high) >> 1;
        if (track.lengths[middle]! <= value) low = middle;
        else high = middle;
    }
    const a = track.points[low]!,
        b = track.points[high]!,
        u = (value - track.lengths[low]!) / (track.lengths[high]! - track.lengths[low]!);
    return {x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u};
}
function pathTrack(player: number, points: readonly Point[]): Track {
    const clean: Point[] = [],
        lengths: number[] = [];
    points.forEach((point, i) => {
        if (
            !clean.length ||
            distance(clean.at(-1)!, point) > EPS ||
            (i === points.length - 1 && (point.x !== clean.at(-1)!.x || point.y !== clean.at(-1)!.y))
        ) {
            lengths.push(clean.length ? lengths.at(-1)! + distance(clean.at(-1)!, point) : 0);
            clean.push(point);
        }
    });
    return {player, points: clean, lengths};
}
function same(a: Track, b: Track) {
    return (
        a.lengths.length === b.lengths.length &&
        a.lengths.every((value, i) => Math.abs(value - b.lengths[i]!) < EPS) &&
        a.points.every(
            (point, i) =>
                distance({x: point.x - a.points[0]!.x, y: point.y - a.points[0]!.y}, {x: b.points[i]!.x - b.points[0]!.x, y: b.points[i]!.y - b.points[0]!.y}) <
                EPS
        )
    );
}
type Schedule = {times: number[]; frames: Point[][]};
function schedule(paths: Track[], delays: number[], fixed: readonly Point[]): Schedule | undefined {
    const times = [...new Set([0, ...paths.flatMap((path, i) => path.lengths.map(value => value + delays[i]!))])].sort((a, b) => a - b);
    const frames = times.map(time => paths.map((path, i) => at(path, Math.max(0, time - delays[i]!))));
    for (let frame = 0; frame < frames.length; frame++)
        for (let i = 0; i < paths.length; i++)
            for (let j = i + 1; j < paths.length; j++) {
                const gap = frame
                    ? partySweepGap(frames[frame - 1]![i]!, frames[frame - 1]![j]!, frames[frame]![i]!, frames[frame]![j]!)
                    : distance(frames[frame]![i]!, frames[frame]![j]!);
                if (gap < PARTY_MIN_GAP - 1e-4) return;
            }
    for (let frame = 0; frame < frames.length; frame++)
        for (let i = 0; i < paths.length; i++)
            for (const blocker of fixed) {
                const gap = frame ? partySweepGap(frames[frame - 1]![i]!, blocker, frames[frame]![i]!, blocker) : distance(frames[frame]![i]!, blocker);
                if (gap < PARTY_MIN_GAP - 1e-4) return;
            }
    return {times, frames};
}

/** 静止队友是圆形障碍；每条候选边都由真实路线生成并逐段检查。 */
function avoiding(start: Point, end: Point, blockers: Point[], route: (a: Point, b: Point) => Point[], nearest: (point: Point) => Point): Point[] | undefined {
    const safe = (points: readonly Point[]) =>
        points.every((point, i) =>
            blockers.every(blocker =>
                i ? partySweepGap(points[i - 1]!, blocker, point, blocker) >= PARTY_MIN_GAP - 1e-4 : distance(point, blocker) >= PARTY_MIN_GAP - 1e-4
            )
        );
    if (!safe([start]) || !safe([end])) return;
    const direct = route(start, end);
    if (safe(direct)) return direct;
    const nodes = [start, end];
    for (const blocker of blockers)
        for (const radius of [PARTY_MIN_GAP * 1.1, PARTY_MIN_GAP * 2])
            for (let side = 0; side < 12; side++) {
                const angle = (side * Math.PI) / 6,
                    candidate = nearest({x: blocker.x + radius * Math.cos(angle), y: blocker.y + radius * Math.sin(angle)});
                if (safe([candidate]) && nodes.every(point => distance(point, candidate) > 1)) nodes.push(candidate);
            }
    const cost = nodes.map(() => Infinity),
        previous = nodes.map(() => -1),
        visited = new Set<number>(),
        edges = new Map<number, Point[]>();
    cost[0] = 0;
    while (visited.size < nodes.length) {
        let current = -1;
        for (let i = 0; i < nodes.length; i++) if (!visited.has(i) && (current < 0 || cost[i]! < cost[current]!)) current = i;
        if (current < 0 || !Number.isFinite(cost[current]!)) return;
        if (current === 1) {
            const parts: Point[][] = [];
            for (let node = 1; previous[node]! >= 0; node = previous[node]!) parts.push(edges.get(node)!);
            return [start, ...parts.reverse().flatMap(points => points.slice(1))];
        }
        visited.add(current);
        for (let next = 0; next < nodes.length; next++) {
            if (visited.has(next)) continue;
            // Lower bound avoids expensive navigation searches that cannot improve this candidate.
            if (cost[current]! + distance(nodes[current]!, nodes[next]!) >= cost[next]! - EPS) continue;
            const points = route(nodes[current]!, nodes[next]!);
            if (!safe(points)) continue;
            const total = cost[current]! + pathTrack(0, points).lengths.at(-1)!;
            if (total < cost[next]!) {
                cost[next] = total;
                previous[next] = current;
                edges.set(next, points);
            }
        }
    }
}

/** 目标互占时，活动者先在真实同区地面让位；到齐后才推进语义时刻。 */
function yielding(
    starts: readonly Point[],
    targets: readonly Point[],
    moving: readonly number[],
    fixed: readonly Point[],
    route: (actor: number, a: Point, b: Point) => Point[],
    nearest: (actor: number, point: Point) => Point
): Schedule | undefined {
    const goals = [...targets, ...fixed];
    for (let i = 0; i < goals.length; i++) for (let j = i + 1; j < goals.length; j++) if (distance(goals[i]!, goals[j]!) < PARTY_MIN_GAP - 1e-4) return;
    const failed = new Set<string>();
    const search = (points: Point[], parked: ReadonlySet<number>): Schedule | undefined => {
        if (points.every((point, i) => distance(point, targets[i]!) <= EPS)) return {times: [0], frames: [points.slice()]};
        const key = points.map(point => point.x.toFixed(4) + ',' + point.y.toFixed(4)).join(';') + '|' + [...parked].sort().join(',');
        if (failed.has(key)) return;
        const move = (i: number, end: Point, nextParked: ReadonlySet<number>): Schedule | undefined => {
            const path = avoiding(
                points[i]!,
                end,
                [...fixed, ...points.filter((_, other) => other !== i)],
                (a, b) => route(i, a, b),
                point => nearest(i, point)
            );
            if (!path) return;
            const next = points.slice();
            next[i] = end;
            const rest = search(next, nextParked);
            if (!rest) return;
            const times = [0],
                frames = [points.slice()],
                current = points.slice();
            let travel = 0;
            for (const point of path.slice(1)) {
                travel += distance(current[i]!, point);
                current[i] = point;
                times.push(travel);
                frames.push(current.slice());
            }
            return {times: [...times, ...rest.times.slice(1).map(time => time + travel)], frames: [...frames, ...rest.frames.slice(1)]};
        };
        // 先尝试原目标；不能到达时，释放占用目标的活动者，再尝试其他活动者。
        for (const i of moving)
            if (distance(points[i]!, targets[i]!) > EPS) {
                const result = move(i, targets[i]!, parked);
                if (result) return result;
            }
        const occupants = moving
            .filter(i => !parked.has(i))
            .sort(
                (a, b) =>
                    Number(targets.some((target, i) => i !== b && distance(points[b]!, target) < PARTY_MIN_GAP)) -
                    Number(targets.some((target, i) => i !== a && distance(points[a]!, target) < PARTY_MIN_GAP))
            );
        for (const i of occupants) {
            const nextParked = new Set([...parked, i]),
                seen: Point[] = [];
            for (const radius of [
                PARTY_MIN_GAP,
                PARTY_MIN_GAP * 2,
                PARTY_MIN_GAP * 3,
                PARTY_MIN_GAP * 4,
                PARTY_MIN_GAP * 6,
                PARTY_MIN_GAP * 8,
                PARTY_MIN_GAP * 12
            ])
                for (let side = 0; side < 16; side++) {
                    const angle = (side * Math.PI) / 8,
                        candidate = nearest(i, {x: points[i]!.x + radius * Math.cos(angle), y: points[i]!.y + radius * Math.sin(angle)});
                    if (distance(candidate, points[i]!) <= EPS || seen.some(point => distance(point, candidate) < 1)) continue;
                    seen.push(candidate);
                    if (
                        [...fixed, ...points.filter((_, other) => other !== i), ...targets.filter((_, other) => other !== i)].some(
                            point => distance(point, candidate) < PARTY_MIN_GAP - 1e-4
                        )
                    )
                        continue;
                    const result = move(i, candidate, nextParked);
                    if (result) return result;
                }
        }
        failed.add(key);
    };
    return search(starts.slice(), new Set());
}

/** 共同的实际路长是秒表坐标，Track.lengths 始终保留动作的原始语义距离。 */
export function partyTracks(
    motion: GuideScene,
    tracks: Map<number, Track>,
    space: {nearest: (point: Point) => Point; route: (a: Point, b: Point, dimension: number) => Point[]},
    sections?: readonly PartySection[],
    origins?: ReadonlyMap<number, Point>
): PartyTrackPlan {
    const result: PartyTrackPlan = {tracks: new Map(tracks), cohorts: []},
        matched = new Set<number>();
    const original = (player: number) => motion.tracks.find(track => track.player === player)!;
    // 示意布局的路点已由 standSpace 拟合过；不能把原始队形偏移重新带到通道外。
    const source = (player: number) => tracks.get(player)!;
    const zoneAt = (player: number, value: number) => {
        const origin = motion.origins.find(origin => origin.player === player)?.spot.zone;
        if (value <= EPS && origin) return origin;
        const acts = motion.acts.filter(act => act.players.includes(player));
        if (value >= original(player).lengths.at(-1)! - EPS) {
            const group = motion.groups.find(group => group.players.includes(player));
            if (group) return group.to;
        }
        // 通行动作的 zone 是起始身份；末端归目标组，中途明确到达点优先于跨度。
        const exact = acts.find(act => Math.abs(act.at - value) < EPS);
        if (exact) return exact.zone;
        const spanning = acts.find(act => act.jump > EPS && value > act.at + EPS && value < act.at + act.jump - EPS);
        if (spanning) return spanning.zone;
        return (
            acts.filter(act => act.at <= value + EPS).at(-1)?.zone ?? origin ?? acts[0]?.zone ?? motion.groups.find(group => group.players.includes(player))?.to
        );
    };
    const placement = (players: number[], value: number, desired: Point[]) => {
        const placed: Point[] = [];
        for (let i = 0; i < players.length; i++) {
            const zone = zoneAt(players[i]!, value);
            const nearest = (point: Point) => space.nearest(point);
            const legal = (point: Point) => distance(point, space.nearest(point)) < EPS;
            try {
                placed.push(separateParty([desired[i]!], nearest, legal, placed)[0]!);
            } catch (error) {
                if (error instanceof PartyStandError)
                    throw new Error('guide-party-placement: ' + motion.key + ' P' + players[i] + ' ' + zone + ' ' + JSON.stringify(desired[i]), {cause: error});
                throw error;
            }
        }
        return placed;
    };
    const requests: PartySection[] = sections ? [...sections] : [];
    if (!sections)
        for (const own of motion.tracks) {
            if (matched.has(own.player)) continue;
            const group = motion.tracks.filter(track => !matched.has(track.player) && same(own, track)),
                players = group.map(track => track.player);
            players.forEach(player => matched.add(player));
            const from = 0,
                to = own.lengths.at(-1)!,
                inherited = players.map(player => origins?.get(player));
            const starts = inherited.every(Boolean)
                ? (inherited as Point[])
                : placement(
                      players,
                      0,
                      group.map(track => tracks.get(track.player)!.points[0]!)
                  ).map((point, i) => inherited[i] ?? point);
            const ends =
                to > EPS
                    ? placement(
                          players,
                          to,
                          players.map(player => at(source(player), to))
                      )
                    : starts;
            players.forEach((player, i) => {
                const prior = result.tracks.get(player)!;
                result.tracks.set(player, {
                    ...prior,
                    points: prior.points.map((point, index) =>
                        prior.lengths[index]! <= EPS ? starts[i]! : index === prior.points.length - 1 ? ends[i]! : point
                    )
                });
            });
            if (to > EPS) requests.push({players, from, to, starts, ends});
        }
    for (const request of requests) {
        const {players, from, to} = request,
            group = players.map(original);
        const fixed = motion.tracks
            .filter(
                track =>
                    !players.includes(track.player) &&
                    track.lengths.at(-1)! <= EPS &&
                    !motion.acts.some(act => act.players.includes(track.player) && (act.seconds > EPS || act.jump > EPS))
            )
            .map(track => result.tracks.get(track.player)!.points[0]!);
        if (group.some(track => !track) || group.some(track => !same(group[0]!, track))) throw Error('共同移动段包含不同路线：' + motion.key);
        const cuts = [
            ...new Set([
                from,
                to,
                ...motion.acts
                    .filter(
                        act =>
                            act.players.some(player => players.includes(player)) &&
                            !act.concurrent &&
                            (act.seconds > EPS || act.jump > EPS || act.kind === 'warp' || act.kind === 'gap')
                    )
                    .flatMap(act => [act.at, act.at + act.jump])
                    .filter(value => value > from + EPS && value < to - EPS)
            ])
        ].sort((a, b) => a - b);
        const positions = players.map(() => [] as Point[]),
            distances: number[] = [],
            lengths: number[] = [];
        const append = (semantic: number, frame: Point[], clock: number) => {
            if (distances.length && Math.abs(semantic - distances.at(-1)!) < EPS) return;
            distances.push(semantic);
            lengths.push(clock);
            frame.forEach((point, i) => positions[i]!.push(point));
        };
        for (let cut = 1; cut < cuts.length; cut++) {
            const a = cuts[cut - 1]!,
                b = cuts[cut]!,
                starts = positions[0]!.length ? positions.map(points => points.at(-1)!) : request.starts;
            const ends =
                Math.abs(b - to) < EPS
                    ? request.ends
                    : placement(
                          players,
                          b,
                          players.map(player => at(source(player), b))
                      );
            const offset = lengths.at(-1) ?? 0;
            if (
                motion.acts.some(
                    act =>
                        (act.kind === 'warp' || act.kind === 'gap') &&
                        act.players.some(player => players.includes(player)) &&
                        a >= act.at - EPS &&
                        b <= act.at + act.jump + EPS
                )
            ) {
                append(a, starts, offset);
                append(b, ends, offset);
                continue;
            }
            const zone = zoneAt(players[0]!, a) ?? zoneAt(players[0]!, b),
                dimension = Number(zone?.split('/')[1] ?? 0);
            const route = (start: Point, end: Point) => space.route(start, end, dimension);
            const nearest = (point: Point) => space.nearest(point);
            const orders = permutations(players.map((_, i) => i));
            // 零时长提示仍是路线语义点，但不在同一通行段中制造重新排队。
            const marks = [
                ...new Set([
                    ...group[0]!.lengths,
                    ...motion.acts.filter(act => act.players.some(player => players.includes(player))).flatMap(act => [act.at, act.at + act.jump])
                ])
            ]
                .filter(value => value > a + EPS && value < b - EPS)
                .sort((x, y) => x - y);
            // 中间语义点也必须有全队站位；被边界夹到同一点的目标不能靠等待排成可达。
            const intermediate = marks.map(value => {
                const placed: Point[] = [];
                players.forEach(player => {
                    const raw = at(source(player), value);
                    const project = (point: Point) => space.nearest(point);
                    const legal = (point: Point) => distance(point, space.nearest(point)) < EPS;
                    placed.push(separateParty([project(raw)], project, legal, [...fixed, ...placed])[0]!);
                });
                return placed;
            });
            const targets = players.map((_, i) => [...intermediate.map(points => points[i]!), ends[i]!]);
            const direct = players.map((player, i) => {
                const points = [starts[i]!];
                for (const target of targets[i]!) points.push(...route(points.at(-1)!, target).slice(1));
                return pathTrack(player, points);
            });
            let selected: Schedule | undefined;
            function* candidates() {
                yield direct;
                for (const spine of direct)
                    yield players.map((player, i) => {
                        const points = [starts[i]!];
                        for (const target of [...spine.points.slice(1, -1), ends[i]!]) points.push(...route(points.at(-1)!, target).slice(1));
                        return pathTrack(player, points);
                    });
            }
            for (const paths of candidates()) {
                selected = schedule(
                    paths,
                    players.map(() => 0),
                    fixed
                );
                if (selected) break;
                for (const gap of [SLOT, SLOT * 2, SLOT * 4, SLOT * 8]) {
                    for (const order of orders) {
                        selected = schedule(
                            paths,
                            players.map((_, i) => order.indexOf(i) * gap),
                            fixed
                        );
                        if (selected) break;
                    }
                    if (selected) break;
                }
                if (selected) break;
            }
            if (!selected)
                for (const order of orders) {
                    const frame = starts.slice(),
                        frames = [frame.slice()],
                        times = [0];
                    let clock = 0,
                        valid = true;
                    for (const i of order) {
                        for (const target of targets[i]!) {
                            const path = avoiding(frame[i]!, target, [...frame.filter((_, other) => other !== i), ...fixed], route, nearest);
                            if (!path) {
                                valid = false;
                                break;
                            }
                            for (const point of path.slice(1)) {
                                clock += distance(frame[i]!, point);
                                frame[i] = point;
                                times.push(clock);
                                frames.push(frame.slice());
                            }
                        }
                        if (!valid) break;
                    }
                    if (valid) {
                        selected = {times, frames};
                        break;
                    }
                }
            if (!selected) {
                const frames = [starts.slice()],
                    times = [0];
                let points = starts.slice(),
                    clock = 0;
                for (let mark = 0; mark < targets[0]!.length; mark++) {
                    const ends = targets.map(path => path[mark]!),
                        moving = players.flatMap((_, i) => (distance(points[i]!, ends[i]!) > EPS ? [i] : []));
                    const part = yielding(
                        points,
                        ends,
                        moving,
                        fixed,
                        (_i, from, to) => route(from, to),
                        (_i, point) => nearest(point)
                    );
                    if (!part) break;
                    times.push(...part.times.slice(1).map(time => clock + time));
                    frames.push(...part.frames.slice(1));
                    clock += part.times.at(-1)!;
                    points = ends;
                    if (mark === targets[0]!.length - 1) selected = {times, frames};
                }
            }
            if (!selected) throw Error('guide-navigation-party-gap: 队伍路线无法编排：' + motion.key + ' ' + a + '–' + b + ' 通行间距不足');
            const total = selected.times.at(-1)!;
            selected.times.forEach((clock, i) => append(a + (b - a) * (total > EPS ? clock / total : i ? 1 : 0), selected!.frames[i]!, offset + clock));
            append(b, ends, offset + total);
        }
        players.forEach((player, i) => {
            const old = result.tracks.get(player)!,
                before = old.lengths.flatMap((value, index) => (value < from - EPS ? [index] : [])),
                after = old.lengths.flatMap((value, index) => (value > to + EPS ? [index] : []));
            result.tracks.set(player, {
                player,
                points: [...before.map(index => old.points[index]!), ...positions[i]!, ...after.map(index => old.points[index]!)],
                lengths: [...before.map(index => old.lengths[index]!), ...distances, ...after.map(index => old.lengths[index]!)]
            });
        });
        result.cohorts.push({
            players,
            distances,
            lengths,
            routes: new Map(players.map((player, i) => [player, {player, points: positions[i]!, lengths: distances.slice()}]))
        });
    }
    return result;
}

/** NO_FACE 表示这帧不显示朝向。 */
export const NO_FACE = -999;
export type PartyTokenFrame = [number, number, number, number, number, number];
export type PartyTokenPlan = {tokens: Map<number, PartyTokenFrame[]>; timeMap: {from: number[]; to: number[]}; seconds: number};
function tokenAt(frames: readonly PartyTokenFrame[], time: number): PartyTokenFrame {
    const first = frames[0]!,
        last = frames.at(-1)!;
    if (time < first[0]) return [time, ...first.slice(1)] as PartyTokenFrame;
    if (time >= last[0]) return [time, ...last.slice(1)] as PartyTokenFrame;
    let high = 1;
    while (frames[high]![0] <= time) high++;
    const a = frames[high - 1]!,
        b = frames[high]!,
        u = (time - a[0]) / (b[0] - a[0]);
    const face = a[5] === NO_FACE || b[5] === NO_FACE ? (u < 1 ? a[5] : b[5]) : a[5] + (((b[5] - a[5] + 540) % 360) - 180) * u;
    return [time, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u, a[3] + (b[3] - a[3]) * u, a[4] + (b[4] - a[4]) * u, face];
}

/** 连续物理行动共用同一语义时钟；首帧和静止者不挪动，隐藏帧也没有跨空许可。 */
export function coordinatePartyTokens(
    tokens: ReadonlyMap<number, readonly PartyTokenFrame[]>,
    zones: ReadonlyMap<number, string>,
    seconds: number,
    fixed: readonly Point[] = [],
    regions: ReadonlyMap<number, GuideFloor>
): PartyTokenPlan {
    if (!Number.isFinite(seconds) || seconds < 0) throw Error('Invalid action duration');
    for (const [player, frames] of tokens) {
        if (
            !frames.length ||
            frames.some(
                (frame, i) =>
                    frame.length !== 6 ||
                    frame.some(value => !Number.isFinite(value)) ||
                    frame[0] < 0 ||
                    frame[0] > 1 ||
                    (i > 0 &&
                        (frame[0] < frames[i - 1]![0] ||
                            (frame[0] === frames[i - 1]![0] && Math.hypot(frame[1] - frames[i - 1]![1], frame[2] - frames[i - 1]![2]) > EPS)))
            )
        )
            throw Error('Invalid action token frames: ' + player);
    }
    const players = [...tokens.keys()].sort((a, b) => a - b),
        semantic = [...new Set([0, 1, ...[...tokens.values()].flatMap(frames => frames.map(frame => frame[0]))])].sort((a, b) => a - b);
    const start = players.map(player => {
        const frame = tokenAt(tokens.get(player)!, 0);
        return {x: frame[1], y: frame[2]};
    });
    const locals = players.map((player, i) => {
        const zone = zones.get(player);
        if (!zone) throw Error('guide-navigation-action-zone: P' + player);
        const local = regions.get(player)!;
        if (!local.standable(start[i]!, zone)) throw Error('guide-navigation-action-ground: P' + player + ' ' + zone + ' ' + JSON.stringify(start[i]));
        return {zone, floor: local};
    });
    const initial = [...start, ...fixed];
    const label = (index: number) => (index < players.length ? 'P' + players[index] : 'fixed[' + (index - players.length) + ']');
    for (let i = 0; i < initial.length; i++)
        for (let j = i + 1; j < initial.length; j++)
            if (distance(initial[i]!, initial[j]!) < PARTY_MIN_GAP - 1e-4)
                throw Error('guide-navigation-action-start-gap: ' + label(i) + '/' + label(j) + ' ' + JSON.stringify([initial[i], initial[j]]));
    const output = new Map(players.map(player => [player, [] as PartyTokenFrame[]])),
        elapsed = [0];
    let positions = start,
        clock = 0;
    const push = (elapsed: number, u: number, points: Point[]) =>
        players.forEach((player, i) => {
            const original = tokenAt(tokens.get(player)!, u),
                frames = output.get(player)!;
            frames.push([elapsed, points[i]!.x, points[i]!.y, original[3], original[4], original[5]]);
        });
    push(0, 0, positions);
    for (let period = 1; period < semantic.length; period++) {
        const a = semantic[period - 1]!,
            b = semantic[period]!,
            raw = players.map(player => [tokenAt(tokens.get(player)!, a), tokenAt(tokens.get(player)!, b)] as const);
        const final = period === semantic.length - 1;
        const stationary = raw.map(([a, b], i) => (final ? distance(positions[i]!, {x: b[1], y: b[2]}) <= EPS : Math.hypot(a[1] - b[1], a[2] - b[2]) <= EPS));
        const targets = final ? raw.map(([, b]) => ({x: b[1], y: b[2]})) : positions.slice(),
            reserved = [...fixed, ...positions.filter((_, i) => stationary[i])];
        if (final) {
            for (let i = 0; i < players.length; i++)
                if (!locals[i]!.floor.standable(targets[i]!, locals[i]!.zone))
                    throw Error('guide-navigation-action-end-ground: P' + players[i] + ' ' + locals[i]!.zone + ' ' + JSON.stringify(targets[i]));
            const finalPoints = [...targets, ...fixed];
            for (let i = 0; i < finalPoints.length; i++)
                for (let j = i + 1; j < finalPoints.length; j++)
                    if (distance(finalPoints[i]!, finalPoints[j]!) < PARTY_MIN_GAP - 1e-4)
                        throw Error('guide-navigation-action-end-gap: ' + label(i) + '/' + label(j) + ' ' + JSON.stringify([finalPoints[i], finalPoints[j]]));
        }
        // 保留不动者，再在同区同一可达组件上安排活动目标。净距用合同的 1 米。
        for (let i = 0; i < players.length; i++)
            if (!final && !stationary[i]) {
                const local = locals[i]!,
                    desired = {x: raw[i]![1][1], y: raw[i]![1][2]},
                    nearest = (point: Point) => local.floor.nearest(point, local.zone);
                let selected: Point | undefined;
                for (let radius = 0; radius <= 96 && !selected; radius += PARTY_MIN_GAP)
                    for (let side = 0; side < (radius ? 32 : 1); side++) {
                        const angle = (side * Math.PI) / 16,
                            point = nearest({x: desired.x + Math.cos(angle) * radius, y: desired.y + Math.sin(angle) * radius});
                        if (local.floor.standable(point, local.zone) && reserved.every(other => distance(point, other) >= PARTY_MIN_GAP - 1e-4)) {
                            selected = point;
                            break;
                        }
                    }
                if (!selected) throw Error('guide-navigation-action-placement: P' + players[i] + ' ' + local.zone + ' ' + JSON.stringify(desired));
                targets[i] = selected;
                reserved.push(selected);
            }
        const route = (i: number, from: Point, to: Point) => {
            try {
                return locals[i]!.floor.path(from, to);
            } catch (error) {
                if (error instanceof Error && error.message.startsWith('guide-navigation-'))
                    throw new Error('guide-navigation-action-route: P' + players[i] + ' ' + a + '–' + b + ' ' + JSON.stringify([from, to]), {cause: error});
                throw error;
            }
        };
        const paths = players.map((player, i) => pathTrack(player, route(i, positions[i]!, targets[i]!))),
            moving = paths.flatMap((path, i) => (path.lengths.at(-1)! > EPS ? [i] : [])),
            orders = permutations(moving);
        let selected = schedule(
            paths,
            players.map(() => 0),
            fixed
        );
        if (!selected)
            for (const gap of [SLOT, SLOT * 2, SLOT * 4, SLOT * 8]) {
                for (const order of orders) {
                    selected = schedule(
                        paths,
                        players.map((_, i) => (moving.includes(i) ? order.indexOf(i) * gap : 0)),
                        fixed
                    );
                    if (selected) break;
                }
                if (selected) break;
            }
        if (!selected)
            for (const order of orders) {
                const points = positions.slice(),
                    frames = [points.slice()],
                    times = [0];
                let travelled = 0,
                    valid = true;
                for (const i of order) {
                    const path = avoiding(
                        points[i]!,
                        targets[i]!,
                        [...fixed, ...points.filter((_, other) => other !== i)],
                        (from, to) => route(i, from, to),
                        point => locals[i]!.floor.nearest(point, locals[i]!.zone)
                    );
                    if (!path) {
                        valid = false;
                        break;
                    }
                    for (const point of path.slice(1)) {
                        travelled += distance(points[i]!, point);
                        points[i] = point;
                        times.push(travelled);
                        frames.push(points.slice());
                    }
                }
                if (valid) {
                    selected = {times, frames};
                    break;
                }
            }
        if (!selected) selected = yielding(positions, targets, moving, fixed, route, (i, point) => locals[i]!.floor.nearest(point, locals[i]!.zone));
        if (!selected) throw Error('guide-navigation-action-gap: ' + players.join(',') + ' ' + a + '–' + b + ' ' + JSON.stringify([positions, targets]));
        const travel = selected.times.at(-1)!,
            duration = Math.max(seconds * (b - a), travel / WALK_SPEED);
        for (let i = 1; i < selected.times.length; i++) {
            const u = travel > EPS ? selected.times[i]! / travel : 1;
            push(clock + u * duration, a + (b - a) * u, selected.frames[i]!);
        }
        if (travel <= EPS) push(clock + duration, b, targets);
        clock += duration;
        elapsed.push(clock);
        positions = targets;
    }
    if (clock > EPS) for (const frames of output.values()) for (const frame of frames) frame[0] /= clock;
    else
        for (const [, frames] of output)
            frames.forEach((frame, i) => {
                frame[0] = semantic[Math.min(i, semantic.length - 1)]!;
            });
    return {tokens: output, timeMap: {from: semantic, to: clock > EPS ? elapsed.map(time => time / clock) : semantic.slice()}, seconds: clock};
}
