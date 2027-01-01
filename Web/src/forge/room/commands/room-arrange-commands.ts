import {z} from 'zod';
import {CommandFailure} from '../../lib/page-commands.ts';
import type {ResourceTransform} from '../../resource-contracts.ts';
import {blankRoomAttachedPieces} from '../blank-room-attach.ts';
import {defaultBlankRoomSnapSteps, snapBlankRoomPieces} from '../blank-room-snap.ts';
import {roomObjectKinds} from '../room-object-edit.ts';
import {mirrorRoomLocal} from '../room-part-transform.ts';
import {designOf, editDesign, expandGroups, float, notFound, vector, type RoomCommand} from './room-command-context.ts';

// 一批对象一起摆：整体平移、对齐到格、镜像。界面的多选动作和页面命令共用。

const moveParts: RoomCommand = {
    id: 'room.moveParts',
    workshop: 'room',
    summary:
        'Shift any number of objects by the same offset in one step, keeping how they stand to each other: pieces, groups (every piece in them), doorways, room doors, placement markers and attached models. What hangs on a moved piece moves along.',
    params: z.strictObject({
        parts: z.array(z.string().describe('Id of a piece, group, doorway, room door, placement marker or attached model')).min(1).describe('Objects to shift'),
        offset: vector('Metres to add to x, y, z')
    }),
    example: {parts: ['p1', 'exit-1'], offset: [4, 0, 0]},
    run: (draft, args: {parts: string[]; offset: number[]}) => {
        const kinds = roomObjectKinds(draft.document),
            named = expandGroups(designOf(draft), args.parts);
        const missing = named.find(id => !kinds.blank.has(id) && !kinds.decorations.has(id));
        if (missing) throw notFound('Object ' + missing, 'parts');
        const ids = new Set(named.flatMap(id => [id, ...blankRoomAttachedPieces(designOf(draft), id)])),
            shifted = (position: readonly number[]) => float(position.map((value, axis) => value + args.offset[axis]!));
        if ([...ids].some(id => kinds.blank.has(id)))
            editDesign(draft, next => {
                for (const row of [...next.parts, ...next.exits, ...(next.interiorDoors ?? []), ...(next.markers ?? [])])
                    if (ids.has(row.id)) row.position = shifted(row.position);
            });
        const models = draft.document.modelAttachments;
        if (models?.some(row => ids.has(row.id)))
            draft.document = {
                ...draft.document,
                modelAttachments: models.map(row =>
                    ids.has(row.id) ? {...row, transform: {...row.transform, position: shifted(row.transform.position)}} : row
                )
            };
        return {moved: ids.size};
    }
};

const step = (what: string, value: number) => z.number().min(0).describe(`${what}; default ${value}, 0 leaves it as it is`).optional();
const snapParts: RoomCommand = {
    id: 'room.snapParts',
    workshop: 'room',
    summary:
        'Round pieces to the building grid: walls, floors and other structure to the structure step, lamps and props to the small step, heights to vertical, every angle to rotate.',
    params: z.strictObject({
        parts: z.array(z.string().describe('Id of a piece or a group')).min(1).describe('Pieces to round'),
        structure: step('Horizontal step of structure in metres', defaultBlankRoomSnapSteps.structure),
        small: step('Horizontal step of lamps and props in metres', defaultBlankRoomSnapSteps.small),
        vertical: step('Height step in metres', defaultBlankRoomSnapSteps.vertical),
        rotate: step('Angle step in degrees', defaultBlankRoomSnapSteps.rotate)
    }),
    example: {parts: ['p1']},
    run: (draft, args: {parts: string[]; structure?: number; small?: number; vertical?: number; rotate?: number}) => {
        const {parts, ...steps} = args,
            design = designOf(draft),
            ids = new Set(expandGroups(design, parts, false));
        const missing = [...ids].find(id => !design.parts.some(piece => piece.id === id));
        if (missing) throw notFound('Piece or group ' + missing, 'parts');
        editDesign(draft, next => snapBlankRoomPieces(next, ids, {...defaultBlankRoomSnapSteps, ...steps}));
        return {parts: ids.size};
    }
};

const mirrorModels: RoomCommand = {
    id: 'room.mirrorModels',
    workshop: 'room',
    summary:
        'Mirror attached models left to right (axis x) or front to back (axis z), about the middle of what they cover together or about centre. Pieces of the room cannot be mirrored: turn them with room.movePart or room.flipPiece.',
    params: z.strictObject({
        models: z.array(z.string().describe('Id of an attached model')).min(1).describe('Models to mirror'),
        axis: z.enum(['x', 'z']).describe('The axis that is reversed'),
        centre: z.number().describe('Where on that axis the mirror stands, metres; default the middle of the models').optional()
    }),
    example: {models: ['model:1'], axis: 'x'},
    run: (draft, args: {models: string[]; axis: 'x' | 'z'; centre?: number}, env) => {
        const ids = new Set(args.models),
            at = args.axis === 'x' ? 0 : 2,
            all = draft.document.modelAttachments ?? [],
            rows = all.filter(row => ids.has(row.id));
        const missing = [...ids].find(id => !rows.some(row => row.id === id));
        if (missing) throw notFound('Attached model ' + missing, 'models');
        const box = args.centre === undefined ? env.modelBox(rows) : null,
            centre = args.centre ?? (box ? (box.min[at]! + box.max[at]!) / 2 : rows.reduce((sum, row) => sum + row.transform.position[at]!, 0) / rows.length);
        const mirrored = (id: string, transform: ResourceTransform) => {
            const next = mirrorRoomLocal(transform, args.axis, centre);
            if (!next) throw new CommandFailure('INVALID', 'Attached model ' + id + ' is turned and stretched so that it cannot be mirrored', 'models');
            return next;
        };
        draft.document = {
            ...draft.document,
            modelAttachments: all.map(row => (ids.has(row.id) ? {...row, transform: mirrored(row.id, row.transform)} : row))
        };
        return {models: ids.size};
    }
};

export const roomArrangeCommands = [moveParts, snapParts, mirrorModels];
