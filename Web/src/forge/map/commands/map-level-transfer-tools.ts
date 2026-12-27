import {z} from 'zod';
import type {AssistantReadTool} from '../../assistant/assistant-tools.ts';

/** Copying and moving a level to another Rundown as page tools: they run the level board's own transfer (Web/src/features/map/assistant/map-level-transfer-commands.ts),
 *  which writes the other Rundown's stored document, so they are not draft commands of the open Rundown. */
const levelParam = z.string().describe('Level id to transfer; omitted = the open level').optional();
const rundownParam = z
    .string()
    .describe('Id of the other Rundown, copied from a site_open {workshop:"map"} result (one of the player\'s Rundowns, not the open one)');

export const mapLevelTransferTools: readonly AssistantReadTool[] = [
    {
        name: 'level_copyTo',
        description:
            'Copy a level into another Rundown with new ids, as the level board\'s "copy to another Rundown" does; the level brings the mission items, author rooms and equipment it needs. Returns the new level id there (open it with site_open {workshop:"map", work:<rundown>/<level>}).',
        params: z.strictObject({level: levelParam, rundown: rundownParam})
    },
    {
        name: 'level_moveTo',
        description:
            'Move a level to another Rundown, as the level board\'s "move to another Rundown" does: it is written there first, then taken out of this Rundown (one undo step here). Moving the open level leaves its editor for this Rundown\'s page, so send it alone in a reply. Returns the level id in the other Rundown.',
        params: z.strictObject({level: levelParam, rundown: rundownParam})
    }
];
