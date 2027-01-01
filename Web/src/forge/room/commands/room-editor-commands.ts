import {z} from 'zod';
import {CommandFailure} from '../../lib/page-commands.ts';
import {validateModelPartAppearance, identityModelTransform, type ModelPartAppearance} from '../../composed-model.ts';
import {readModelAttachments} from '../../model-assembly.ts';
import {validateResourceTransform} from '../../resource-schema.ts';
import {quaternionFromDegrees} from '../../rotation.ts';
import type {ResourceTransform} from '../../resource-contracts.ts';
import {blankRoomDoorSizes, blankRoomInteriorDoorKinds, blankRoomSealOpen} from '../blank-room-design.ts';
import {doorwayGround} from '../blank-room-door-height.ts';
import {blankRoomFlippedPiece} from '../blank-room-parts.ts';
import {firstInteriorDoor} from '../room-component-add.ts';
import {designOf, editDesign, float, notFound, refused, vector, type RoomCommand} from './room-command-context.ts';

// 房间工坊右栏、结构树和视口里的编辑，每一种一条命令；聊天、forge.batch 与界面走同一批。

const rename: RoomCommand = {
    id: 'room.rename',
    workshop: 'room',
    summary: 'Rename the room. An empty name is kept while typing; the room then shows a problem until it has one.',
    params: z.strictObject({name: z.string().describe('The room name')}),
    example: {name: 'Pump hall'},
    run: (draft, args: {name: string}) => {
        draft.document = {...draft.document, name: args.name};
        return null;
    }
};

const quaternion = (description: string) => z.array(z.number().describe('x, y, z or w')).min(4).max(4).describe(description);
const setTransform: RoomCommand = {
    id: 'room.setTransform',
    workshop: 'room',
    summary:
        'Place an attached model: position in metres, rotation (as x, y, z degrees in rotationDegrees, or as a quaternion in rotation) and scale factors (a negative factor mirrors it; not 0). standAt puts it down on a point instead: the middle of its underside, as drawn with the new turn and size, lands there, wherever the model has its origin. Only what is given changes. Pieces and doors move with room.movePart.',
    params: z.strictObject({
        object: z.string().describe('Id of an attached model'),
        position: vector('Metres x, y, z of its origin; room_read section models lists it', true),
        standAt: vector('Metres x, y, z of a point on a floor or a table top (room_read section areas lists free floor points), instead of position', true),
        rotationDegrees: vector('Rotation as degrees x, y, z', true),
        rotation: quaternion('Rotation as a quaternion x, y, z, w; instead of rotationDegrees').optional(),
        scale: vector('Scale factors x, y, z', true)
    }),
    example: {object: 'model:1', position: [0, 1, 0], rotationDegrees: [0, 90, 0], scale: [1, 1, 1]},
    run: (draft, args: {object: string; position?: number[]; standAt?: number[]; rotationDegrees?: number[]; rotation?: number[]; scale?: number[]}, env) => {
        const document = draft.document,
            row = document.modelAttachments?.find(item => item.id === args.object);
        if (!row) throw notFound('Attached model ' + args.object, 'object');
        if (!args.position && !args.standAt && !args.rotationDegrees && !args.rotation && !args.scale)
            throw new CommandFailure('BAD_ARGS', 'Give position, standAt, rotationDegrees, rotation or scale', 'position');
        if (args.position && args.standAt) throw new CommandFailure('BAD_ARGS', 'Give position or standAt, not both', 'standAt');
        if (args.rotationDegrees && args.rotation) throw new CommandFailure('BAD_ARGS', 'Give rotationDegrees or rotation, not both', 'rotation');
        const transform = {
            position: args.position ?? row.transform.position,
            rotation: args.rotationDegrees ? quaternionFromDegrees(args.rotationDegrees) : (args.rotation ?? row.transform.rotation),
            scale: args.scale ?? row.transform.scale
        } as unknown as ResourceTransform;
        if (args.standAt) {
            const turned = env.modelBox([{id: args.object, transform}]);
            if (!turned)
                throw new CommandFailure(
                    'INVALID',
                    'The model is not drawn yet, so its size is unknown: call view_capture (it waits for the view) and try again',
                    'standAt'
                );
            transform.position = float([
                transform.position[0]! + args.standAt[0]! - (turned.min[0]! + turned.max[0]!) / 2,
                transform.position[1]! + args.standAt[1]! - turned.min[1]!,
                transform.position[2]! + args.standAt[2]! - (turned.min[2]! + turned.max[2]!) / 2
            ]);
        }
        try {
            validateResourceTransform(transform);
        } catch (error) {
            throw refused(draft, error, 'position');
        }
        draft.document = {...document, modelAttachments: document.modelAttachments!.map(item => (item.id === args.object ? {...item, transform} : item))};
        return {object: args.object, position: [...transform.position]};
    }
};
const setLook: RoomCommand = {
    id: 'room.setLook',
    workshop: 'room',
    summary:
        'Colour and surface of one attached model or one piece, replacing the look it has; leave look out to go back to its own surface. An attached model keeps it in the game. On a piece it only shows in the editor: in the game a vanilla piece keeps its vanilla materials, so for a coloured object use an attached model.',
    params: z.strictObject({
        object: z.string().describe('Id of a piece or an attached model'),
        look: z
            .strictObject({
                tint: z.array(z.number().min(0).describe('Red, green or blue; above 1 is brighter')).min(3).max(3).describe('Colour').optional(),
                glow: z
                    .strictObject({
                        // The model format keeps glow colour in 0-1 and carries over-bright light in brightness (composed-model.ts, contract surface rule).
                        color: z.array(z.number().min(0).max(1).describe('Red, green or blue')).min(3).max(3).describe('Glow colour'),
                        brightness: z.number().min(0).describe('1 is normal')
                    })
                    .describe('Glow')
                    .optional(),
                invisible: z.boolean().describe('true: not drawn but still casts its shadow; false: shown').optional()
            })
            .describe("The whole look: a field left out goes back to the object's own surface (room_read lists the look it has)")
            .optional()
    }),
    example: {object: 'p1', look: {tint: [1, 0, 0]}},
    run: (draft, args: {object: string; look?: ModelPartAppearance}) => {
        if (args.look !== undefined)
            try {
                validateModelPartAppearance(args.look);
            } catch (error) {
                throw refused(draft, error, 'look');
            }
        const document = draft.document,
            look = args.look;
        if (document.modelAttachments?.some(row => row.id === args.object)) {
            draft.document = {
                ...document,
                modelAttachments: document.modelAttachments.map(row => {
                    if (row.id !== args.object) return row;
                    const {appearance: _old, ...rest} = row;
                    return look ? {...rest, appearance: look} : rest;
                })
            };
            return null;
        }
        if (!document.build?.parts.some(piece => piece.id === args.object)) throw notFound('Piece or attached model ' + args.object, 'object');
        editDesign(draft, next => {
            const row = next.parts.find(item => item.id === args.object)!;
            if (look) row.appearance = look;
            else delete row.appearance;
        });
        return null;
    }
};

const setCollision: RoomCommand = {
    id: 'room.setCollision',
    workshop: 'room',
    summary:
        'Make an attached model solid or not: solid means players stand on it and are blocked by it and enemies path around it. A vanilla model uses its own collision, or its own mesh where it has none. An imported model only blocks where its file carries collision shapes (nodes named COL_); without them it stays passable even when solid, so put air walls (room.addPiece with recipe:air-wall) in it instead.',
    params: z.strictObject({object: z.string().describe('Id of an attached model'), solid: z.boolean().describe('true: solid; false: players pass through')}),
    example: {object: 'model:1', solid: true},
    run: (draft, args: {object: string; solid: boolean}) => {
        const document = draft.document;
        if (!document.modelAttachments?.some(row => row.id === args.object)) throw notFound('Attached model ' + args.object, 'object');
        draft.document = {
            ...document,
            modelAttachments: document.modelAttachments.map(row => {
                if (row.id !== args.object) return row;
                const {collision: _old, ...rest} = row;
                return args.solid ? {...rest, collision: 'native' as const} : rest;
            })
        };
        return null;
    }
};

const flipPiece: RoomCommand = {
    id: 'room.flipPiece',
    workshop: 'room',
    summary: 'Turn a piece that has a front (a wall, a sign) to face the other way, in place.',
    params: z.strictObject({piece: z.string().describe('Id of a piece')}),
    example: {piece: 'p1'},
    run: (draft, args: {piece: string}) => {
        if (!designOf(draft).parts.some(row => row.id === args.piece)) throw notFound('Piece ' + args.piece, 'piece');
        editDesign(draft, next => {
            const index = next.parts.findIndex(item => item.id === args.piece);
            next.parts[index] = blankRoomFlippedPiece(next.parts[index]!);
        });
        return null;
    }
};

const setDoor: RoomCommand = {
    id: 'room.setDoor',
    workshop: 'room',
    summary:
        "Change a doorway or a room door: its size, a room door's kind (none is an open passage, random goes back to the game's pick), a doorway's seal (what closes it when no room is attached), its height (onGround) or a doorway's SubComplex (the vanilla sub-area number the game reads when it picks a connector: 0 DigSite, 1 Refinery, 2 Storage, 3 DataCenter, 4 Lab, 5 All, 6 Floodways, 7 Mining_Reactor, 8 Transition, 9 Tech_Reactor, 10 Tech_Portal, 11 Gardens, 12 Mining_Portal; auto is 2). Give any of them.",
    params: z.strictObject({
        door: z.string().describe('Id of a doorway or room door'),
        size: z.enum(blankRoomDoorSizes).describe('Door size').optional(),
        kind: z
            .enum(['random', ...blankRoomInteriorDoorKinds])
            .describe('Kind of a room door')
            .optional(),
        seal: z
            .string()
            .describe(
                'What closes a doorway nothing connects to: auto (flat wall panels), open (left open), or a vanilla cap prefab path from room_read section seals'
            )
            .optional(),
        onGround: z
            .literal(true)
            .describe(
                'Puts a doorway at the height of the floor in front of it (room_read section openings gives groundHeight), as every vanilla doorway stands'
            )
            .optional(),
        subComplex: z
            .union([z.literal('auto'), z.number().int().min(0).max(12)])
            .describe('SubComplex of a doorway (0-12), or auto')
            .optional()
    }),
    example: {door: 'exit-1', size: '4x4'},
    run: (draft, args: {door: string; size?: string; kind?: string; seal?: string; onGround?: true; subComplex?: number | 'auto'}, env) => {
        const design = designOf(draft),
            exit = design.exits.find(row => row.id === args.door),
            door = design.interiorDoors?.some(row => row.id === args.door);
        if (!exit && !door) throw notFound('Doorway or room door ' + args.door, 'door');
        if (args.size === undefined && args.kind === undefined && args.seal === undefined && !args.onGround && args.subComplex === undefined)
            throw new CommandFailure('BAD_ARGS', 'Give at least one of size, kind, seal, onGround, subComplex', 'size');
        if (args.kind !== undefined && !door) throw new CommandFailure('BAD_ARGS', 'Only a room door has a kind', 'kind');
        if (args.seal !== undefined && !exit) throw new CommandFailure('BAD_ARGS', 'Only a doorway has a seal', 'seal');
        if (args.seal !== undefined && args.seal !== 'auto' && args.seal !== blankRoomSealOpen && !env.sealCaps().includes(args.seal))
            throw new CommandFailure('BAD_ARGS', 'seal is auto, open or a cap prefab path from room_read section seals', 'seal');
        if (args.onGround && !exit)
            throw new CommandFailure('BAD_ARGS', 'Only a doorway is put on the ground; a room door is placed with room.movePart', 'onGround');
        const ground = args.onGround && exit ? doorwayGround(design, exit) : null;
        if (args.onGround && ground === null)
            throw new CommandFailure(
                'INVALID',
                'There is no floor one metre inside this doorway: lay one (room.laySegment, room.addPiece) or move the doorway (room.movePart)',
                'onGround'
            );
        if (args.subComplex !== undefined && !exit) throw new CommandFailure('BAD_ARGS', 'Only a doorway has a SubComplex', 'subComplex');
        editDesign(draft, next => {
            const row = (next.exits.find(item => item.id === args.door) ?? next.interiorDoors!.find(item => item.id === args.door)!) as {
                size: string;
                position: [number, number, number];
                kind?: string;
                seal?: string;
                subComplex?: number;
            };
            if (args.size !== undefined) row.size = args.size;
            if (ground !== null) row.position = float([row.position[0]!, ground, row.position[2]!]);
            if (args.subComplex !== undefined) {
                if (args.subComplex === 'auto') delete row.subComplex;
                else row.subComplex = args.subComplex;
            }
            if (args.kind !== undefined) {
                if (args.kind === 'random') delete row.kind;
                else row.kind = args.kind;
            }
            if (args.seal !== undefined) {
                if (args.seal === 'auto') delete row.seal;
                else row.seal = args.seal;
            }
        });
        return null;
    }
};

const addInteriorDoor: RoomCommand = {
    id: 'room.addInteriorDoor',
    workshop: 'room',
    summary: 'Add a room door between two areas of the room, at the first free spot. Returns its id.',
    params: z.strictObject({}),
    example: {},
    run: draft => {
        const door = firstInteriorDoor(designOf(draft));
        if (!door) throw new CommandFailure('INVALID', 'The room has no free spot for a room door', 'door');
        editDesign(draft, next => {
            (next.interiorDoors ??= []).push(door);
        });
        return {door: door.id};
    }
};

const addModel: RoomCommand = {
    id: 'room.addModel',
    workshop: 'room',
    summary:
        "Hang a model on the room as decoration, its origin at position: a model from the model library (a vanilla model id) or one of the player's saved models (work:<id>), found with room_models; a community model becomes a saved one with site_fromCommunity. Many models have their origin off their base: put it down with room.setTransform standAt, then read its box with room_read section models. It starts passable; room.setCollision makes it solid. Returns its id.",
    params: z.strictObject({
        source: z.string().describe('A model id from room_models, or work:<id> for a saved model').optional(),
        picked: z.record(z.string(), z.unknown()).describe("The model the page's model picker chose, instead of source").optional(),
        position: vector('Metres x, y, z of its origin; default the room origin', true)
    }),
    example: {source: 'work:model:1234', position: [0, 0, 0]},
    prepare: async (args: {source?: string; picked?: Record<string, unknown>}, env): Promise<unknown> => {
        if (args.picked !== undefined) return args.picked;
        if (args.source === undefined) throw new CommandFailure('BAD_ARGS', 'Give source (a model id from room_models)', 'source');
        return env.modelSource(args.source);
    },
    run: (draft, args: {position?: number[]}, _env, source: unknown) => {
        const id = 'model:' + crypto.randomUUID();
        let row;
        try {
            [row] = readModelAttachments(
                [{id, host: {kind: 'room'}, source, transform: {...identityModelTransform, position: float(args.position ?? identityModelTransform.position)}}],
                'room'
            );
        } catch (error) {
            throw refused(draft, error, 'source');
        }
        draft.document = {...draft.document, modelAttachments: [...(draft.document.modelAttachments ?? []), row!]};
        return {model: id};
    }
};
export const roomEditorCommands = [rename, setTransform, setLook, setCollision, flipPiece, setDoor, addInteriorDoor, addModel];
