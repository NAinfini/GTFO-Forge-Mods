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
        'room.moveParts',
        'room.snapParts',
        'room.mirrorModels',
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
                "Read the open room; positions and boxes are room metres (y up, north -Z, east +X). section overview: name, size, piece counts by kind, laid floor, building tools that cannot run. section areas: the walkable floor: each area's square metres, how much of it is free of walls and props, floor heights, free points to put things on, the doors between areas, and a plan of the room from above (only room doors divide areas, so floor out of reach of the rest still counts to the same area: look for gaps in the plan). section cells: the 4 m floor cells one by one with what blocks each (blocked keeps the ones something stands in; page with offset and limit). section pieces: pieces with their ids, component, kind, position, rotation, scale, group, size and box (page with offset and limit; kind and component keep some). section openings: doorways (position, turn, size, height of the floor in front, seal, SubComplex, how the map may use them), room doors and placement markers (category, position, facing, area and, for events, the name). section seals: what can close a doorway nothing connects to (for room_setDoor). section groups: the part groups with their names, parent, member counts and box. section models: the attached models with position, rotation (degrees), scale, size and box as drawn, whether they are solid and their look. section uses: the levels of the player's own Rundowns that use this room. What is free is estimated from collision boxes; the game's own navigation has the last word.",
            params: z.strictObject({
                section: z.enum(['overview', 'areas', 'cells', 'pieces', 'openings', 'seals', 'groups', 'models', 'uses']).describe('What to read'),
                kind: z
                    .enum(['floor', 'wall', 'ceiling', 'stairs', 'light', 'door', 'airWall', 'playerWall', 'decal', 'effect', 'spawn', 'occluder', 'other'])
                    .describe('Only pieces of this kind (section pieces)')
                    .optional(),
                component: z.string().describe('Only pieces of this component id (section pieces)').optional(),
                blocked: z.boolean().describe('true: only cells something stands in (section cells)').optional(),
                offset: z.number().int().min(0).describe('First piece, cell or model of the list; default 0').optional(),
                limit: z.number().int().min(1).max(100).describe('Number of pieces, cells or models; default 40').optional()
            })
        },
        {
            name: 'room_components',
            description:
                "Search the vanilla components that can be placed as pieces. The query matches names in English and Chinese; kind keeps one kind (effect lists every particle effect, decal every projected decal); tags keeps components carrying every tag id given (tagGroup lists the ids there are). Returns ids to use with room_addPiece and room_replacePart, with each component's kind, tag ids and size in metres; page with offset.",
            params: z.strictObject({
                query: z.string().describe('Words from the name, e.g. lamp, crate, pillar, floor; empty with a kind lists that kind').optional(),
                kind: z
                    .enum(['floor', 'wall', 'ceiling', 'stairs', 'light', 'door', 'airWall', 'playerWall', 'decal', 'effect', 'spawn', 'occluder', 'other'])
                    .describe('Only components of this kind')
                    .optional(),
                tags: z.array(z.string()).describe('Only components carrying every one of these tag ids, e.g. ["region:mining:0"]').optional(),
                tagGroup: z
                    .enum(['class', 'region', 'use', 'size', 'collision'])
                    .describe('List the tags of this group instead, each with its id, name and how many of the matching components carry it')
                    .optional(),
                offset: z.number().int().min(0).describe('First result of the list; default 0').optional(),
                limit: z.number().int().min(1).max(40).describe('Number of results; default 15').optional()
            })
        },
        {
            name: 'room_models',
            description:
                "Search the models that can be hung on the room as decoration: the model library's vanilla models and the player's own saved models (query filters by name; kind mine or vanilla). Each result has the id to give room_addModel and whether it can be hung now; page with offset. A model's size is known once it hangs in the room (room_read section models). Models other players published: site_community finds them and site_fromCommunity saves one as the player's own.",
            params: z.strictObject({
                query: z.string().describe('Words from a model name').optional(),
                kind: z.enum(['mine', 'vanilla']).describe("Only the player's saved models, or only vanilla models").optional(),
                offset: z.number().int().min(0).describe('First result of the list; default 0').optional(),
                limit: z.number().int().min(1).max(40).describe('How many results to return; default 15').optional()
            })
        },
        {
            name: 'room_exportModel',
            description:
                "Save pieces and attached models of this room as one new model in the Model workshop, where it can be edited and published. The room stays as it is. Returns the new model's id and name (forge.open opens it, room_addModel hangs work:<id>).",
            params: z.strictObject({
                parts: z
                    .array(z.string().describe('Id of a piece, a group (every piece in it) or an attached model'))
                    .min(1)
                    .describe('What to save; ids from room_read')
            })
        }
    ]
};
