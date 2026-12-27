import type {GraphPosition} from '../../forge/graph-document.ts';
import {createWireRouteBudget, curveCrossesCards, routeAroundCards, visibleWirePieces, type WireObstacle} from './logic-wire-route.ts';

type Segment = readonly [GraphPosition, GraphPosition, GraphPosition, GraphPosition];
/** A hop curves only when it runs forwards and stays fairly level. One that runs backwards or climbs more than a
 *  card's height (such as a wire between two bands of a folded layout) is drawn as a right-angled route through the gaps,
 *  so it never cuts a long diagonal across the graph. */
const curves = (start: GraphPosition, end: GraphPosition) => {
    const advance = end.x - start.x;
    return advance >= 32 && Math.abs(end.y - start.y) <= 240;
};
/** Wires leave and enter horizontally and pass through each bend point in turn; the handle length follows each hop's gap so short hops stay tight. */
export function wirePath(from: GraphPosition, to: GraphPosition, bends: readonly GraphPosition[] = [], obstacles: readonly WireObstacle[] = []) {
    const stops = [from, ...bends, to],
        segments: Segment[] = [],
        hops: number[] = [],
        routing = createWireRouteBudget();
    let obscured = false,
        routed = false;
    for (const [index, end] of stops.slice(1).entries()) {
        const start = stops[index],
            dx = Math.max(36, Math.abs(end.x - start.x) / 2),
            curve: Segment = [start, {x: start.x + dx, y: start.y}, {x: end.x - dx, y: end.y}, end];
        if (curves(start, end) && !curveCrossesCards(curve, obstacles)) {
            segments.push(curve);
            hops.push(index);
            continue;
        }
        routed = true;
        const route = routeAroundCards(start, end, obstacles, routing);
        if (route) {
            for (let at = 1; at < route.length; at++) {
                segments.push([route[at - 1], route[at - 1], route[at], route[at]]);
                hops.push(index);
            }
        } else {
            obscured = true;
            for (const [a, b] of visibleWirePieces(start, end, obstacles, routing)) {
                segments.push([a, a, b, b]);
                hops.push(index);
            }
        }
    }
    const d = segments
        .map(([a, b, c, d], index) => {
            const previous = segments[index - 1]?.[3],
                move = previous?.x === a.x && previous.y === a.y ? '' : `M${a.x},${a.y}`;
            return move + ` C${b.x},${b.y} ${c.x},${c.y} ${d.x},${d.y}`;
        })
        .join('');
    return {d, segments, hops, from, obscured, routed, routing};
}
export type WirePathShape = Pick<ReturnType<typeof wirePath>, 'd' | 'segments' | 'hops' | 'from' | 'obscured'>;
/** A moving card can invalidate the obstacle list without changing this wire's drawing.
 * Keep the displayed shape's identity in that case. A wire drawn as plain curves is only routed again when
 * a card that changed overlaps the curves' hull; every other wire keeps its last drawing. */
export function createWirePathSnapshot() {
    let previous: WirePathShape | undefined,
        last:
            | {from: GraphPosition; to: GraphPosition; bends: readonly GraphPosition[]; obstacles: readonly WireObstacle[]; hull: readonly number[]}
            | undefined;
    const overlaps = (box: WireObstacle, [left, top, right, bottom]: readonly number[]) =>
        box.x < right && box.x + box.width > left && box.y < bottom && box.y + box.height > top;
    const same = (a: WireObstacle, b: WireObstacle) => a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
    return (from: GraphPosition, to: GraphPosition, bends: readonly GraphPosition[], obstacles: readonly WireObstacle[]): WirePathShape => {
        if (
            previous &&
            last &&
            last.hull.length &&
            last.from.x === from.x &&
            last.from.y === from.y &&
            last.to.x === to.x &&
            last.to.y === to.y &&
            last.bends === bends &&
            last.obstacles.length === obstacles.length &&
            obstacles.every((box, index) => same(box, last!.obstacles[index]) || (!overlaps(box, last!.hull) && !overlaps(last!.obstacles[index], last!.hull)))
        ) {
            last.obstacles = obstacles;
            return previous;
        }
        const {d, segments, hops, obscured, routed} = wirePath(from, to, bends, obstacles),
            points = segments.flat();
        last = {
            from,
            to,
            bends,
            obstacles,
            hull:
                routed || obscured
                    ? []
                    : [
                          Math.min(...points.map(p => p.x)),
                          Math.min(...points.map(p => p.y)),
                          Math.max(...points.map(p => p.x)),
                          Math.max(...points.map(p => p.y))
                      ]
        };
        if (
            previous &&
            previous.d === d &&
            previous.obscured === obscured &&
            previous.from.x === from.x &&
            previous.from.y === from.y &&
            previous.hops.length === hops.length &&
            previous.hops.every((hop, index) => hop === hops[index])
        )
            return previous;
        previous = {d, segments, hops, from, obscured};
        return previous;
    };
}
function bezierSamples([a, b, c, d]: Segment): GraphPosition[] {
    return Array.from({length: 17}, (_, index) => {
        const t = index / 16,
            u = 1 - t;
        return {
            x: u * u * u * a.x + 3 * u * u * t * b.x + 3 * u * t * t * c.x + t * t * t * d.x,
            y: u * u * u * a.y + 3 * u * u * t * b.y + 3 * u * t * t * c.y + t * t * t * d.y
        };
    });
}
/** Bounding boxes first: the wires an author actually cuts are the ones far from the cursor. */
function segmentsCross(a: GraphPosition, b: GraphPosition, c: GraphPosition, d: GraphPosition): boolean {
    if (
        Math.max(c.x, d.x) < Math.min(a.x, b.x) ||
        Math.min(c.x, d.x) > Math.max(a.x, b.x) ||
        Math.max(c.y, d.y) < Math.min(a.y, b.y) ||
        Math.min(c.y, d.y) > Math.max(a.y, b.y)
    )
        return false;
    const side = (p: GraphPosition, q: GraphPosition, r: GraphPosition) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
    const ab = side(a, b, c),
        ba = side(a, b, d),
        cd = side(c, d, a),
        dc = side(c, d, b);
    const onSegment = (p: GraphPosition, q: GraphPosition, r: GraphPosition) =>
        r.x >= Math.min(p.x, q.x) && r.x <= Math.max(p.x, q.x) && r.y >= Math.min(p.y, q.y) && r.y <= Math.max(p.y, q.y);
    if ((ab === 0 && onSegment(a, b, c)) || (ba === 0 && onSegment(a, b, d)) || (cd === 0 && onSegment(c, d, a)) || (dc === 0 && onSegment(c, d, b)))
        return true;
    return ab !== 0 && ba !== 0 && cd !== 0 && dc !== 0 && ab > 0 !== ba > 0 && cd > 0 !== dc > 0;
}
/** Whether the straight cut from `a` to `b` crosses the drawn wire. */
export function wireCrosses(
    from: GraphPosition,
    to: GraphPosition,
    bends: readonly GraphPosition[],
    a: GraphPosition,
    b: GraphPosition,
    obstacles: readonly WireObstacle[] = []
): boolean {
    for (const segment of wirePath(from, to, bends, obstacles).segments) {
        const points = bezierSamples(segment);
        for (let index = 1; index < points.length; index++) if (segmentsCross(a, b, points[index - 1], points[index])) return true;
    }
    return false;
}
/** The drawn wire's middle: halfway along its middle hop (a cubic at t=½), where the insert button sits. */
export function wireMidpoint(
    from: GraphPosition,
    to: GraphPosition,
    bends: readonly GraphPosition[] = [],
    obstacles: readonly WireObstacle[] = []
): GraphPosition {
    return wirePathMidpoint(wirePath(from, to, bends, obstacles));
}
/** Reuse a rendered route rather than routing it again just to place its insertion control. */
export function wirePathMidpoint({segments, from, obscured}: Pick<ReturnType<typeof wirePath>, 'segments' | 'from' | 'obscured'>): GraphPosition {
    if (!segments.length) return {...from};
    // Tiny clipped gaps are not good places for a marker or a new card. Prefer the longest
    // visible piece when the route is obscured; never put its control back in a hidden span.
    const longest = obscured
        ? segments.reduce((best, segment) =>
              Math.hypot(segment[3].x - segment[0].x, segment[3].y - segment[0].y) > Math.hypot(best[3].x - best[0].x, best[3].y - best[0].y) ? segment : best
          )
        : undefined;
    const [a, b, c, d] = longest ?? segments[Math.floor(segments.length / 2)];
    // An even hop count puts the middle on a bend point itself.
    if (!obscured && segments.length % 2 === 0) return {...a};
    return {x: (a.x + 3 * b.x + 3 * c.x + d.x) / 8, y: (a.y + 3 * b.y + 3 * c.y + d.y) / 8};
}
/** How close the drawn wire passes to a point, and which hop between bends passes closest. */
export function wireNearest(
    from: GraphPosition,
    to: GraphPosition,
    bends: readonly GraphPosition[],
    point: GraphPosition,
    obstacles: readonly WireObstacle[] = []
) {
    let hop = 0,
        distance = Infinity;
    const path = wirePath(from, to, bends, obstacles);
    for (const [at, segment] of path.segments.entries()) {
        const points = bezierSamples(segment);
        for (let index = 1; index < points.length; index++) {
            const a = points[index - 1],
                b = points[index],
                dx = b.x - a.x,
                dy = b.y - a.y,
                length = dx * dx + dy * dy;
            const t = length ? Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / length)) : 0;
            const gap = Math.hypot(a.x + t * dx - point.x, a.y + t * dy - point.y);
            if (gap < distance) {
                distance = gap;
                hop = path.hops[at];
            }
        }
    }
    return {hop, distance};
}
