import {z} from 'zod';
import type {AssistantReadTool} from '../../assistant/assistant-tools.ts';

/** Levels and rooms that go in or out of the open Rundown, as page tools. Copying and moving a level to another Rundown run the level board's own transfer (Web/src/features/map/assistant/map-level-transfer-commands.ts),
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
    },
    {
        name: 'level_restore',
        description:
            'Put a level the player deleted back into this Rundown, as the recycle bin of the level board does (at the end, with the rooms it needs). Returns its level id; open it with site_open {workshop:"map", work:<rundown>/<level>}.',
        params: z.strictObject({trash: z.string().describe('Trash id (map_read recycledLevels)')})
    },
    {
        name: 'room_toWorkshop',
        description:
            'Get the author room a level room was made from ready to edit in the room workshop, as the inspector\'s "Edit in room workshop" does: the version this level uses is put into the player\'s rooms if it is not there; when the player\'s own copy has changed since, separate is true and work is a new copy. Then open it with site_open {workshop:"room", work}, change it, come back to this level and put the new version in with room_replaceTemplate {room, template: work, upgrade: true} (without upgrade when separate).',
        params: z.strictObject({room: z.string().describe('Room id of the open level; vanilla rooms have no work to edit')})
    }
];
