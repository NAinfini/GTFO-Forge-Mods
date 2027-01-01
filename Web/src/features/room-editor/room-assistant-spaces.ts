import type {RoomDocument} from '../../forge/room/room-library-model.ts';
import {blankRoomGridBounds, blankRoomSealOpen} from '../../forge/room/blank-room-design.ts';
import {blankRoomCellSize, blankRoomSpaces} from '../../forge/room/blank-room-spaces.ts';
import {doorwayGround, doorwayGroundTolerance} from '../../forge/room/blank-room-door-height.ts';
import {doorwayUse} from '../../forge/room/room-door-match.ts';
import {walkableCells, walkablePlan, type WalkableCell} from '../../forge/room/room-walkable.ts';
import {roomSealCaps, roomSealName} from './room-command-run.ts';

// room_read 里说房间空间的几段：可走区域、逐格明细、门洞的地面与封口。

const metres = (values: readonly number[]) => values.map(value => Math.round(value * 100) / 100);
type Box = {min: readonly number[]; max: readonly number[]};
/** How many free floor points an area lists. */
const spots = 12;

/** `solid`: the solid attached models as drawn, for what they block. */
function cellsOf(document: RoomDocument, solid: readonly ({id: string} & Box)[]) {
    const design = document.build!,
        spaces = blankRoomSpaces(design);
    return {
        spaces,
        cells: walkableCells(
            design,
            spaces,
            solid.map(row => ({id: row.id, min: [...row.min] as [number, number, number], max: [...row.max] as [number, number, number]}))
        )
    };
}

/** Free points spread over an area: each next one is the point farthest from those already taken, the first the one nearest the middle. */
function spread(cells: readonly WalkableCell[], middle: readonly number[]): number[][] {
    const free = cells.flatMap(cell => (cell.stand ? [cell.stand] : [])),
        far = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0]! - b[0]!, a[2]! - b[2]!);
    if (!free.length) return [];
    const taken = [free.reduce((best, point) => (far(point, middle) < far(best, middle) ? point : best))],
        distance = free.map(point => far(point, taken[0]!));
    while (taken.length < Math.min(spots, free.length)) {
        const at = distance.reduce((best, value, index) => (value > distance[best]! ? index : best), 0);
        taken.push(free[at]!);
        free.forEach((point, index) => (distance[index] = Math.min(distance[index]!, far(point, free[at]!))));
    }
    return taken.map(metres);
}

export function readAreas(document: RoomDocument, solid: readonly ({id: string} & Box)[]) {
    const {spaces, cells} = cellsOf(document, solid),
        laid = blankRoomGridBounds(document.build!),
        cellArea = blankRoomCellSize ** 2;
    return {
        laidFloorMetres: laid ? {width: laid.max[0] - laid.min[0], length: laid.max[1] - laid.min[1]} : null,
        walkableSquareMetres: cells.length * cellArea,
        areas: spaces.areas.map((area, index) => {
            const own = cells.filter(cell => cell.area === area.id),
                along = (axis: 0 | 1 | 2) => own.map(cell => cell.at[axis]),
                half = blankRoomCellSize / 2;
            return {
                id: area.id,
                name: document.layout.areas[index]?.name ?? String(index + 1),
                squareMetres: own.length * cellArea,
                freeSquareMetres: own.reduce((sum, cell) => sum + cell.free, 0),
                box: {
                    min: metres([Math.min(...along(0)) - half, Math.min(...along(1)), Math.min(...along(2)) - half]),
                    max: metres([Math.max(...along(0)) + half, Math.max(...along(1)), Math.max(...along(2)) + half])
                },
                floorHeights: [...new Set(metres(along(1)))].sort((a, b) => a - b),
                freeSpots: spread(own, area.graphSource),
                fullyBlockedCells: own.filter(cell => !cell.free).length
            };
        }),
        doors: spaces.boundaries.map(row => ({door: row.cut.id, from: row.from, to: row.to})),
        doorsWithoutFloor: spaces.problems.map(row => row.cut.id),
        plan: walkablePlan(cells)
    };
}
export function readCells(document: RoomDocument, solid: readonly ({id: string} & Box)[], blockedOnly: boolean, offset: number, limit: number) {
    const rows = cellsOf(document, solid).cells.filter(cell => !blockedOnly || cell.blockedBy.length);
    return {
        total: rows.length,
        offset,
        items: rows.slice(offset, offset + limit).map(cell => ({
            at: metres(cell.at),
            area: cell.area,
            freeSquareMetres: cell.free,
            ...(cell.stand ? {stand: metres(cell.stand)} : {}),
            ...(cell.blockedBy.length ? {blockedBy: cell.blockedBy.slice(0, 12)} : {})
        }))
    };
}

/** What a doorway's own panel shows beyond its place: the floor in front of it, what closes it and how the map may use it. */
export function doorwayFacts(document: RoomDocument, id: string) {
    const design = document.build!,
        exit = design.exits.find(row => row.id === id)!,
        ground = doorwayGround(design, exit),
        use = doorwayUse(design, id);
    return {
        groundHeight: ground === null ? null : metres([ground])[0]!,
        onGround: ground !== null && Math.abs(exit.position[1] - ground) <= doorwayGroundTolerance,
        seal: exit.seal ?? 'auto',
        subComplex: exit.subComplex ?? 'auto',
        canBeEnteredThrough: use.enter,
        canLeadOn: use.leadOn
    };
}
export const readSeals = () => ({
    seals: [
        {seal: 'auto', name: 'Flat wall panels (default)'},
        {seal: blankRoomSealOpen, name: 'Left open'},
        ...roomSealCaps().map(prefab => ({seal: prefab, name: roomSealName(prefab)}))
    ]
});
