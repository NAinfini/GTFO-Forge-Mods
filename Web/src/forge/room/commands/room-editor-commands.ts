import {z} from 'zod';
import {CommandFailure} from '../../lib/page-commands.ts';
import {validateModelPartAppearance, identityModelTransform, type ModelPartAppearance} from '../../composed-model.ts';
import {readModelAttachments} from '../../model-assembly.ts';
import {validateResourceTransform} from '../../resource-schema.ts';
import {quaternionFromDegrees} from '../../rotation.ts';
import type {ResourceTransform} from '../../resource-contracts.ts';
import {blankRoomDoorSizes, blankRoomInteriorDoorKinds} from '../blank-room-design.ts';
import {blankRoomFlippedPiece} from '../blank-room-parts.ts';
import {firstInteriorDoor} from '../room-component-add.ts';
import {designOf, editDesign, notFound, refused, vector, type RoomCommand} from './room-command-context.ts';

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
        'Place an attached model: position in metres, rotation (as x, y, z degrees in rotationDegrees, or as a quaternion in rotation) and scale factors (a negative factor mirrors it; not 0). Only what is given changes. Pieces and doors move with room.movePart.',
    params: z.strictObject({
        object: z.string().describe('Id of an attached model'),
        position: vector('Metres x, y, z', true),
        rotationDegrees: vector('Rotation as degrees x, y, z', true),
        rotation: quaternion('Rotation as a quaternion x, y, z, w; instead of rotationDegrees').optional(),
        scale: vector('Scale factors x, y, z', true)
    }),
    example: {object: 'model:1', position: [0, 1, 0], rotationDegrees: [0, 90, 0], scale: [1, 1, 1]},
    run: (draft, args: {object: string; position?: number[]; rotationDegrees?: number[]; rotation?: number[]; scale?: number[]}) => {
        const document = draft.document,
            row = document.modelAttachments?.find(item => item.id === args.object);
        if (!row) throw notFound('Attached model ' + args.object, 'object');
        if (!args.position && !args.rotationDegrees && !args.rotation && !args.scale)
            throw new CommandFailure('BAD_ARGS', 'Give position, rotationDegrees, rotation or scale', 'position');
        if (args.rotationDegrees && args.rotation) throw new CommandFailure('BAD_ARGS', 'Give rotationDegrees or rotation, not both', 'rotation');
        const transform = {
            position: args.position ?? row.transform.position,
            rotation: args.rotationDegrees ? quaternionFromDegrees(args.rotationDegrees) : (args.rotation ?? row.transform.rotation),
            scale: args.scale ?? row.transform.scale
        } as unknown as ResourceTransform;
        try {
            validateResourceTransform(transform);
        } catch (error) {
            throw refused(draft, error, 'position');
        }
        draft.document = {...document, modelAttachments: document.modelAttachments!.map(item => (item.id === args.object ? {...item, transform} : item))};
        return null;
    }
};
const setLook: RoomCommand = {
    id: 'room.setLook',
    workshop: 'room',
    summary: 'Colour and surface of one piece or one attached model; leave look out to go back to its own surface.',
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
            .describe("The surface; fields left out keep the object's own")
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
        "Make an attached model solid or not: solid means players stand on it and are blocked by it and enemies path around it, using the model's own collision or its own mesh.",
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
        "Change a doorway or a room door: its size, a room door's kind (none is an open passage, random goes back to the game's pick), a doorway's seal (auto goes back to the automatic one) or a doorway's SubComplex (the vanilla sub-area number the game reads when it picks a connector: 0 DigSite, 1 Refinery, 2 Storage, 3 DataCenter, 4 Lab, 5 All, 6 Floodways, 7 Mining_Reactor, 8 Transition, 9 Tech_Reactor, 10 Tech_Portal, 11 Gardens, 12 Mining_Portal; auto is 2). Give any of them.",
    params: z.strictObject({
        door: z.string().describe('Id of a doorway or room door'),
        size: z.enum(blankRoomDoorSizes).describe('Door size').optional(),
        kind: z
            .enum(['random', ...blankRoomInteriorDoorKinds])
            .describe('Kind of a room door')
            .optional(),
        seal: z.string().describe('Seal of a doorway, or auto').optional(),
        subComplex: z
            .union([z.literal('auto'), z.number().int().min(0).max(12)])
            .describe('SubComplex of a doorway (0-12), or auto')
            .optional()
    }),
    example: {door: 'exit-1', size: '4x4'},
    run: (draft, args: {door: string; size?: string; kind?: string; seal?: string; subComplex?: number | 'auto'}) => {
        const design = designOf(draft),
            exit = design.exits.some(row => row.id === args.door),
            door = design.interiorDoors?.some(row => row.id === args.door);
        if (!exit && !door) throw notFound('Doorway or room door ' + args.door, 'door');
        if (args.size === undefined && args.kind === undefined && args.seal === undefined && args.subComplex === undefined)
            throw new CommandFailure('BAD_ARGS', 'Give at least one of size, kind, seal, subComplex', 'size');
        if (args.kind !== undefined && !door) throw new CommandFailure('BAD_ARGS', 'Only a room door has a kind', 'kind');
        if (args.seal !== undefined && !exit) throw new CommandFailure('BAD_ARGS', 'Only a doorway has a seal', 'seal');
        if (args.subComplex !== undefined && !exit) throw new CommandFailure('BAD_ARGS', 'Only a doorway has a SubComplex', 'subComplex');
        editDesign(draft, next => {
            const row = (next.exits.find(item => item.id === args.door) ?? next.interiorDoors!.find(item => item.id === args.door)!) as {
                size: string;
                kind?: string;
                seal?: string;
                subComplex?: number;
            };
            if (args.size !== undefined) row.size = args.size;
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
        "Hang a model on the room as decoration, at the room origin: a model from the model library (a vanilla model id) or one of the player's saved models (work:<id>), found with room_models. Place it with room.setTransform. Returns its id.",
    params: z.strictObject({
        source: z.string().describe('A model id from room_models, or work:<id> for a saved model').optional(),
        picked: z.record(z.string(), z.unknown()).describe("The model the page's model picker chose, instead of source").optional()
    }),
    example: {source: 'work:model:1234'},
    prepare: async (args: {source?: string; picked?: Record<string, unknown>}, env): Promise<unknown> => {
        if (args.picked !== undefined) return args.picked;
        if (args.source === undefined) throw new CommandFailure('BAD_ARGS', 'Give source (a model id from room_models)', 'source');
        return env.modelSource(args.source);
    },
    run: (draft, _args, _env, source: unknown) => {
        const id = 'model:' + crypto.randomUUID();
        let row;
        try {
            [row] = readModelAttachments([{id, host: {kind: 'room'}, source, transform: structuredClone(identityModelTransform)}], 'room');
        } catch (error) {
            throw refused(draft, error, 'source');
        }
        draft.document = {...draft.document, modelAttachments: [...(draft.document.modelAttachments ?? []), row!]};
        return {model: id};
    }
};
export const roomEditorCommands = [rename, setTransform, setLook, setCollision, flipPiece, setDoor, addInteriorDoor, addModel];
