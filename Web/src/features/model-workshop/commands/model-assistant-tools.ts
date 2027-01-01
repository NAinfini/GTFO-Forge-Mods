import {z} from 'zod';
import type {AssistantToolSpec} from '../../../forge/assistant/assistant-tools.ts';

/** The model workshop's page commands that `window.forge.help` lists (the registry stays the only definition of what each does). The generated manifest (`Web/src/forge/assistant/manifests/model.generated.json`) is built from this. */
const commands = [
    'model.rename',
    'model.addPart',
    'model.addWork',
    'model.duplicatePart',
    'model.removeParts',
    'model.movePart',
    'model.moveParts',
    'model.resetPose',
    'model.align',
    'model.setLook',
    'model.resetLook',
    'model.group',
    'model.ungroup'
] as const;

export const modelAssistantTools: AssistantToolSpec = {
    workshop: 'model',
    registry: async () => (await import('./model-commands.ts')).modelCommands,
    commands,
    reads: [
        {
            name: 'model_read',
            description:
                "Read the open work; positions, sizes and boxes are metres in the work's frame, y up (seen from the front, +Z, and from above, +X is on the left). section overview: name, part count, size and box of the whole model as drawn, and the groups with theirs (inside names the group a group is in). section parts: every part with its id, name, kind (vanilla, room part or imported), library id, group, position, rotation in degrees, scale, surface, number of material slots, size and box as drawn, and whether it shows in the game (page with offset and limit). A part still loading has no size; previewFailed marks one that could not be drawn. section uses: the levels of the player's own Rundowns that use this model.",
            params: z.strictObject({
                section: z.enum(['overview', 'parts', 'uses']).describe('What to read'),
                offset: z.number().int().min(0).describe('First part of the list; default 0').optional(),
                limit: z.number().int().min(1).max(100).describe('Number of parts; default 40').optional()
            })
        },
        {
            name: 'model_library',
            description:
                "Search the model library: vanilla GTFO parts (ids for model_addPart) and the player's own saved models (ids for model_addWork). The query matches names in English and Chinese; category keeps one category; with neither query nor category it lists the categories with how many parts each has. Each result says whether it can be added and whether it already shows in the game; page with offset. A vanilla part's size is known once it is added (model_read section parts). Models other players published: site_community finds them and site_fromCommunity saves one as the player's own.",
            params: z.strictObject({
                query: z.string().describe('Words from the name, e.g. crate, lamp, pipe, door').optional(),
                category: z.string().describe('Only vanilla parts of this category id, or of the group before its slash').optional(),
                kind: z.enum(['vanilla', 'mine']).describe("Only vanilla parts, or only the player's models").optional(),
                offset: z.number().int().min(0).describe('First result of the list; default 0').optional(),
                limit: z.number().int().min(1).max(40).describe('Number of results; default 15').optional()
            })
        }
    ],
    actions: [
        {
            name: 'model_importGlb',
            description:
                'Import a .glb file the way "Import model" on the model list does: the file is converted once and saved with the player\'s models as a new one-part model (nothing is added to this work). Refused by name when the file cannot be used (animation, compression, external files, extent…). Returns the new model\'s id; model_addWork copies it into this work.',
            params: z.strictObject({
                name: z.string().describe('File name, e.g. crate.glb; it names the new model'),
                data: z.string().describe('The whole .glb file, base64 encoded')
            })
        }
    ]
};
