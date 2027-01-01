import {z} from 'zod';
import type {ModelPartAppearance} from '../../composed-model.ts';
import {deepCopyForgeJson} from '../../json.ts';
import {applyLookArgs, checkLookArgs, lookClearParam, type LookArgs} from '../../enemy/commands/enemy-look-commands.ts';

const colour = (what: string) => z.array(z.number().describe('A colour channel')).min(3).max(3).describe(what);

/** The colour and glow of a placed or randomly placed model (the inspector's Look section). */
export const lookParam = z
    .strictObject({
        tint: colour('Colour [r,g,b], 0 to 1').optional(),
        glowColor: colour('Glow colour [r,g,b], 0 to 1').optional(),
        glowBrightness: z.number().min(0).describe('Glow brightness; 0 = no glow').optional(),
        invisible: z.boolean().describe('Hide the model').optional(),
        clear: lookClearParam,
        reset: z.literal(true).describe("Take the whole look off: the model's own colours again").optional()
    })
    .describe('Colour and glow of a library or saved model; only the given parts change')
    .optional();

export function editLook(target: {appearance?: ModelPartAppearance}, args: LookArgs): void {
    checkLookArgs(args);
    const look: ModelPartAppearance = args.reset ? {} : deepCopyForgeJson(target.appearance ?? {});
    applyLookArgs(look, args);
    if (Object.keys(look).length) target.appearance = look;
    else delete target.appearance;
}
