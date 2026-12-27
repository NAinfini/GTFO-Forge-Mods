import type {BlankRoomDesign, BlankRoomGroup, BlankRoomPiece} from './blank-room-design.ts';
import {blankRoomAttachedPieces} from './blank-room-attach.ts';
import {nextBlankRoomPieceNumber} from './blank-room-parts.ts';

const float = (values: readonly number[]) => values.map(value => Math.fround(value)) as [number, number, number];

// 零件清单的嵌套组（§4.5 方案 B）：组只记成员关系，零件始终存房间坐标，所以导出给游戏的清单本来就是平的。
// 选中、移动、复制都以零件所在的、作者自己建的最外层组为单位（从原版或导入节点展开的组只在结构树里分层）；组里再成组、解组只改这棵树。

type Design = Pick<BlankRoomDesign, 'parts' | 'groups'>;

/** The group and its ancestors, innermost first. */
export function blankRoomGroupChain(design: Design, group: string | undefined): string[] {
    const parents = new Map((design.groups ?? []).map(row => [row.id, row.parent])),
        chain: string[] = [];
    for (let at = group; at !== undefined && !chain.includes(at); at = parents.get(at)) chain.push(at);
    return chain;
}
/** The outermost group a piece belongs to, or undefined for a loose piece. */
export function blankRoomOuterGroup(design: Design, piece: Pick<BlankRoomPiece, 'group'>): string | undefined {
    return blankRoomGroupChain(design, piece.group).at(-1);
}
/** Every piece in the group or any group below it, in table order. */
export function blankRoomGroupPieces(design: Design, group: string): string[] {
    return design.parts.filter(piece => blankRoomGroupChain(design, piece.group).includes(group)).map(piece => piece.id);
}
/** The pieces a click on `id` stands for: the outermost group an author made around it, or the piece alone. A group expanded
 *  from a vanilla or imported node (`source`) only organises the structure tree: in a copied vanilla room every piece sits in
 *  its area's group, so a click standing for that group would select the whole area. */
export function blankRoomPieceUnit(design: Design, id: string): string[] {
    const piece = design.parts.find(row => row.id === id),
        expanded = new Set((design.groups ?? []).filter(group => group.source !== undefined).map(group => group.id));
    const outer =
        piece &&
        blankRoomGroupChain(design, piece.group)
            .filter(group => !expanded.has(group))
            .at(-1);
    const own = outer ? blankRoomGroupPieces(design, outer) : [id];
    // What hangs on a piece moves with it, so a click on the piece stands for everything hanging on it as well.
    return [...new Set(own.flatMap(member => [member, ...blankRoomAttachedPieces(design, member)]))];
}

/** Groups that still hold a piece somewhere below them; the rest are dropped. */
export function pruneBlankRoomGroups<T extends Design>(design: T): T {
    if (!design.groups) return design;
    const used = new Set(design.parts.flatMap(piece => blankRoomGroupChain(design, piece.group)));
    const groups = design.groups.filter(group => used.has(group.id));
    if (groups.length === design.groups.length) return design;
    if (groups.length) return {...design, groups};
    const {groups: _dropped, ...rest} = design;
    return rest as T;
}

export const groupNumber = (design: Design) => {
    let next = 1;
    for (const group of design.groups ?? []) {
        const match = /^g(\d+)$/.exec(group.id);
        if (match) next = Math.max(next, Number(match[1]) + 1);
    }
    return next;
};
/** The deepest group every named piece is inside, if any. */
function commonGroup(design: Design, ids: ReadonlySet<string>): string | undefined {
    const chains = design.parts.filter(piece => ids.has(piece.id)).map(piece => blankRoomGroupChain(design, piece.group));
    if (!chains.length) return undefined;
    return chains[0]!.find(group => chains.every(chain => chain.includes(group)));
}
/** Puts the named pieces into a new group inside the deepest group they share. A piece already inside a smaller group below
 *  that one brings its whole smaller group along, so the tree keeps every group it had. */
export function groupBlankRoomPieces(design: BlankRoomDesign, ids: ReadonlySet<string>, name: string): {design: BlankRoomDesign; group: string} {
    const parent = commonGroup(design, ids),
        id = 'g' + groupNumber(design),
        groups = (design.groups ?? []).map(row => ({...row}));
    groups.push({id, name, ...(parent ? {parent} : {})});
    const moved = new Set<string>();
    const parts = design.parts.map(piece => {
        if (!ids.has(piece.id)) return piece;
        const chain = blankRoomGroupChain(design, piece.group),
            below = parent ? chain.slice(0, chain.indexOf(parent)) : chain;
        const top = below.at(-1);
        if (top === undefined) return {...piece, group: id};
        moved.add(top);
        return piece;
    });
    for (const group of groups) if (moved.has(group.id)) group.parent = id;
    return {design: {...design, parts, groups}, group: id};
}
/** Dissolves each named group: its pieces and the groups inside it move up to its parent. */
export function ungroupBlankRoomGroups(design: BlankRoomDesign, dissolved: ReadonlySet<string>): BlankRoomDesign {
    const byId = new Map((design.groups ?? []).map(row => [row.id, row]));
    const lift = (group: string | undefined): string | undefined => {
        let at = group;
        while (at !== undefined && dissolved.has(at)) at = byId.get(at)?.parent;
        return at;
    };
    const groups = (design.groups ?? [])
        .filter(row => !dissolved.has(row.id))
        .map(row => {
            const parent = lift(row.parent);
            const next: BlankRoomGroup = {...row};
            if (parent) next.parent = parent;
            else delete next.parent;
            return next;
        });
    const parts = design.parts.map(piece => {
        if (!piece.group || !dissolved.has(piece.group)) return piece;
        const group = lift(piece.group);
        const next = {...piece};
        if (group) next.group = group;
        else delete next.group;
        return next;
    });
    const next: BlankRoomDesign = {...design, parts, groups};
    if (!groups.length) delete next.groups;
    return next;
}
/** The groups whole copies of `ids` need: each group with every piece below it copied is copied under a fresh id; a copied
 *  piece whose group is only partly copied lands in the copy of its nearest wholly copied group, or loose. */
export function copiedBlankRoomGroups(
    design: Design,
    ids: ReadonlySet<string>
): {groups: BlankRoomGroup[]; groupOf: (piece: BlankRoomPiece) => string | undefined} {
    const whole = new Set(
        (design.groups ?? [])
            .filter(group => {
                const members = blankRoomGroupPieces(design, group.id);
                return members.length > 0 && members.every(id => ids.has(id));
            })
            .map(group => group.id)
    );
    let number = groupNumber(design);
    const renamed = new Map<string, string>(),
        groups: BlankRoomGroup[] = [];
    for (const group of design.groups ?? []) if (whole.has(group.id)) renamed.set(group.id, 'g' + number++);
    for (const group of design.groups ?? []) {
        const id = renamed.get(group.id);
        if (!id) continue;
        const parent = group.parent && renamed.get(group.parent);
        groups.push({id, name: group.name, ...(parent ? {parent} : {}), ...(group.source ? {source: group.source} : {})});
    }
    return {
        groups,
        groupOf: piece =>
            blankRoomGroupChain(design, piece.group)
                .map(group => renamed.get(group))
                .find(Boolean)
    };
}

/** Copies of `ids`, one structural step along +X (so they do not sit inside the originals), in table order. A group copied whole
 *  is copied with them, so a copied door or stair building is again one group. */
export function copyBlankRoomPieces(design: BlankRoomDesign, ids: ReadonlySet<string>, step: number): {design: BlankRoomDesign; ids: string[]} {
    let number = nextBlankRoomPieceNumber(design.parts);
    const created: BlankRoomPiece[] = [];
    const {groups, groupOf} = copiedBlankRoomGroups(design, ids);
    for (const piece of design.parts)
        if (ids.has(piece.id)) {
            const copy = structuredClone(piece);
            copy.id = 'p' + number++;
            copy.position = float([piece.position[0] + step, piece.position[1], piece.position[2]]);
            const group = groupOf(piece);
            if (group) copy.group = group;
            else delete copy.group;
            created.push(copy);
        }
    return {
        design: {...design, parts: [...design.parts, ...created], ...(groups.length ? {groups: [...(design.groups ?? []), ...groups]} : {})},
        ids: created.map(piece => piece.id)
    };
}
