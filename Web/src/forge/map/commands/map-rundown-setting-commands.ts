import {z} from 'zod';
import {CommandFailure} from '../../lib/page-commands.ts';
import {t} from '../../../shared/i18n/i18n.ts';
import {textLanguages, type TextLanguage} from '../../text-resource.ts';
import {
    rundownPackageError,
    rundownPackageInfo,
    editRundownPackage,
    rundownStoryFields,
    setRundownDescription,
    setRundownStory,
    setRundownTextLanguage,
    type RundownPackageChange,
    type RundownPackageField
} from '../rundown-package.ts';
import {
    applyUnlockPreset,
    chooseLevelUnlock,
    levelUnlockModes,
    setLevelUnlock,
    setTierUnlock,
    tierUnlockFields,
    tierUnlockTiers,
    unlockPresets,
    type LevelUnlockWhen,
    type UnlockPreset
} from '../rundown-unlock.ts';
import {nextRundownPlayerValues, rundownNativePlayerFields} from '../rundown-player.ts';
import {loadVanillaPlayerBlock} from '../editor-game-data.ts';
import {equipmentReferenceKey, setRundownEquipment} from '../../rundown-equipment-reference.ts';
import type {RundownLoadoutMode} from '../rundown-loadout.ts';
import {setLevelExported} from '../map-rundown.ts';
import {copyExpeditionWithinRundown} from '../map-expedition-transfer.ts';
import {attempt, levelEntry, levelParam, notFound, type MapCommand, type MapCommandEnv, type MapEquipmentWork} from './map-command-context.ts';

/** Rundown 页的设置：说明与语言、故事文字、解锁、菜单与包信息、玩家数值、装备，以及导出页的每关导出开关。
 *  每条调对应页面同一个函数（`rundown-package.ts`、`rundown-unlock.ts`、`rundown-player.ts`、`rundown-equipment-reference.ts`、`map-rundown.ts`）。
 *  结果在 map_read 的 rundown 下读回。 */

const rundownSetInfo: MapCommand = {
    id: 'rundown.setInfo',
    workshop: 'map',
    summary:
        "Set the rundown's description, the language its texts default to ('' = follow the game language) and its story texts (surfaceDescription, textLog, externalTitle; '' clears one), as the rundown overview does.",
    params: z.strictObject({
        description: z.string().optional(),
        defaultLanguage: z.enum(['', ...textLanguages] as [string, ...string[]]).optional(),
        story: z.partialRecord(z.enum(rundownStoryFields), z.string()).optional()
    }),
    example: {description: 'Four short levels', story: {externalTitle: 'R9'}},
    run: (draft, args: {description?: string; defaultLanguage?: TextLanguage | ''; story?: Partial<Record<(typeof rundownStoryFields)[number], string>>}) => {
        if (args.description !== undefined) setRundownDescription(draft.rundown, args.description);
        if (args.defaultLanguage !== undefined) setRundownTextLanguage(draft.rundown, args.defaultLanguage);
        for (const [field, value] of Object.entries(args.story ?? {})) setRundownStory(draft.rundown, field as (typeof rundownStoryFields)[number], value);
        return {description: draft.rundown.description ?? '', defaultLanguage: draft.rundown.defaultTextLanguage ?? '', story: draft.rundown.story ?? {}};
    }
};

const rundownSetUnlocks: MapCommand = {
    id: 'rundown.setUnlocks',
    workshop: 'map',
    summary:
        'Set how levels unlock, as the rundown overview does: preset sets every level at once (open, locked, chain, tiers, original); levels change single levels (when open / locked / tier / after, after = the level to clear first, hidden = not shown while locked); tiers set how many main, secondary and overload clears open tiers B to E (0 = no gate).',
    params: z.strictObject({
        preset: z.enum(unlockPresets).optional(),
        levels: z
            .array(
                z.strictObject({
                    level: z.string().describe('Level id'),
                    when: z.enum(levelUnlockModes as [LevelUnlockWhen, ...LevelUnlockWhen[]]).optional(),
                    after: z.string().describe('Level id to clear first, with when after').optional(),
                    hidden: z.boolean().optional()
                })
            )
            .optional(),
        tiers: z
            .partialRecord(z.enum(tierUnlockTiers), z.partialRecord(z.enum(tierUnlockFields), z.number().int().min(0).max(0x7fffffff)))
            .describe('Clears needed per tier')
            .optional()
    }),
    example: {preset: 'chain'},
    run: (
        draft,
        args: {
            preset?: UnlockPreset;
            levels?: {level: string; when?: LevelUnlockWhen; after?: string; hidden?: boolean}[];
            tiers?: Partial<Record<(typeof tierUnlockTiers)[number], Partial<Record<(typeof tierUnlockFields)[number], number>>>>;
        }
    ) => {
        const rundown = draft.rundown;
        if (args.preset) applyUnlockPreset(rundown, args.preset);
        args.levels?.forEach((row, at) => {
            levelEntry(draft, row.level);
            if (row.after !== undefined && !rundown.expeditions.some(level => level.id === row.after && level.id !== row.level))
                throw notFound('Level ' + row.after, `levels.${at}.after`);
            if (row.when) chooseLevelUnlock(rundown, row.level, row.when);
            if (row.after !== undefined || row.hidden !== undefined)
                setLevelUnlock(rundown, row.level, current => {
                    const next = {...current};
                    if (row.after !== undefined && current.when === 'after') next.after = row.after;
                    if (row.hidden && current.when !== 'open') next.hidden = true;
                    else if (row.hidden !== undefined) delete next.hidden;
                    return next;
                });
        });
        for (const [tier, fields] of Object.entries(args.tiers ?? {}))
            for (const [field, count] of Object.entries(fields ?? {}))
                setTierUnlock(rundown, tier as (typeof tierUnlockTiers)[number], field as (typeof tierUnlockFields)[number], count);
        return {
            levels: rundown.expeditions.map(entry => ({id: entry.id, unlock: entry.unlock ?? {when: 'open'}})),
            tiers: rundown.tierUnlock ?? {}
        };
    }
};

const rundownSetPackage: MapCommand = {
    id: 'rundown.setPackage',
    workshop: 'map',
    summary:
        "Set the rundown's menu place and package info, as the rundown overview does: menuMode slot, single or mtfo (native layout), menuSlot, author, name, version, websiteUrl, readme (null = the generated one), icon (an image data URL, null = the drawn one) and extraDependencies (Thunderstore package ids).",
    params: z.strictObject({
        menuSlot: z.number().int().min(1).max(8).describe('Main menu position the Rundown takes over').optional(),
        menuMode: z
            .enum(['slot', 'single', 'mtfo'])
            .describe('slot: Forge menu position; single: only this Forge Rundown; mtfo: native generation without ForgeEngine')
            .optional(),
        author: z.string().describe("Thunderstore team name: letters, digits and underscores; '' clears it").optional(),
        name: z.string().describe('Package name: letters, digits and underscores').optional(),
        version: z.string().describe('Three numbers such as 1.0.1, newer than the last exported version').optional(),
        websiteUrl: z.string().describe('Homepage, http:// or https://').optional(),
        readme: z.string().nullable().describe('README text; null = the generated one').optional(),
        icon: z.string().nullable().describe('Icon as an image data URL; null = the drawn one').optional(),
        extraDependencies: z.array(z.string().describe('Author-ModName-Version, e.g. BepInEx-BepInExPack_GTFO-3.2.1')).optional()
    }),
    example: {author: 'me', version: '1.0.0'},
    run: (draft, args: RundownPackageChange) => {
        for (const [field, value] of Object.entries(args) as [RundownPackageField, unknown][]) {
            if (value === undefined || value === null) continue;
            const error = rundownPackageError(field, value, draft.rundown);
            if (error) throw new CommandFailure('BAD_ARGS', t('map.rundownPackage.invalid.' + error), field);
        }
        editRundownPackage(draft.rundown, args);
        return {package: rundownPackageInfo(draft.rundown)};
    }
};

const rundownSetPlayer: MapCommand = {
    id: 'rundown.setPlayer',
    workshop: 'map',
    summary:
        "Set the rundown's player values (vanilla PlayerDataBlock fields, for every level), as the player page does: values maps a field path to a number or true/false; null, or the vanilla value, goes back to vanilla. reset true first clears every change.",
    params: z.strictObject({
        values: z.record(z.string().describe('PlayerDataBlock field path'), z.union([z.number(), z.boolean(), z.null()])).optional(),
        reset: z.boolean().optional()
    }),
    example: {values: {health: 30}},
    prepare: () => loadVanillaPlayerBlock(),
    run: (draft, args: {values?: Record<string, number | boolean | null>; reset?: boolean}, _env, vanilla: Record<string, unknown> | null) => {
        if (args.reset) delete draft.rundown.player;
        for (const [path, value] of Object.entries(args.values ?? {})) {
            const field = rundownNativePlayerFields.find(row => row.path === path);
            if (!field) throw notFound('Player field ' + path, 'values.' + path);
            const next = attempt('values.' + path, () => nextRundownPlayerValues(draft.rundown.player, field, value, vanilla));
            if (next) draft.rundown.player = next;
            else delete draft.rundown.player;
        }
        return {player: draft.rundown.player ?? {}};
    }
};

const rundownSetLoadout: MapCommand = {
    id: 'rundown.setLoadout',
    workshop: 'map',
    summary:
        "Choose the rundown's equipment, as the equipment page does: mode merge (keep vanilla gear and add these) or replace (only these); gear the vanilla PlayerOfflineGear ids, works the equipment works (catalog/equipment keys). A given list replaces that whole list.",
    params: z.strictObject({
        mode: z.enum(['merge', 'replace']).optional(),
        gear: z.array(z.number().int().min(1).describe('PlayerOfflineGear id')).optional(),
        works: z.array(z.string().describe('Equipment work key')).optional()
    }),
    example: {mode: 'replace', works: ['<work key>']},
    prepare: async (args: {works?: string[]}, env: MapCommandEnv) => (args.works ? env.equipmentWorks() : []),
    run: (draft, args: {mode?: RundownLoadoutMode; gear?: number[]; works?: string[]}, _env, works: readonly MapEquipmentWork[]) => {
        const rundown = draft.rundown;
        if (args.mode) rundown.loadout = {...rundown.loadout, mode: args.mode};
        if (args.gear || args.works) {
            const current = [
                ...(rundown.loadout?.officialGear ?? []).map(id => 'official:' + id),
                ...(rundown.weapons ?? []).map(reference => 'work:' + equipmentReferenceKey(reference))
            ];
            const chosen = [
                ...(args.gear ? args.gear.map(id => 'official:' + id) : current.filter(id => id.startsWith('official:'))),
                ...(args.works ? args.works.map(key => 'work:' + key) : current.filter(id => id.startsWith('work:')))
            ];
            const missing = setRundownEquipment(
                rundown,
                chosen,
                works.map(work => ({key: work.key, reference: work.item.reference, ...(work.item.state !== null ? {name: work.item.name} : {})}))
            );
            if (missing.length)
                throw new CommandFailure('NOT_FOUND', 'Equipment works not found: ' + missing.join(', ') + ' (read catalog/equipment)', 'works');
        }
        return {loadout: rundown.loadout, works: (rundown.weapons ?? []).map(equipmentReferenceKey)};
    }
};

const levelSetExport: MapCommand = {
    id: 'level.setExport',
    workshop: 'map',
    summary: 'Set whether a level goes into the exported rundown, as the export page does.',
    params: z.strictObject({level: levelParam, exported: z.boolean()}),
    example: {exported: false},
    run: (draft, args: {level?: string; exported: boolean}) => {
        const entry = levelEntry(draft, args.level);
        attempt('level', () => setLevelExported(draft.rundown, entry.id, args.exported));
        return {exported: entry.exportEnabled !== false};
    }
};
const levelDuplicate: MapCommand = {
    id: 'level.duplicate',
    workshop: 'map',
    summary:
        'Copy a level into this rundown with new ids, as the level board\'s "copy here" does; returns the new level id. To copy or move a level to another rundown use level_copyTo and level_moveTo (page tools, not draft commands).',
    params: z.strictObject({level: levelParam}),
    example: {level: '<level id>'},
    run: (draft, args: {level?: string}) => {
        const entry = levelEntry(draft, args.level);
        const copied = copyExpeditionWithinRundown(draft.rundown, entry.id, () => 'expedition-' + crypto.randomUUID());
        draft.rundown.expeditions.push(copied);
        return {level: copied.id, name: copied.project.name};
    }
};

export const rundownSettingCommands: readonly MapCommand[] = [
    rundownSetInfo,
    rundownSetUnlocks,
    rundownSetPackage,
    rundownSetPlayer,
    rundownSetLoadout,
    levelSetExport,
    levelDuplicate
];
