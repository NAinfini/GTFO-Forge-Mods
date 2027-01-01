import {z} from 'zod';
import {createCommandRegistry, CommandFailure} from '../../lib/page-commands.ts';
import {roomEditorCommands} from './room-editor-commands.ts';
import {roomArrangeCommands} from './room-arrange-commands.ts';
import {roomAirWallComponentIds} from '../room-air-wall.ts';
import {blankRoomDoorSizes, blankRoomExitTurn, blankRoomSides, type BlankRoomDesign, type BlankRoomDoorSize, type BlankRoomSide} from '../blank-room-design.ts';
import {t} from '../../../shared/i18n/i18n.ts';
import {blankRoomOuterGroup, groupBlankRoomPieces, ungroupBlankRoomGroups} from '../blank-room-groups.ts';
import {roomPlacementCategories, roomPlacementMarkerSchema, type RoomPlacementCategory, type RoomPlacementMarker} from '../room-placement-markers.ts';
import {
    placeMarker,
    placementPose,
    roomEventDefaultName,
    roomPlacementWithCategory,
    updateRoomPlacementMarker,
    type RoomPlacementPick
} from '../room-placement.ts';
import {
    addLights,
    addStairs,
    addWallLine,
    blankRoomFloorTile,
    blankRoomWallCourse,
    defaultBlankRoomLightSpacing,
    fillDoorWalls,
    laySegment
} from '../blank-room-tools.ts';
import {blankRoomNewPiece, newBlankRoomExit, isRoomDoorRecipe, roomComponentAddReason} from '../room-component-add.ts';
import {attachBlankRoomPieces, blankRoomAttachProblem, followBlankRoomHost} from '../blank-room-attach.ts';
import {blankRoomPieceEntry, blankRoomPieceRenderBox, blankRoomReplacedPose} from '../blank-room-parts.ts';
import {copyRoomObjects, removeRoomObjects, renameRoomObject, roomObjectKinds} from '../room-object-edit.ts';
import {
    isSinglePieceSheet,
    placePrefabPieces,
    roomComponentExplodes,
    roomComponentGroupName,
    roomComponentPieces,
    type PlacedPrefabPieces
} from '../room-component-pieces.ts';
import {RoomEditRefusal} from '../room-edit-refusal.ts';
import {
    designOf,
    editDesign,
    expandGroups,
    float,
    notFound,
    refused,
    vector,
    type RoomCommand,
    type RoomCommandDraft,
    type RoomCommandEnv
} from './room-command-context.ts';

// 房间工坊的页面命令：界面按钮、视口里的拖放、删除键与聊天助手调用的是同一份执行。每条命令在作品的副本上改，
// 改完整体校验（不是合法的房间就整条拒绝，作品不变），一次提交 = 一步撤销。

const sides: readonly string[] = blankRoomSides,
    sizes: readonly string[] = blankRoomDoorSizes;
const side = z.enum(sides).describe('Compass side of the room: north is -Z, south +Z, east +X, west -X');
const size = z.enum(sizes).describe('Doorway opening, width x height in metres: 8x4 or 4x4');

/** The component a new or replacing piece uses: it must exist and be one a blank room takes as an ordinary piece. */
function pieceComponent(env: RoomCommandEnv, draft: RoomCommandDraft, id: string) {
    const entry = env.component(id);
    if (!entry)
        throw refused(
            draft,
            new RoomEditRefusal('room-edit-component-missing', 'Component ' + id + ' not found; search the component list for ids', id),
            'component'
        );
    if (isRoomDoorRecipe(id))
        throw refused(draft, new RoomEditRefusal('room-edit-component-door', 'Doorways are not pieces: use room.addExit', id), 'component');
    const reason = roomComponentAddReason(designOf(draft), entry);
    if (reason) {
        // The catalog says in its own words why the component cannot come in; a room with no space for it says so instead.
        const text = t(reason === 'unavailable' ? entry.addability.reasonKey : 'roomEditorPage.componentPicker.reason.' + reason);
        throw refused(
            draft,
            new RoomEditRefusal('room-edit-component-unavailable', 'This component cannot go into a blank room: ' + text, id, {reason: text}),
            'component'
        );
    }
    return entry;
}

const metres = (value: number) => Math.round(value * 100) / 100;
/** The room-space box the pieces cover together, in metres to the centimetre, or undefined when none is measured. */
function piecesBox(design: BlankRoomDesign, ids: readonly string[]): {min: number[]; max: number[]} | undefined {
    const boxes = design.parts.flatMap(piece => {
        const box = ids.includes(piece.id) ? blankRoomPieceRenderBox(piece) : undefined;
        return box ? [box] : [];
    });
    if (!boxes.length) return undefined;
    return {
        min: [0, 1, 2].map(axis => metres(Math.min(...boxes.map(box => box.min[axis]!)))),
        max: [0, 1, 2].map(axis => metres(Math.max(...boxes.map(box => box.max[axis]!))))
    };
}

const laySegmentCommand: RoomCommand = {
    id: 'room.laySegment',
    workshop: 'room',
    summary:
        'Lay a rectangle of floor and ceiling against one side of the room (the first one is centred on the origin), with walls and lamps around it and a doorway in the middle of that side. Walls, lamps and doorways are ordinary pieces afterwards.',
    params: z.strictObject({
        width: z.number().min(blankRoomFloorTile).describe('Floor width in metres, east-west: a multiple of 8 (the vanilla floor tile), 8 or more'),
        length: z.number().min(blankRoomFloorTile).describe('Floor length in metres, north-south: a multiple of 8 (the vanilla floor tile), 8 or more'),
        height: z.number().min(blankRoomWallCourse).describe('Wall height in metres: whole six-metre courses (6, 12, 18 ...)'),
        side: side.describe(
            'The side of the room the new floor is laid against, and where its doorway is. The first segment of an empty room can use any side'
        ),
        size,
        lightSpacing: z
            .number()
            .min(1)
            .describe('Metres between lamps along a wall; default ' + defaultBlankRoomLightSpacing)
            .optional()
    }),
    example: {width: 32, length: 32, height: 12, side: 'north', size: '8x4'},
    run: (draft, args) => {
        const design = editDesign(draft, next =>
            laySegment(next, {
                width: args.width,
                length: args.length,
                height: args.height,
                side: args.side as BlankRoomSide,
                size: args.size as BlankRoomDoorSize,
                lightSpacing: args.lightSpacing ?? defaultBlankRoomLightSpacing
            })
        );
        return {pieces: design.parts.length, doorways: design.exits.map(exit => exit.id)};
    }
};

const addLightsCommand: RoomCommand = {
    id: 'room.addLights',
    workshop: 'room',
    summary: 'Hang lamps every spacing metres along every outer wall, replacing the lamps this tool hung before.',
    params: z.strictObject({spacing: z.number().min(1).describe('Metres between lamps along a wall')}),
    example: {spacing: 13},
    run: (draft, args) => ({pieces: editDesign(draft, next => addLights(next, args.spacing)).parts.length})
};

const addWallCommand: RoomCommand = {
    id: 'room.addWall',
    workshop: 'room',
    summary:
        'Build a two-faced wall along a 4 m grid line, in six-metre courses. axis x puts the wall at x = at and runs along z from from to to; axis z the other way round.',
    params: z.strictObject({
        axis: z.enum(['x', 'z']).describe('x: the wall stands at x = at and runs along z; z: it stands at z = at and runs along x'),
        at: z.number().describe('Metres, a multiple of 4: the grid line the wall stands on'),
        from: z.number().describe('Metres, a multiple of 4: where the wall starts along its length'),
        to: z.number().describe('Metres, a multiple of 4, greater than from: where the wall ends'),
        height: z.number().min(blankRoomWallCourse).describe('Metres; rounded to whole six-metre courses')
    }),
    example: {axis: 'z', at: 0, from: -16, to: 16, height: 12},
    run: (draft, args) => ({
        pieces: editDesign(draft, next => addWallLine(next, {axis: args.axis, at: args.at, from: args.from, to: args.to, height: args.height})).parts.length
    })
};

const addStairsCommand: RoomCommand = {
    id: 'room.addStairs',
    workshop: 'room',
    summary:
        'Build a straight stair rising height metres from the point (x, z) towards direction, with a floor landing at the top. The run is twice as long as the rise.',
    params: z.strictObject({
        height: z.number().min(1).describe('Rise in metres, a multiple of 0.25, at least 1'),
        width: z.number().min(1).describe('Width in metres; the stair module is scaled across, the landing is whole 8 m floor tiles'),
        x: z.number().describe('Metres: where the stair starts'),
        z: z.number().describe('Metres: where the stair starts'),
        direction: side.describe('The way the stair climbs')
    }),
    example: {height: 4, width: 8, x: 0, z: 0, direction: 'north'},
    run: (draft, args) => ({
        pieces: editDesign(draft, next =>
            addStairs(next, {height: args.height, width: args.width, x: args.x, z: args.z, direction: args.direction as BlankRoomSide})
        ).parts.length
    })
};

const addExitCommand: RoomCommand = {
    id: 'room.addExit',
    workshop: 'room',
    summary: 'Add a doorway (a connection to another room) in the middle of the floor, level, facing +Z. Move and turn it with room.movePart.',
    params: z.strictObject({size: size.describe('Opening size; default the size of the first doorway').optional()}),
    example: {},
    run: (draft, args) => {
        let exit = '';
        editDesign(draft, next => {
            const added = newBlankRoomExit(next, args.size);
            exit = added.id;
            next.exits.push(added);
        });
        return {exit};
    }
};

const setEntranceCommand: RoomCommand = {
    id: 'room.setEntrance',
    workshop: 'room',
    summary:
        "Mark one doorway as the room's entrance, or leave door out to clear the mark. A room attached in the map workshop is then entered through that doorway only, and its other doorways only lead on. Without a mark any doorway that fits and is not marked as an exit can be chosen. Marking a doorway the entrance clears its exit mark. When the map makes the room its start room, the entrance mark does not apply.",
    params: z.strictObject({door: z.string().describe('Id of a doorway of the room; omit to clear').optional()}),
    example: {door: 'entrance'},
    run: (draft, args: {door?: string}) => {
        const design = designOf(draft);
        if (args.door !== undefined && !design.exits.some(row => row.id === args.door)) throw notFound('Doorway ' + args.door, 'door');
        editDesign(draft, next => {
            if (args.door === undefined) delete next.entrance;
            else {
                next.entrance = args.door;
                setExitMark(next, args.door, false);
            }
        });
        return args.door === undefined ? {} : {entrance: args.door};
    }
};

function setExitMark(design: {exitMarks?: string[]}, door: string, exit: boolean): void {
    const rest = (design.exitMarks ?? []).filter(id => id !== door),
        next = exit ? [...rest, door] : rest;
    if (next.length) design.exitMarks = next;
    else delete design.exitMarks;
}
const setExitCommand: RoomCommand = {
    id: 'room.setExit',
    workshop: 'room',
    summary:
        "Mark a doorway as one of the room's exits, or clear that mark. Once any exit is marked, a room attached in the map workshop takes the next room only at its marked exits, and is not entered through them; without exit marks every doorway leads on. Marking the entrance as an exit clears the entrance. Loops between two rooms ignore the marks.",
    params: z.strictObject({
        door: z.string().describe('Id of a doorway of the room'),
        exit: z.boolean().describe('true marks the doorway as an exit, false clears the mark')
    }),
    example: {door: 'door-2', exit: true},
    run: (draft, args: {door: string; exit: boolean}) => {
        const design = designOf(draft);
        if (!design.exits.some(row => row.id === args.door)) throw notFound('Doorway ' + args.door, 'door');
        editDesign(draft, next => {
            if (args.exit && next.entrance === args.door) delete next.entrance;
            setExitMark(next, args.door, args.exit);
        });
        return {exits: designOf(draft).exitMarks ?? []};
    }
};

const fillDoorWallsCommand: RoomCommand = {
    id: 'room.fillDoorWalls',
    workshop: 'room',
    summary:
        'Lay the walls and the head panels around a doorway, so it opens in a wall: walls and head panels this tool laid inside the opening are removed. The walls stand as high as the walls already beside the doorway, or height metres.',
    params: z.strictObject({
        door: z.string().describe('Id of a doorway of the room'),
        height: z
            .number()
            .min(blankRoomWallCourse)
            .describe('Wall height in metres, rounded to whole six-metre courses; default the height of the walls beside the doorway')
            .optional()
    }),
    example: {door: 'entrance'},
    run: (draft, args) => {
        const design = designOf(draft),
            exit = design.exits.find(row => row.id === args.door),
            interior = design.interiorDoors?.find(row => row.id === args.door);
        if (!exit && !interior) throw notFound('Doorway ' + args.door, 'door');
        return {
            pieces: editDesign(draft, next =>
                fillDoorWalls(
                    next,
                    exit
                        ? {kind: 'exterior', exit: next.exits.find(row => row.id === exit.id)!}
                        : {kind: 'interior', door: next.interiorDoors!.find(row => row.id === args.door)!},
                    args.height
                )
            ).parts.length
        };
    }
};

const addPieceCommand: RoomCommand = {
    id: 'room.addPiece',
    workshop: 'room',
    summary:
        'Place one vanilla component (a prop, a lamp, a wall, a floor tile) at a position. It stands upright the way it does in the game, with its rotation y set to yaw degrees (the same y room.movePart takes: yaw 0 is rotation y 0). A large prefab comes in as one group of single-model pieces, each editable on its own; a prefab that would take the room past its part limit is refused whole. Returns box, the room-space min and max corners (metres) of what was placed: vanilla pivots sit anywhere in the model, and room_components gives the same box for yaw 0 at the origin. A prefab also returns its group id, which room.movePart, room.copyParts and room.groupParts take for the whole group.',
    params: z.strictObject({
        component: z.string().describe('Component id from room_components'),
        position: vector('Metres x, y, z: room-local, y is up'),
        yaw: z.number().describe("Heading in degrees about the vertical axis, the piece's rotation y; default 0").optional()
    }),
    example: {component: roomAirWallComponentIds.all, position: [0, 0, 0]},
    run: (draft, args, env) => {
        const entry = pieceComponent(env, draft, args.component);
        const sheet = roomComponentExplodes(entry) ? roomComponentPieces(entry) : undefined;
        if (roomComponentExplodes(entry) && !sheet)
            throw refused(
                draft,
                new RoomEditRefusal('room-edit-prefab-not-ready', 'The parts of this prefab have not loaded yet; try again', entry.id),
                'component'
            );
        if (sheet && !isSinglePieceSheet(sheet)) {
            let placed: PlacedPrefabPieces | undefined;
            editDesign(draft, next => {
                placed = placePrefabPieces(next, sheet, blankRoomNewPiece(next, entry, args.position, args.yaw ?? 0), roomComponentGroupName(entry));
            });
            const box = piecesBox(designOf(draft), placed!.pieces);
            return {
                piece: placed!.pieces[0]!,
                pieces: placed!.pieces,
                group: placed!.group,
                ...(box ? {box} : {}),
                withoutModel: placed!.withoutModel,
                unpublished: sheet.unpublished
            };
        }
        let piece = '';
        editDesign(draft, next => {
            const added = blankRoomNewPiece(next, entry, args.position, args.yaw ?? 0);
            piece = added.id;
            next.parts.push(added);
        });
        const box = piecesBox(designOf(draft), [piece]);
        return {piece, ...(box ? {box} : {})};
    }
};

const movePartCommand: RoomCommand = {
    id: 'room.movePart',
    workshop: 'room',
    summary:
        "Move, turn or resize one piece, doorway or room door, or move a whole group. Give any of position, rotation and scale. A door stands wherever you put it, at any angle on all three axes, and has no scale; a room door still joins the two areas nearest its 4 m line. A group (a placed prefab, or pieces grouped with room.groupParts) takes position alone: the new centre of its pieces' origins, every piece shifted by the same offset.",
    params: z.strictObject({
        part: z.string().describe('Id of a piece, group, doorway or room door'),
        position: vector('Metres x, y, z', true),
        rotation: vector('Degrees x, y, z (Unity Euler angles)', true),
        scale: vector('Scale factors x, y, z', true)
    }),
    example: {part: 'p1', position: [0, 0, 0]},
    run: (draft, args) => {
        const {part, position, rotation, scale} = args as {part: string; position?: number[]; rotation?: number[]; scale?: number[]};
        if (!position && !rotation && !scale) throw new CommandFailure('BAD_ARGS', 'Give at least one of position, rotation, scale', 'position');
        const design = designOf(draft);
        if (design.exits.some(row => row.id === part)) {
            if (scale) throw refused(draft, new RoomEditRefusal('room-edit-door-scale', 'A doorway has no scale'), 'scale');
            editDesign(draft, next => {
                const row = next.exits.find(item => item.id === part)!;
                if (position) row.position = float(position);
                if (rotation) {
                    delete row.pitch;
                    delete row.roll;
                    Object.assign(row, blankRoomExitTurn(rotation));
                }
            });
            return {part};
        }
        if (design.interiorDoors?.some(row => row.id === part)) {
            if (scale) throw refused(draft, new RoomEditRefusal('room-edit-door-scale', 'A doorway has no scale'), 'scale');
            editDesign(draft, next => {
                const row = next.interiorDoors!.find(item => item.id === part)!;
                if (position) row.position = float(position);
                if (rotation) row.rotation = float(rotation);
            });
            return {part};
        }
        if (design.groups?.some(group => group.id === part)) {
            // A group moves whole, the way the inspector's group position does: position is the new centre of its pieces' origins.
            if (rotation || scale || !position)
                throw new CommandFailure('BAD_ARGS', 'A group only moves as a whole: give position alone, or turn and resize its pieces one by one', 'part');
            const members = expandGroups(design, [part]),
                origins = design.parts.filter(row => members.includes(row.id)).map(row => row.position);
            const offset = [0, 1, 2].map(axis => position[axis]! - origins.reduce((sum, origin) => sum + origin[axis]!, 0) / origins.length);
            editDesign(draft, next => {
                for (const row of next.parts) if (members.includes(row.id)) row.position = float(row.position.map((value, axis) => value + offset[axis]!));
            });
            return {part, pieces: members.length};
        }
        if (!design.parts.some(row => row.id === part)) throw notFound('Piece, group or door ' + part, 'part');
        editDesign(draft, next => {
            const row = next.parts.find(item => item.id === part)!,
                before = {position: row.position, rotation: row.rotation};
            if (position) row.position = float(position);
            if (rotation) row.rotation = float(rotation);
            if (scale) row.scale = float(scale);
            followBlankRoomHost(next, part, before, row);
        });
        return {part};
    }
};

const attachPartCommand: RoomCommand = {
    id: 'room.attachPart',
    workshop: 'room',
    summary:
        'Hang pieces on another piece (a particle effect on a lamp, a lamp on a wall): they follow it when it moves or turns, are deleted with it, and the game plays them on it. Leave host out to take the pieces off whatever they hang on. Their positions do not change.',
    params: z.strictObject({
        parts: z.array(z.string().describe('Id of a piece')).min(1).describe('Pieces to hang or take off'),
        host: z.string().describe('Id of the piece they hang on').optional()
    }),
    example: {parts: ['p2'], host: 'p1'},
    run: (draft, args) => {
        const ids = [...new Set<string>(args.parts)],
            design = designOf(draft);
        const missing = ids.find(id => !design.parts.some(piece => piece.id === id));
        if (missing) throw notFound('Piece ' + missing, 'parts');
        if (args.host !== undefined) {
            if (!design.parts.some(piece => piece.id === args.host)) throw notFound('Piece ' + args.host, 'host');
            const problem = blankRoomAttachProblem(design, ids, args.host);
            if (problem)
                throw refused(
                    draft,
                    new RoomEditRefusal(
                        'room-edit-attach',
                        problem === 'ring'
                            ? 'A piece cannot hang on itself or on a piece that hangs on it'
                            : 'An air wall cannot take part in hanging pieces on each other',
                        args.host
                    ),
                    'host'
                );
        }
        editDesign(draft, next => attachBlankRoomPieces(next, new Set(ids), args.host));
        return {parts: ids.length};
    }
};

const replacePartCommand: RoomCommand = {
    id: 'room.replacePart',
    workshop: 'room',
    summary:
        'Swap the component of pieces for another one; each replacement takes the place of its piece: turned to stand and face the same way, centred where it stood and on the same base.',
    params: z.strictObject({
        parts: z.array(z.string().describe('Id of a piece')).min(1).describe('Pieces to swap'),
        component: z.string().describe('Component id from room_components')
    }),
    example: {parts: ['p1'], component: roomAirWallComponentIds.players},
    run: (draft, args, env) => {
        const entry = pieceComponent(env, draft, args.component),
            ids = new Set<string>(args.parts);
        if (roomComponentExplodes(entry))
            throw refused(
                draft,
                new RoomEditRefusal(
                    'room-edit-prefab-replace',
                    'A large prefab comes in as many pieces and cannot stand in for one: delete the piece and place the prefab',
                    entry.id
                ),
                'component'
            );
        const missing = [...ids].find(id => !designOf(draft).parts.some(piece => piece.id === id));
        if (missing) throw notFound('Piece ' + missing, 'parts');
        // The piece becomes the new component, turned and moved to stand where the old one stood: what it said about its old vanilla object goes with it.
        editDesign(draft, next => {
            for (const piece of next.parts)
                if (ids.has(piece.id)) {
                    Object.assign(piece, blankRoomReplacedPose(piece, blankRoomPieceEntry(piece), entry));
                    piece.component = entry.id;
                    delete piece.node;
                    delete piece.geometry;
                    delete piece.moreMeshes;
                    delete piece.measured;
                }
        });
        return {parts: ids.size};
    }
};

const copyPartsCommand: RoomCommand = {
    id: 'room.copyParts',
    workshop: 'room',
    summary:
        'Copy pieces (with the groups they fill), doorways, room doors and attached models as new ones; a group id copies every piece of the group. Pieces are offset by step metres along +X so a copied wall continues the line; everything else is offset 2 m. Move the copies with room.movePart. Returns the new ids.',
    params: z.strictObject({
        parts: z
            .array(z.string().describe('Id of a piece, a group (all its pieces), a doorway, a room door or an attached model'))
            .min(1)
            .describe('Objects to copy'),
        step: z.number().describe('Offset of copied pieces along +X in metres, negative goes towards -X; omitted = 4 (one wall course)').optional()
    }),
    example: {parts: ['p1']},
    run: (draft, args: {parts: string[]; step?: number}) => {
        const build = designOf(draft),
            ids = expandGroups(build, args.parts),
            kinds = roomObjectKinds(draft.document);
        const copyable = (id: string) =>
            kinds.decorations.has(id) ||
            build.parts.some(piece => piece.id === id) ||
            build.exits.some(exit => exit.id === id) ||
            !!build.interiorDoors?.some(door => door.id === id);
        const missing = ids.find(id => !copyable(id));
        if (missing) throw notFound('Object ' + missing + ' (pieces, groups, doors and attached models can be copied)', 'parts');
        try {
            const result = copyRoomObjects(draft.document, ids, args.step ?? 4);
            draft.document = result.document;
            return {parts: result.ids};
        } catch (error) {
            throw refused(draft, error);
        }
    }
};

const markerCategories: readonly string[] = roomPlacementCategories;
const facings = {north: 180, east: 90, south: 0, west: 270} as const;

/** Which way a marker faces and an event marker's name: room.addMarker and room.setMarker take them alike. */
const markerLook = {
    facing: z.enum(Object.keys(facings)).describe('Compass side the marker looks towards: north is -Z, south +Z, east +X, west -X').optional(),
    yaw: z.number().describe('Exact facing in degrees about the up axis, instead of facing').optional(),
    name: z.string().describe('Name of an event marker, 1 to 256 characters without edge spaces; spawn is the spawn-point name').optional()
};
interface MarkerLook {
    facing?: keyof typeof facings;
    yaw?: number;
    name?: string;
}
function withMarkerLook(draft: RoomCommandDraft, marker: RoomPlacementMarker, args: MarkerLook): RoomPlacementMarker {
    let next = marker;
    if (args.facing !== undefined) next = {...next, yaw: facings[args.facing]};
    if (args.yaw !== undefined) next = {...next, yaw: Math.fround(args.yaw)};
    if (args.name !== undefined) {
        if (next.category !== 'event') throw refused(draft, new RoomEditRefusal('room-edit-marker-name', 'Only an event marker has a name'), 'name');
        const named = roomPlacementMarkerSchema.safeParse({...next, key: args.name});
        if (!named.success)
            throw refused(draft, new RoomEditRefusal('room-edit-marker-name', 'An event name is 1 to 256 characters without spaces at either end'), 'name');
        next = named.data;
    }
    return next;
}

const addMarkerCommand: RoomCommand = {
    id: 'room.addMarker',
    workshop: 'room',
    summary:
        'Mark a spot where the map may put a terminal, generator, container, item, HSU or an event (a point the level scripts address by name). The spot is set on the walkable floor at position (a small-item or big-item above a solid piece lands on its top); its area and facing (away from the nearest wall) are worked out, turn adds degrees to that facing, and facing or yaw sets it outright. category spawn is an event location named spawn, where enemies are spawned; name gives an event marker another name. Returns the marker id.',
    params: z.strictObject({
        category: z
            .enum([...markerCategories, 'spawn'])
            .describe(
                'What can stand here: a device (terminal, generator, generator-cluster, bulkhead-controller, disinfection, shuttlebox), a container (container, container-secure, container-cluster), an item (small-item, big-item), an HSU (hsu, hsu-cluster) or event / spawn'
            ),
        position: vector('Metres x, y, z: room-local, y is up; y falls to the floor below'),
        turn: z.number().describe('Degrees added to the automatic facing; default 0').optional(),
        ...markerLook
    }),
    example: {category: 'terminal', position: [0, 0, 0]},
    run: (draft, args: {category: RoomPlacementPick; position: number[]; turn?: number} & MarkerLook) => {
        let placed: RoomPlacementMarker | undefined;
        editDesign(draft, next => {
            const result = placeMarker(next, args.category, args.position, args.turn ?? 0);
            next.markers = result.design.markers;
            placed = next.markers?.find(row => row.id === result.id);
        });
        if (args.facing !== undefined || args.yaw !== undefined || args.name !== undefined) {
            const looked = withMarkerLook(draft, placed!, args);
            editDesign(draft, design => updateRoomPlacementMarker(design, looked));
        }
        return {marker: placed!.id};
    }
};

const setMarkerCommand: RoomCommand = {
    id: 'room.setMarker',
    workshop: 'room',
    summary:
        'Change a placement marker: what it is for (category), where it stands (position: it lands on the floor below as with room.addMarker, and its area follows), which way it faces, or the name of an event marker (same-named events are one group the game picks among). Give any of them. Returns where it stands.',
    params: z.strictObject({
        marker: z.string().describe('Id of a placement marker'),
        category: z.enum(markerCategories).describe('What can stand here; changing to event names it event, away from event drops its name').optional(),
        position: vector('Metres x, y, z: room-local, y is up; y falls to the floor below', true),
        exactHeight: z.boolean().describe('true keeps y as given instead of landing the marker on the floor below; default false').optional(),
        ...markerLook
    }),
    example: {marker: 'point-1', facing: 'north'},
    run: (draft, args: {marker: string; category?: RoomPlacementCategory; position?: number[]; exactHeight?: boolean} & MarkerLook) => {
        const design = designOf(draft),
            found = design.markers?.find(row => row.id === args.marker);
        if (!found) throw notFound('Placement marker ' + args.marker, 'marker');
        if (args.category === undefined && !args.position && args.facing === undefined && args.yaw === undefined && args.name === undefined)
            throw new CommandFailure('BAD_ARGS', 'Give at least one of category, position, facing, yaw, name', 'category');
        let next: RoomPlacementMarker = found;
        if (args.category !== undefined) next = roomPlacementWithCategory(next, args.category, roomEventDefaultName);
        if (args.position) {
            const pose = placementPose(design, args.position, next.category),
                [x, y, z] = args.position as [number, number, number];
            next = {...next, position: float([x, args.exactHeight ? y : (pose?.y ?? y), z]), ...(pose ? {area: pose.area} : {})};
        }
        const looked = withMarkerLook(draft, next, args);
        editDesign(draft, design => updateRoomPlacementMarker(design, looked));
        return {marker: args.marker, position: looked.position.map(metres)};
    }
};

const renameObjectCommand: RoomCommand = {
    id: 'room.renameObject',
    workshop: 'room',
    summary: 'Rename a part group. Pieces and doorways have no name of their own: group them to give them one.',
    params: z.strictObject({object: z.string().describe('Id of a group'), name: z.string().describe('The new name, not blank')}),
    example: {object: 'g1', name: 'North wall'},
    run: (draft, args: {object: string; name: string}) => {
        if (!designOf(draft).groups?.some(group => group.id === args.object)) throw notFound('Group ' + args.object, 'object');
        if (!args.name.trim()) throw new CommandFailure('BAD_ARGS', 'The name is empty', 'name');
        try {
            draft.document = renameRoomObject(draft.document, args.object, args.name);
        } catch (error) {
            throw refused(draft, error);
        }
        return {object: args.object};
    }
};

/** "Group N" in the site language, with the smallest N no group of the room is already called. */
function newGroupName(design: BlankRoomDesign): string {
    const taken = new Set((design.groups ?? []).map(group => group.name));
    let number = 1;
    while (taken.has(t('roomEditorPage.newGroupName', {number}))) number++;
    return t('roomEditorPage.newGroupName', {number});
}

const groupPartsCommand: RoomCommand = {
    id: 'room.groupParts',
    workshop: 'room',
    summary:
        'Put two or more pieces into one new group, so they are picked, moved and copied together. Pieces already in smaller groups bring those groups along; a group id brings the whole group. Returns the group id.',
    params: z.strictObject({
        parts: z.array(z.string().describe('Id of a piece or a group')).min(2).describe('Objects to group'),
        name: z.string().describe('Group name; default "Group N" with the first unused N').optional()
    }),
    example: {parts: ['p1', 'p2']},
    run: (draft, args: {parts: string[]; name?: string}) => {
        if (new Set(args.parts).size < 2) throw new CommandFailure('BAD_ARGS', 'Group at least two different objects', 'parts');
        const design = designOf(draft),
            ids = expandGroups(design, args.parts, false);
        const missing = ids.find(id => !design.parts.some(piece => piece.id === id));
        if (missing) throw notFound('Piece ' + missing, 'parts');
        let group = '';
        editDesign(draft, next => {
            const result = groupBlankRoomPieces(next, new Set(ids), args.name?.trim() || newGroupName(next));
            group = result.group;
            return result.design;
        });
        return {group};
    }
};

const ungroupPartsCommand: RoomCommand = {
    id: 'room.ungroupParts',
    workshop: 'room',
    summary:
        'Dissolve groups: give the id of a group, or of a piece to dissolve the outermost group it is in. What was inside the group moves up one level and stays in place.',
    params: z.strictObject({
        objects: z.array(z.string().describe('Id of a group or a piece in a group')).min(1).describe('Groups to dissolve, or members whose group is dissolved')
    }),
    example: {objects: ['g1']},
    run: (draft, args: {objects: string[]}) => {
        const ids = [...new Set<string>(args.objects)],
            design = designOf(draft);
        const dissolved = new Set<string>();
        for (const id of ids) {
            const piece = design.parts.find(row => row.id === id);
            if (piece) {
                const outer = blankRoomOuterGroup(design, piece);
                if (outer) dissolved.add(outer);
                else throw refused(draft, new RoomEditRefusal('room-edit-ungrouped', 'Piece ' + id + ' is in no group', id), 'objects');
            } else if (design.groups?.some(group => group.id === id)) dissolved.add(id);
            else throw notFound('Group or piece ' + id, 'objects');
        }
        editDesign(draft, next => ungroupBlankRoomGroups(next, dissolved));
        return {dissolved: dissolved.size};
    }
};

const removePartCommand: RoomCommand = {
    id: 'room.removePart',
    workshop: 'room',
    summary:
        'Delete objects of the room by id: pieces, groups (every piece in them), doorways, room doors, placement markers and attached models. What hangs on a deleted piece goes with it.',
    params: z.strictObject({
        parts: z.array(z.string().describe('Id of a piece, group, doorway, room door, placement marker or attached model')).min(1).describe('Objects to delete')
    }),
    example: {parts: ['p1']},
    run: (draft, args) => {
        const ids = expandGroups(designOf(draft), args.parts),
            kinds = Object.values(roomObjectKinds(draft.document));
        const missing = ids.find(id => !kinds.some(known => known.has(id)));
        if (missing) throw notFound('Object ' + missing, 'parts');
        try {
            draft.document = removeRoomObjects(draft.document, ids);
        } catch (error) {
            throw refused(draft, error);
        }
        return {removed: ids.length};
    }
};

/** 房间工坊的命令注册表：界面、聊天助手与 Node 里的清单生成器只认这一份。 */
export const roomCommands = createCommandRegistry<RoomCommandDraft, RoomCommandEnv>([
    laySegmentCommand,
    addLightsCommand,
    addWallCommand,
    addStairsCommand,
    addExitCommand,
    setEntranceCommand,
    setExitCommand,
    fillDoorWallsCommand,
    addPieceCommand,
    movePartCommand,
    attachPartCommand,
    copyPartsCommand,
    replacePartCommand,
    removePartCommand,
    addMarkerCommand,
    setMarkerCommand,
    renameObjectCommand,
    groupPartsCommand,
    ungroupPartsCommand,
    ...roomArrangeCommands,
    ...roomEditorCommands
]);
