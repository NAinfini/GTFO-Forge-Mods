import {connectorAssembly as assemblyOf, plugOpening} from './room-door-match.ts';
import {plugReach} from './blank-room-spaces.ts';
import {blankRoomPieceCollider, blankRoomPieceEntry, blankRoomPieceRenderBox, type Box3} from './blank-room-parts.ts';
import {blankRoomExitPose, type BlankRoomDesign} from './blank-room-design.ts';
import {roomAirWallMode} from './room-air-wall.ts';
import type {RoomBoundary} from './room-boundaries.ts';

/**
/**
 * The space a doorway's connector needs left open inside its room, per 1 m of depth from the socket: the envelope of the vanilla
 * connector geometry on this room's side (plug-keepout.generated.json, measured by Tools/Forge/build-plug-keepout.ts) over every assembly
 * the game may build there (a drop's stairs or ladder shaft, a level plug, a cap), within the connector's slot of the room grid
 * (`plugReach` either side along the wall and into the room: vanilla geomorphs leave exactly that slot to the plug; the foliage some plugs
 * spill past it is decoration, not passage). Head room is the enemy navigation's (`navHeadroom`, 2.0 m) over the walked surface, or the lintel of the
 * largest door the candidates open when that is higher. A drop's far room is entered from above (the stairs or ladder come in at the
 * higher socket, `heightDelta` above its floor): there it is the measured walked surface plus
 * `heightDelta` plus the head room, so the far room's roof and ceiling parts under the descent block; the owning room keeps its slot open
 * down to the structure's lowest point. The room's own shell may touch it: a floor slab up to `shellFloor` above the lowest floor the
 * connector stands on, slabs, jambs and lintels overhanging its edges by `shellOverhang`, a perimeter wall up to `shellWall` in from the
 * wall line beside the opening; within `shellWall` the opening itself stays open. Map export and the map workshop read it from here;
 * the room workshop, which knows no height drop, draws `genericKeepOut` (the slot without floor, 7 m of head room).
 *
 * Boxes are in the doorway's own frame, the published (X-mirrored) one the workshops draw: +X along the wall, +Y up from this
 * room's socket, +Z out of the room, so the room side is z <= 0.
 */
export type KeepOutBoxes = readonly Box3[];
// A floor slab overhangs its 8 m cell by about 0.12 m, so slabs beside or beyond the slot still clear it.
const shellFloor = 0.5,
    shellWall = 1,
    shellOverhang = 0.25;
/** Clear height the enemy navigation needs: LG_BuildUnityGraphJob.Setup (0x12A6280) bakes the walkable graph with a 2.0 m agent height, and where a part leaves less there is no graph, so no enemy path. The player (a 1.85 m capsule) fits under less; the keep-out follows the enemy, a hint and never a refusal. */
export const navHeadroom = 2;
/** A doorway whose neighbour is unknown (the room workshop): vanilla geomorphs leave the 8 m slot without floor and 7 m of head room for any plug. */
export const genericHeadroom = 7;
export function genericKeepOut(): KeepOutBoxes {
    const reach = plugReach - shellOverhang;
    return [{min: [-reach, -shellFloor, -reach], max: [reach, genericHeadroom, -shellWall]}];
}

/**
 * `prefabs` are the assemblies the game may build at this doorway. `owner` is true when this room's socket is the one the assembly
 * stands at (the higher room of a drop, or the owning side of a level connector or cap); `heightDelta` is the neighbour's socket height
 * minus this room's. Null when no candidate has measured geometry on this side.
 *
 * Per 1 m of depth into the room (slice 0 is the doorway's own wall plane), from each candidate's envelope (plug-keepout.generated.json):
 * the far room of a drop takes the measured walked surface plus `heightDelta` plus the player's
 * head room; the owning room keeps open the slot down to the structure's lowest point.
 */
export function connectorKeepOut(
    prefabs: readonly string[],
    owner: boolean,
    heightDelta: number,
    opening?: {width: number; height: number} | null
): KeepOutBoxes | null {
    // A level doorway or a cap has no stairs or ladder to keep open: its connector's frame is no passage, and the door itself is the room's own wall.
    if (heightDelta === 0) return null;
    // A candidate without a measured door (an open passage) opens the doorway's own size.
    let box: Box3 | null = null,
        width = opening?.width ?? 0,
        height = opening?.height ?? 0;
    const walk: (number | undefined)[] = [],
        bottom: (number | undefined)[] = [];
    let enveloped = true;
    for (const prefab of prefabs) {
        const row = assemblyOf(prefab),
            side = owner ? row?.own : row?.far;
        if (!side) continue;
        // The far side stands at the owning socket, turned half round: (x, y, z) there is (-x, y + heightDelta, -z) here.
        const [x0, y0, z0, x1, y1, z1] = side as [number, number, number, number, number, number];
        const min: Box3['min'] = owner ? [x0, y0, z0] : [-x1, y0 + heightDelta, -z1],
            max: Box3['max'] = owner ? [x1, y1, z1] : [-x0, y1 + heightDelta, -z0];
        box = box
            ? {
                  min: [0, 1, 2].map(axis => Math.min(box!.min[axis]!, min[axis]!)) as Box3['min'],
                  max: [0, 1, 2].map(axis => Math.max(box!.max[axis]!, max[axis]!)) as Box3['max']
              }
            : {min, max};
        const env = row?.env;
        if (!env) enveloped = false;
        else if (owner)
            env.own.bottom.forEach((value, slice) => {
                if (value !== null) bottom[slice] = Math.min(bottom[slice] ?? Infinity, value);
            });
        else {
            env.far.walk.forEach((value, slice) => {
                if (value !== null) walk[slice] = Math.max(walk[slice] ?? -Infinity, value);
            });
        }
        const [w, h] = (plugOpening(prefab.toLowerCase()) ?? '').split('x').map(Number);
        if (w && h) {
            width = Math.max(width, w);
            height = Math.max(height, h);
        }
    }
    if (!box) return null;
    const floor = owner ? Math.min(0, heightDelta) : 0,
        reach = plugReach - shellOverhang;
    const level = height ? Math.max(height - shellOverhang, navHeadroom) : Infinity,
        half = width / 2 - shellOverhang;
    const x0 = Math.max(box.min[0], -reach),
        x1 = Math.min(box.max[0], reach),
        zFar = Math.max(box.min[2], -reach);
    const result: Box3[] = [];
    for (let slice = shellWall; -slice > zFar; slice++) {
        let low = Math.max(box.min[1], floor + shellFloor),
            high = Math.min(box.max[1], level);
        if (enveloped && owner) {
            // The slot stays open down to where the structure goes; a structure that stays at floor level needs no digging.
            const deepest = bottom[slice];
            if (deepest === undefined) continue;
            low = deepest < -1 ? Math.max(deepest + shellFloor, floor + shellFloor) : shellFloor;
        } else if (enveloped) {
            // The far room: the walker's head room over the walked surface, or the door's lintel when that is higher. The structure's own top is not passage.
            const walked = walk[slice] === undefined ? -Infinity : walk[slice]! + heightDelta + navHeadroom;
            high = Math.min(box.max[1], Math.max(level, walked));
        }
        const slab: Box3 = {min: [x0, low, Math.max(zFar, -slice - 1)], max: [x1, high, Math.min(box.max[2], -slice)]};
        if (slab.min[0] < slab.max[0] && slab.min[1] < slab.max[1] && slab.min[2] < slab.max[2]) result.push(slab);
    }
    // The opening itself is the room's own wall plane: its header above the door is shell, so only the door's own head room counts here.
    const doorTop = Math.min(box.max[1], level);
    if (half > 0 && doorTop > shellFloor) result.push({min: [-half, shellFloor, -shellWall], max: [half, doorTop, 0]});
    return result.length ? result : null;
}
/** The narrowest way the enemy navigation still bakes floor through: the diameter of agent type 0 (radius 0.5 m, Mods/ForgeEngine/Enemy/evidence/e2-spawn-space-20403457). */
export const navWidth = 1;
/**
 * Whether a level connector's own dressing leaves walkers a way through on both sides of the socket (plug-keepout.generated.json `approach`,
 * Tools/Forge/build-plug-keepout.ts `approachWidths`). A vanilla room's 16 m connector slot walks round a divider standing across the door; an
 * authored approach no wider than the door does not, so the connector settled for such a doorway is one that leaves `navWidth` open. Unmeasured is open.
 */
export function connectorApproachOpen(prefab: string): boolean {
    return (assemblyOf(prefab)?.approach ?? []).every(width => width >= navWidth);
}
/** The assemblies the game may build at a resolved doorway: its pinned one, or any of its pool. */
export function boundaryPrefabs(boundary: RoomBoundary): string[] {
    if (boundary.reason && boundary.reason !== 'bulkhead-runtime-selected') return [];
    return [...new Set([boundary.prefab, ...(boundary.chosenByGame ? boundary.pool : [])].filter((prefab): prefab is string => !!prefab))];
}
/** The keep-out of a resolved doorway, in its own frame (`createRoomBoundaryObject` places that frame in the room). */
export function boundaryKeepOut(boundary: RoomBoundary): KeepOutBoxes | null {
    const owner = boundary.kind === 'cap' || boundary.direction === 'down' || (boundary.direction === 'level' && boundary.geometryOwner);
    return connectorKeepOut(boundaryPrefabs(boundary), owner, boundary.heightDelta, boundary.opening);
}
/**
 * The passage a settled connector really makes through the room's wall, in the doorway's frame: the door's width, from the room's own door up to wherever the connector
 * goes through the socket plane: its gate, which a stepped plug holds part way down its stairs and which needs the door's whole height; without a gate `crossing`, measured
 * (a plug's raised middle lifts it even between two doors of one height), which only needs a walker's head room. On the far side of a drop the crossing is `heightDelta`
 * higher than the socket, which is how a wall that was fine for the room's own doorway comes to stand behind the door. Edges keep clear of what only touches them: a jamb, a low kerb, a lintel just over half a metre into the top of a door. Null for an unmeasured connector.
 */
const openingMargin = 0.6;
export function connectorOpening(prefab: string, owner: boolean, heightDelta: number, opening: {width: number; height: number}): Box3 | null {
    const row = assemblyOf(prefab);
    if (!row) return null;
    const [x, , z] = row.gate ?? [0, 0, 0],
        through = row.gate?.[1] ?? row.crossing ?? 0,
        [w, h] = (plugOpening(prefab.toLowerCase()) ?? '').split('x').map(Number);
    const width = w || opening.width,
        height = h || opening.height;
    if (!width || !height) return null;
    const along = owner ? x! : -x!,
        depth = owner ? z! : -z!,
        crossed = through + (owner ? 0 : heightDelta),
        low = Math.min(0, crossed),
        top = Math.max(height, crossed + (row.gate ? height : navHeadroom + openingMargin * 2));
    return {
        min: [along - width / 2 + shellOverhang, low + shellFloor, depth - shellWall],
        max: [along + width / 2 - shellOverhang, top - openingMargin, depth + shellWall]
    };
}
/**
 * The hole the connector's own frame leaves in the socket plane around `passage` (its measured `hole`, `farHole` on the far side of a drop): a round frame, an 8x8 ring or a
 * slot with no head shows the wall behind it above its door. The part of that hole above the door's head (the passage's top plus the lintel margin) up to the hole's top,
 * across the hole's width: a wall panel there is seen through the frame and is in the way. Beside the door nothing changes: a gate is built in its own frame there, which
 * the measured hole does not contain. Edges keep `shellOverhang` clear. Null when the hole reaches no higher than the door.
 */
export function connectorFrame(prefab: string, owner: boolean, heightDelta: number, passage: Box3): Box3 | null {
    const row = assemblyOf(prefab),
        hole = owner ? row?.hole : (row?.farHole ?? row?.hole);
    if (!hole) return null;
    const [h0, h1, top] = hole as [number, number, number],
        a0 = owner ? h0 : -h1,
        a1 = owner ? h1 : -h0,
        head = passage.max[1] + openingMargin,
        high = top + (owner ? 0 : heightDelta) - shellOverhang;
    return high > head
        ? {min: [Math.min(passage.min[0], a0 + shellOverhang), head, passage.min[2]], max: [Math.max(passage.max[0], a1 - shellOverhang), high, passage.max[2]]}
        : null;
}
/** Catalog classes that are wall panels whatever their shape, that people stand on or walk under (only their floor slabs are ever touched; the keep-out speaks for the rest), and the one that says nothing about what a part is. */
const panelClass = new Set(['architecture-walls']),
    groundClass = new Set(['architecture-floors', 'architecture-ceilings', 'architecture-platforms', 'architecture-stairs']),
    vagueClass = new Set(['architecture-structure']);
/** A panel by shape, for a part the catalog does not class or classes elsewhere but tags as a wall (the door head a room's door wall is built with): standing at least this tall and long, at most `shellWall` thick. */
const panelSide = 2;
function openingPartKind(piece: BlankRoomDesign['parts'][number], box: Box3): 'panel' | 'floor' | 'ground' | 'other' {
    if (roomAirWallMode(piece)) return 'other';
    const entry = blankRoomPieceEntry(piece),
        category = entry?.category ?? '';
    if (entry?.walkable || groundClass.has(category)) {
        // A floor slab: lying flat and thin, not a stair, platform or ceiling the author built on purpose.
        const flat = box.max[1] - box.min[1] <= shellWall;
        return flat && (category === 'architecture-floors' || !groundClass.has(category)) ? 'floor' : 'ground';
    }
    if (panelClass.has(category) || entry?.tagIds.includes('use:door')) return 'panel';
    if (category && !vagueClass.has(category) && !entry?.tagIds.includes('use:wall')) return 'other';
    const [dx, dy, dz] = [0, 1, 2].map(axis => box.max[axis]! - box.min[axis]!) as [number, number, number];
    return dy >= panelSide && Math.max(dx, dz) >= panelSide && Math.min(dx, dz) <= shellWall ? 'panel' : 'other';
}
/**
 * What a connection does to one room's parts: panels standing across the opening or anywhere in the hole the connector's frame leaves (`frame`, `connectorFrame`) are
 * `removed` from this room instance (whole, however much bigger than the door they are), and so are floor slabs lying in the connector's own slot (`slot`, its keep-out) or across the opening above the room's floor, however much bigger than the slot; anything else in the opening is `stuck`, and stairs, platforms and ceilings are left to the keep-out. A room with colliders of its own (an imported geomorph) builds
 * those whatever happens to its parts, so nothing can be taken out of it. A part much deeper than a wall does not stand across the door: it runs beside the doorway or stands
 * at an angle (its box takes in the corner of the opening), or is a whole mesh around the room's own hole. It is not taken out, and where the passage stands in that hole (`inOwnHole`), it is not in the way.
 */
export function clearOpening(
    design: Pick<BlankRoomDesign, 'parts' | 'colliders'>,
    opening: Box3,
    frame: Box3 | null,
    slot: KeepOutBoxes | null,
    position: readonly number[],
    outward: readonly number[],
    inOwnHole: boolean
): {removed: string[]; stuck: string[]} {
    const removed: string[] = [],
        stuck: string[] = [],
        whole = design.colliders?.length,
        length = Math.hypot(outward[0]!, outward[2]!) || 1;
    // A floor at the room's own level is what the door opens onto: across the opening only one above it is in the way.
    const raised: Box3 = {min: [opening.min[0], Math.max(opening.min[1], shellFloor), opening.min[2]], max: opening.max},
        floorZone = [raised, ...(slot ?? [])];
    for (const piece of design.parts) {
        const box = blankRoomPieceRenderBox(piece) ?? blankRoomPieceCollider(piece)?.box;
        if (!box) continue;
        const inOpening = keepOutOverlaps([opening], position, outward, true, box),
            inFrame = inOpening || (!!frame && keepOutOverlaps([frame], position, outward, true, box));
        if (!inFrame && !keepOutOverlaps(floorZone, position, outward, true, box)) continue;
        const kind = openingPartKind(piece, box);
        if (kind === 'floor') {
            if (keepOutOverlaps(floorZone, position, outward, true, box)) (whole ? stuck : removed).push(piece.id);
            continue;
        }
        if (kind === 'ground' || !inFrame) continue;
        const depth = (Math.abs(outward[0]!) * (box.max[0] - box.min[0]) + Math.abs(outward[2]!) * (box.max[2] - box.min[2])) / length;
        if (kind === 'panel' && !whole && depth <= shellWall * 2) removed.push(piece.id);
        // Only what stands in the passage itself is in the way of walkers; the rest of the frame's hole is just seen through.
        else if (inOpening && (!inOwnHole || depth <= shellWall * 2)) stuck.push(piece.id);
    }
    return {removed, stuck};
}
/**
 * Whether a doorway leaves its connector slot to the connector, as a vanilla geomorph does (a copied vanilla room keeps that): no floor in front of
 * the door, 1 to 3 m into the room across its width. The game then closes it unconnected with a vanilla cap, which fills the slot's floor and walls;
 * a doorway with floor in front of it is a wall the author built and is closed with flat panels in the door.
 */
export function slotLeftOpen(design: Pick<BlankRoomDesign, 'parts'>, exit: BlankRoomDesign['exits'][number]): boolean {
    const {position, outward} = blankRoomExitPose(exit),
        half = Number(exit.size.split('x')[0]) / 2 - shellOverhang;
    const front: KeepOutBoxes = [{min: [-half, -shellFloor, -3], max: [half, shellFloor, -shellWall]}];
    return !design.parts.some(piece => {
        const box = blankRoomPieceRenderBox(piece) ?? blankRoomPieceCollider(piece)?.box;
        if (!box || !keepOutOverlaps(front, position, outward, true, box)) return false;
        const kind = openingPartKind(piece, box);
        return kind === 'floor' || kind === 'ground';
    });
}
/**
 * Whether the room walls its approach in at the door's own width: on both sides a part stands within `navWidth` beyond the door edge, between
 * the door wall and the connector's reach. Walkers then cannot go round what the connector stands inside the door (connectorApproachOpen).
 */
export function approachWalled(design: Pick<BlankRoomDesign, 'parts'>, exit: BlankRoomDesign['exits'][number]): boolean {
    const {position, outward} = blankRoomExitPose(exit),
        half = Number(exit.size.split('x')[0]) / 2;
    return [1, -1].every(side => {
        const strip: KeepOutBoxes = [
            {
                min: [side > 0 ? half - shellOverhang : -half - navWidth, shellFloor, -plugReach],
                max: [side > 0 ? half + navWidth : -half + shellOverhang, navHeadroom, -shellWall]
            }
        ];
        return design.parts.some(piece => {
            const box = blankRoomPieceCollider(piece)?.box;
            return !!box && keepOutOverlaps(strip, position, outward, true, box);
        });
    });
}
/**
 * Whether a room-space box overlaps the keep-out of the doorway at `position`, looking out along `outward` (room space, y up).
 * `unity` is true for a room in the game's own frame (room designs and their exits), which mirrors X against the frame the boxes are
 * measured in, so their along-wall axis runs the other way. Touching is not overlapping.
 */
export function keepOutOverlaps(boxes: KeepOutBoxes, position: readonly number[], outward: readonly number[], unity: boolean, box: Box3): boolean {
    const length = Math.hypot(outward[0]!, outward[2]!) || 1,
        ox = outward[0]! / length,
        oz = outward[2]! / length,
        sign = unity ? -1 : 1;
    let a0 = Infinity,
        a1 = -Infinity,
        z0 = Infinity,
        z1 = -Infinity;
    for (const x of [box.min[0], box.max[0]])
        for (const z of [box.min[2], box.max[2]]) {
            const dx = x - position[0]!,
                dz = z - position[2]!,
                along = sign * (dx * oz - dz * ox),
                out = dx * ox + dz * oz;
            a0 = Math.min(a0, along);
            a1 = Math.max(a1, along);
            z0 = Math.min(z0, out);
            z1 = Math.max(z1, out);
        }
    const y0 = box.min[1] - position[1]!,
        y1 = box.max[1] - position[1]!,
        gap = 1e-3;
    return boxes.some(
        ({min, max}) => a1 > min[0] + gap && a0 < max[0] - gap && y1 > min[1] + gap && y0 < max[1] - gap && z1 > min[2] + gap && z0 < max[2] - gap
    );
}
