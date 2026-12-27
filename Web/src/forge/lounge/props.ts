import {facingDegrees, furnitureOf, type Facing} from './furniture.ts';
import type {LoungeGeometry} from './geometry.ts';
import type {PropUse, Rect} from './layout.ts';
import type {Box} from './navigation.ts';

export interface PlacedProp {
    /** Unique per placed prop: its place, the layout's own id, or the group and index. */
    id: string;
    slug: string;
    u: number;
    v: number;
    /** Lift above the floor (on a table, on a wall). */
    lift: number;
    /** Sprite yaw in degrees (the model's direction 0 turned this far), derived from `facing` and the model's front. */
    yaw: number;
    /** The way the piece's front faces on the floor grid. */
    facing: Facing;
    /** Depth of the piece along its facing (metres): where its front edge is. */
    depth: number;
    /** What the prop opens on this screen (wardrobe, rack, board, showcase). */
    uses: readonly PropUse[];
    /** The server room point(s) or container the prop stands for (also its id), or null. */
    place: string | null;
    /** It has a context menu: a use of its own or a server place. */
    interactive: boolean;
    walkable: boolean;
    drawFirst: boolean;
    footprint: Box;
    height: number;
    /** The zone it was placed in. */
    group: string;
}

/** Gap left between a piece and the wall it stands against (metres). */
const WALL_GAP = 0.02;
const AXIS: Readonly<Record<Facing, {u: number; v: number}>> = {'+u': {u: 1, v: 0}, '-u': {u: -1, v: 0}, '+v': {u: 0, v: 1}, '-v': {u: 0, v: -1}};
const INTO: Readonly<Record<'-u' | '-v' | '+u' | '+v', Facing>> = {'-u': '+u', '-v': '+v', '+u': '-u', '+v': '-v'};

/**
 * World placement of every prop in the layout. A wall piece stands with its back on the wall and faces into the
 * room; a free piece faces its given grid direction. The sprite yaw follows from the facing and the model's own
 * front, and the footprint is the model's real size turned to that facing.
 */
export function placeProps(geometry: LoungeGeometry): PlacedProp[] {
    const {layout} = geometry,
        out: PlacedProp[] = [];
    for (const [group, list] of Object.entries(layout.props)) {
        const rects: readonly Rect[] | undefined = geometry.zones.find(row => row.id === group)?.rects;
        if (!rects) throw Error('Lounge prop group is not a zone: ' + group);
        list.forEach(({slug, at, options}, index) => {
            const spec = furnitureOf(slug),
                rect = rects[options.rect ?? 0];
            if (!rect) throw Error(`Lounge prop ${slug} names a missing rectangle in ${group}`);
            const facing: Facing = 'wall' in at ? INTO[at.wall] : at.facing,
                front = spec.front ?? 0;
            // The model's front axis is its depth: y normally, x for a model whose front is turned a quarter.
            const [w, d] = front % 2 === 0 ? [spec.size[0], spec.size[1]] : [spec.size[1], spec.size[0]];
            const across = AXIS[facing].u !== 0,
                fu = across ? d : w,
                fv = across ? w : d;
            let u: number, v: number;
            if ('wall' in at) {
                const side = at.wall;
                u = side === '-u' ? rect[0] + d / 2 + WALL_GAP : side === '+u' ? rect[2] - d / 2 - WALL_GAP : rect[0] + at.along;
                v = side === '-v' ? rect[1] + d / 2 + WALL_GAP : side === '+v' ? rect[3] - d / 2 - WALL_GAP : rect[1] + at.along;
            } else {
                u = rect[0] + at.u;
                v = rect[1] + at.v;
            }
            const lift = options.lift ?? 0,
                uses = options.use ?? [],
                place = options.place ?? null;
            if (!geometry.codeAt(u, v)) throw Error(`Lounge prop ${slug} stands outside the floor in ${group}`);
            out.push({
                id: place ?? options.id ?? `${group}:${index}`,
                slug,
                u,
                v,
                lift,
                yaw: (((facingDegrees[facing] - front * 90) % 360) + 360) % 360,
                facing,
                depth: d,
                uses,
                place,
                interactive: uses.length > 0 || place !== null,
                walkable: !!options.walkable || lift > 0,
                drawFirst: !!options.drawFirst,
                footprint: {u0: u - fu / 2, u1: u + fu / 2, v0: v - fv / 2, v1: v + fv / 2},
                height: spec.size[2],
                group
            });
        });
    }
    return out;
}
