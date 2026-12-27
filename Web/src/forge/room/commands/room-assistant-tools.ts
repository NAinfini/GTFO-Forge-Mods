import {z} from 'zod';
import type {AssistantToolSpec} from '../../assistant/assistant-tools.ts';

/** The room workshop's page commands that `window.forge.help` lists (the registry stays the only definition of what each does). The generated manifest (`Web/src/forge/assistant/manifests/room.generated.json`) is built from this. */
export const roomAssistantTools: AssistantToolSpec = {
    workshop: 'room',
    registry: async () => (await import('./room-commands.ts')).roomCommands,
    // The page's model picker hands room.addModel the chosen model itself; a script names it by id.
    hide: ['picked'],
    commands: [
        'room.laySegment',
        'room.addLights',
        'room.addWall',
        'room.addStairs',
        'room.addExit',
        'room.setEntrance',
        'room.setExit',
        'room.fillDoorWalls',
        'room.addPiece',
        'room.movePart',
        'room.attachPart',
        'room.copyParts',
        'room.replacePart',
        'room.removePart',
        'room.addMarker',
        'room.setMarker',
        'room.renameObject',
        'room.groupParts',
        'room.ungroupParts',
        'room.rename',
        'room.setLook',
        'room.setCollision',
        'room.flipPiece',
        'room.setDoor',
        'room.addInteriorDoor',
        'room.addModel',
        'room.setTransform'
    ],
    reads: [
        {
            name: 'room_read',
            description:
                'Read the open room. section overview: name, kind, size, piece counts by kind. section pieces: pieces with their ids, component, kind, position, rotation, scale and group (page with offset and limit; kind keeps one kind). section openings: doorways (ids, position, turn, size), interior doors and placement markers (with category, position, facing and, for events, the name). section groups: the part groups with their ids, names, parent and member counts. section models: the attached models with their ids, model, position, rotation (degrees), scale, whether they are solid and their look.',
            params: z.strictObject({
                section: z.enum(['overview', 'pieces', 'openings', 'groups', 'models']).describe('What to read'),
                kind: z
                    .enum(['floor', 'wall', 'ceiling', 'stairs', 'light', 'door', 'airWall', 'playerWall', 'decal', 'effect', 'spawn', 'occluder', 'other'])
                    .describe('Only pieces of this kind (section pieces)')
                    .optional(),
                offset: z.number().int().min(0).describe('First piece of the list').optional(),
                limit: z.number().int().min(1).max(100).describe('Number of pieces; default 40').optional()
            })
        },
        {
            name: 'room_components',
            description:
                "Search the vanilla components that can be placed as pieces. The query matches names in English and Chinese; kind keeps one kind (effect lists every particle effect, decal every projected decal); tags keeps components carrying every tag id given (the tagIds a result lists: use:, region:<complex>:<sub>, size:, collision: and the like). Returns ids to use with room_addPiece and room_replacePart, with each component's kind, tag ids and size in metres; page with offset.",
            params: z.strictObject({
                query: z.string().describe('Words from the name, e.g. lamp, crate, pillar, floor; empty with a kind lists that kind').optional(),
                kind: z
                    .enum(['floor', 'wall', 'ceiling', 'stairs', 'light', 'door', 'airWall', 'playerWall', 'decal', 'effect', 'spawn', 'occluder', 'other'])
                    .describe('Only components of this kind')
                    .optional(),
                tags: z.array(z.string()).describe('Only components carrying every one of these tag ids, e.g. ["region:mining:0"]').optional(),
                offset: z.number().int().min(0).describe('First result of the list').optional(),
                limit: z.number().int().min(1).max(40).describe('Number of results; default 15').optional()
            })
        },
        {
            name: 'room_models',
            description:
                "Search the models that can be hung on the room as decoration: the model library's vanilla models and the player's own saved models (query filters by name; kind mine or vanilla). Each result has the id to give room_addModel and whether it can be hung now.",
            params: z.strictObject({
                query: z.string().describe('Words from a model name').optional(),
                kind: z.enum(['mine', 'vanilla']).describe("Only the player's saved models, or only vanilla models").optional(),
                limit: z.number().int().min(1).max(40).describe('How many results to return. Default 15').optional()
            })
        },
        {
            name: 'room_exportModel',
            description:
                "Save pieces and attached models of this room as one new model in the Model workshop, where it can be edited and published. The room stays as it is. Returns the new model's name.",
            params: z.strictObject({parts: z.array(z.string().describe('Id of a piece or an attached model')).describe('What to save; ids from room_read')})
        }
    ]
};
