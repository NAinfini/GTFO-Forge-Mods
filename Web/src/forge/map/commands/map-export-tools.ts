import {z} from 'zod';
import type {AssistantReadTool} from '../../assistant/assistant-tools.ts';

/** The map workshop's export as page tools: the export dialog's own check and options (Web/src/features/map/assistant/map-export-commands.ts
 *  runs them through the dialog's definition, not a copy). Publishing to the community is left to the player. */
const scopeParam = z.enum(['rundown', 'level']).describe('rundown = the whole Rundown (default); level = only the open level, on a level page').optional();

export const mapExportTools: readonly AssistantReadTool[] = [
    {
        name: 'export_check',
        description:
            "Run the export dialog's check of the game package without exporting. It waits for the data it reads (the enemy works, equipment and level resources) before checking. Returns waiting (null, or the checks whose data could not be read yet; call again later), blocking (the problems that stop an export, each with message and where) and warnings (each with message and where). Fix every blocker before export_package.",
        params: z.strictObject({
            mode: z
                .enum(['reload', 'package'])
                .describe(
                    'What the export is for, as export_package takes it: reload (install into the game) needs no team name; package (default) also reports a missing Thunderstore team name (rundown_setPackage author) or a used-up version'
                )
                .optional(),
            scope: scopeParam
        })
    },
    {
        name: 'export_package',
        saves: true,
        description:
            "Export the open work as the export dialog does. mode reload (local workshop only; the top bar's 「装进游戏」): install into a game profile and hand it to the running game; a game inside a level goes back to its lobby, takes the new content and drops into the same level at its spawn; the version number is not used up and no team name is needed. mode package: the game package as a Thunderstore ZIP to pass on. mode backup: the editable backup of the whole Rundown. The result carries files, dependencies and, for reload, the game's answer (reload). Refused while export_check has blockers or is waiting.",
        params: z.strictObject({
            mode: z.enum(['reload', 'package', 'backup']).describe('What to export'),
            profile: z
                .string()
                .describe("reload: path of a game profile to choose first, as in the workshop's settings (default: the one already chosen)")
                .optional(),
            scope: scopeParam
        })
    },
    {
        name: 'export_lastReload',
        description:
            "The running game's latest answer to a reload in the workshop's chosen profile, as the game wrote it (status committed / refused / failed / leaving, code, detail, generation, rejoin state and level, written), or null. Local workshop only.",
        params: z.strictObject({})
    }
];
