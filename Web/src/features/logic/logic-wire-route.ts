import type {GraphPosition} from '../../forge/graph-document.ts';

/** Measured card bounds only. Group frames remain traversable. */
export interface WireObstacle {
    x: number;
    y: number;
    width: number;
    height: number;
}
/** Per displayed wire, shared by every authored hop. Linear clipping remains available after
 * the bounded route search is exhausted. These counters are also inspected by dense-case tests. */
const wireRouteLimits = {gridPerSearch: 4096, totalGridCells: 8192, expandedNodes: 8192, passes: 8} as const;
export interface WireRouteBudget {
    gridCells: number;
    expandedNodes: number;
    passes: number;
    obstacleChecks: number;
    clipChecks: number;
    rejectedGridCells: number;
    limited: boolean;
}
export const createWireRouteBudget = (): WireRouteBudget => ({
    gridCells: 0,
    expandedNodes: 0,
    passes: 0,
    obstacleChecks: 0,
    clipChecks: 0,
    rejectedGridCells: 0,
    limited: false
});
type Curve = readonly [GraphPosition, GraphPosition, GraphPosition, GraphPosition];
const middle = (a: GraphPosition, b: GraphPosition): GraphPosition => ({x: (a.x + b.x) / 2, y: (a.y + b.y) / 2});

/** Conservative subdivision checks the curve itself, including long wires with narrow obstacles. */
function curveCrossesCard(curve: Curve, box: WireObstacle, depth = 0): boolean {
    const [a, b, c, d] = curve;
    if (
        Math.max(a.x, b.x, c.x, d.x) <= box.x ||
        Math.min(a.x, b.x, c.x, d.x) >= box.x + box.width ||
        Math.max(a.y, b.y, c.y, d.y) <= box.y ||
        Math.min(a.y, b.y, c.y, d.y) >= box.y + box.height
    )
        return false;
    if (depth === 10) return true;
    const ab = middle(a, b),
        bc = middle(b, c),
        cd = middle(c, d),
        abc = middle(ab, bc),
        bcd = middle(bc, cd),
        half = middle(abc, bcd);
    return curveCrossesCard([a, ab, abc, half], box, depth + 1) || curveCrossesCard([half, bcd, cd, d], box, depth + 1);
}
/** The initial hull is shared by every obstacle test for this hop. Subdivision keeps
 * the same conservative collision rule, without rebuilding two arrays per distant card. */
export function curveCrossesCards(curve: Curve, boxes: readonly WireObstacle[]): boolean {
    const [a, b, c, d] = curve,
        left = Math.min(a.x, b.x, c.x, d.x),
        right = Math.max(a.x, b.x, c.x, d.x),
        top = Math.min(a.y, b.y, c.y, d.y),
        bottom = Math.max(a.y, b.y, c.y, d.y);
    for (const box of boxes) {
        if (right <= box.x || left >= box.x + box.width || bottom <= box.y || top >= box.y + box.height) continue;
        if (curveCrossesCard(curve, box)) return true;
    }
    return false;
}

const inside = (point: GraphPosition, box: WireObstacle) => point.x > box.x && point.x < box.x + box.width && point.y > box.y && point.y < box.y + box.height;
const clearance = 16;
/** A display-only Manhattan route through card-clear corridors. The endpoint stubs leave an output
 * rightwards and approach an input from the left. Authored bend points are routed one hop at a time.
 * A bend deliberately placed inside a card cannot avoid that card; only that endpoint's containing
 * rectangle is omitted for this hop. No document coordinates or saved bends are rewritten. */
function routeWithBlockers(
    from: GraphPosition,
    to: GraphPosition,
    obstacles: readonly WireObstacle[],
    budget: WireRouteBudget,
    padded: boolean
): GraphPosition[] | null {
    // A preferred stub is not an endpoint and cannot establish ownership of a nearby card.
    // Keep every other rectangle, reducing its visual clearance near the real endpoints and
    // shortening the stub before an obstacle. This also preserves fractional and narrow gaps.
    const distance = (point: GraphPosition, box: WireObstacle) =>
        Math.max(0, box.x - point.x, point.x - box.x - box.width, box.y - point.y, point.y - box.y - box.height);
    const boxes = obstacles
        .filter(box => !inside(from, box) && !inside(to, box))
        .map(box => {
            const padding = padded ? Math.min(clearance, distance(from, box) / 2, distance(to, box) / 2) : 0;
            return {x: box.x - padding, y: box.y - padding, width: box.width + 2 * padding, height: box.height + 2 * padding};
        });
    const stub = (point: GraphPosition, right: boolean) => {
        let length = clearance;
        for (const box of boxes) {
            if (point.y <= box.y || point.y >= box.y + box.height) continue;
            const gap = right ? box.x - point.x : point.x - box.x - box.width;
            if (gap >= 0) length = Math.min(length, gap / 2);
        }
        return {x: point.x + (right ? length : -length), y: point.y};
    };
    const start = stub(from, true),
        finish = stub(to, false);
    const xs = [...new Set([start.x, finish.x, ...boxes.flatMap(box => [box.x, box.x + box.width])])].sort((a, b) => a - b);
    const ys = [...new Set([start.y, finish.y, ...boxes.flatMap(box => [box.y, box.y + box.height])])].sort((a, b) => a - b);
    const width = xs.length,
        height = ys.length,
        total = width * height;
    if (total > wireRouteLimits.gridPerSearch || budget.gridCells + total > wireRouteLimits.totalGridCells) {
        budget.limited = true;
        budget.rejectedGridCells = Math.max(budget.rejectedGridCells, total);
        return null;
    }
    budget.gridCells += total;
    const xIndex = new Map(xs.map((x, index) => [x, index])),
        yIndex = new Map(ys.map((y, index) => [y, index]));
    // A difference grid marks obstructed horizontal/vertical segments in linear grid time,
    // instead of testing every candidate step against every card during the search.
    function blocked(horizontal: boolean) {
        const stride = width + 1,
            difference = new Int32Array(stride * (height + 1));
        for (const box of boxes) {
            const left = xIndex.get(box.x)!,
                right = xIndex.get(box.x + box.width)!,
                top = yIndex.get(box.y)!,
                bottom = yIndex.get(box.y + box.height)!;
            const x1 = left + (horizontal ? 0 : 1),
                x2 = right,
                y1 = top + (horizontal ? 1 : 0),
                y2 = bottom;
            if (x1 >= x2 || y1 >= y2) continue;
            difference[y1 * stride + x1]++;
            difference[y1 * stride + x2]--;
            difference[y2 * stride + x1]--;
            difference[y2 * stride + x2]++;
        }
        const result = new Uint8Array(total);
        for (let y = 0; y < height; y++)
            for (let x = 0, run = 0; x < width; x++) {
                const at = y * stride + x;
                run += difference[at];
                difference[at] = run + (y ? difference[at - stride] : 0);
                result[y * width + x] = difference[at] > 0 ? 1 : 0;
            }
        return result;
    }
    const horizontal = blocked(true),
        vertical = blocked(false);
    const first = yIndex.get(start.y)! * width + xIndex.get(start.x)!,
        last = yIndex.get(finish.y)! * width + xIndex.get(finish.x)!;
    const costs = new Float64Array(total).fill(Infinity),
        previous = new Int32Array(total).fill(-1);
    type Entry = {id: number; cost: number; score: number};
    const heap: Entry[] = [];
    const push = (entry: Entry) => {
        let at = heap.length;
        heap.push(entry);
        while (at) {
            const parent = (at - 1) >> 1;
            if (heap[parent].score <= entry.score) break;
            heap[at] = heap[parent];
            at = parent;
        }
        heap[at] = entry;
    };
    const pop = () => {
        const first = heap[0],
            tail = heap.pop()!;
        if (heap.length) {
            let at = 0;
            while (at * 2 + 1 < heap.length) {
                let child = at * 2 + 1;
                if (child + 1 < heap.length && heap[child + 1].score < heap[child].score) child++;
                if (heap[child].score >= tail.score) break;
                heap[at] = heap[child];
                at = child;
            }
            heap[at] = tail;
        }
        return first;
    };
    costs[first] = 0;
    push({id: first, cost: 0, score: Math.abs(start.x - finish.x) + Math.abs(start.y - finish.y)});
    while (heap.length) {
        const current = pop();
        if (current.cost !== costs[current.id]) continue;
        if (budget.expandedNodes >= wireRouteLimits.expandedNodes) {
            budget.limited = true;
            return null;
        }
        budget.expandedNodes++;
        if (current.id === last) break;
        const x = current.id % width,
            y = Math.floor(current.id / width);
        const visit = (next: number, distance: number) => {
            const cost = current.cost + distance;
            if (cost >= costs[next]) return;
            costs[next] = cost;
            previous[next] = current.id;
            push({id: next, cost, score: cost + Math.abs(xs[next % width] - finish.x) + Math.abs(ys[Math.floor(next / width)] - finish.y)});
        };
        if (x + 1 < width && !horizontal[current.id]) visit(current.id + 1, xs[x + 1] - xs[x]);
        if (y && !vertical[current.id - width]) visit(current.id - width, ys[y] - ys[y - 1]);
        if (y + 1 < height && !vertical[current.id]) visit(current.id + width, ys[y + 1] - ys[y]);
        if (x && !horizontal[current.id - 1]) visit(current.id - 1, xs[x] - xs[x - 1]);
    }
    // Failure is explicit. The caller can retry actual bounds, then draw only visible pieces;
    // a blocked search must never turn into a straight-through connection.
    if (!Number.isFinite(costs[last])) return null;
    const reversed: GraphPosition[] = [];
    for (let at = last; at !== -1; at = previous[at]) reversed.push({x: xs[at % width], y: ys[Math.floor(at / width)]});
    const points = [from, ...reversed.reverse(), to],
        route: GraphPosition[] = [];
    for (const point of points) {
        const last = route.at(-1);
        if (last?.x === point.x && last.y === point.y) continue;
        const before = route.at(-2);
        if (before && last && ((before.x === last.x && last.x === point.x) || (before.y === last.y && last.y === point.y))) {
            route[route.length - 1] = point;
            continue;
        }
        route.push(point);
    }
    return route;
}

/** Expand only when a candidate detour actually meets another card. Distant cards never enter
 * the coordinate grid. Every attempt is charged to the whole wire's bounded search budget. */
export function routeAroundCards(
    from: GraphPosition,
    to: GraphPosition,
    obstacles: readonly WireObstacle[],
    budget = createWireRouteBudget()
): GraphPosition[] | null {
    if (budget.limited) return null;
    const candidates = obstacles.filter(box => !inside(from, box) && !inside(to, box)),
        active = new Set<WireObstacle>();
    const crosses = (a: GraphPosition, b: GraphPosition, box: WireObstacle) =>
        Math.max(a.x, b.x) > box.x && Math.min(a.x, b.x) < box.x + box.width && Math.max(a.y, b.y) > box.y && Math.min(a.y, b.y) < box.y + box.height;
    const attempt = (padded: boolean) => {
        if (budget.passes >= wireRouteLimits.passes) {
            budget.limited = true;
            return null;
        }
        budget.passes++;
        return routeWithBlockers(from, to, [...active], budget, padded);
    };
    for (;;) {
        // Padding may close a physically open corridor. Retry actual bounds before declaring
        // the route unavailable; only real endpoint containment grants an owner exception.
        const route = attempt(true) ?? (budget.limited ? null : attempt(false));
        if (!route) return null;
        const blockers: WireObstacle[] = [];
        for (const box of candidates) {
            if (active.has(box)) continue;
            budget.obstacleChecks++;
            for (let index = 1; index < route.length; index++)
                if (crosses(route[index - 1], route[index], box)) {
                    blockers.push(box);
                    break;
                }
        }
        if (!blockers.length) return route;
        for (const box of blockers) active.add(box);
    }
}

/** Linear-size safe fallback: subtract the union of actual card interiors from the authored hop.
 * The visible pieces keep their endpoint order. A completely hidden hop legitimately has none. */
export function visibleWirePieces(
    from: GraphPosition,
    to: GraphPosition,
    obstacles: readonly WireObstacle[],
    budget: WireRouteBudget
): [GraphPosition, GraphPosition][] {
    const dx = to.x - from.x,
        dy = to.y - from.y,
        hidden: [number, number][] = [];
    // Conservatively round intersections outwards: reconstructing a boundary from its fraction
    // must not put the visible endpoint a floating-point unit inside the rectangle.
    const rounding =
        (Number.EPSILON * 8 * Math.max(1, Math.abs(from.x), Math.abs(from.y), Math.abs(to.x), Math.abs(to.y))) / Math.max(1, Math.abs(dx), Math.abs(dy));
    for (const box of obstacles) {
        budget.clipChecks++;
        if (inside(from, box) || inside(to, box)) continue;
        let low = 0,
            high = 1,
            miss = false;
        for (const [origin, delta, min, max] of [
            [from.x, dx, box.x, box.x + box.width],
            [from.y, dy, box.y, box.y + box.height]
        ]) {
            if (delta === 0) {
                if (origin <= min || origin >= max) {
                    miss = true;
                    break;
                }
                continue;
            }
            const a = (min - origin) / delta,
                b = (max - origin) / delta;
            low = Math.max(low, Math.min(a, b));
            high = Math.min(high, Math.max(a, b));
        }
        if (!miss && low < high) hidden.push([Math.max(0, low - rounding), Math.min(1, high + rounding)]);
    }
    hidden.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const point = (t: number): GraphPosition => (t === 0 ? {...from} : t === 1 ? {...to} : {x: from.x + dx * t, y: from.y + dy * t}),
        pieces: [GraphPosition, GraphPosition][] = [];
    let at = 0;
    for (const [low, high] of hidden) {
        if (low > at) pieces.push([point(at), point(low)]);
        at = Math.max(at, high);
    }
    if (at < 1) pieces.push([point(at), point(1)]);
    return pieces;
}
