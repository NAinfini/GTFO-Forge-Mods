import {z} from 'zod';
import {CommandFailure} from '../../lib/page-commands.ts';
import {deepCopyForgeJson} from '../../json.ts';
import type {NativeGameData} from '../map-native-types.ts';
import {createNativeEditingView, submitNativeEdit} from '../map-native-authoring.ts';
import {nativeObject} from '../map-native-values.ts';
import {mapAuthoringLanguage} from '../map-authoring-language.ts';
import {authorText, authorTextParam, type AuthorText} from '../../text-resource.ts';
import {focusObjective, levelParam, levelOf, type MapCommand, type MapCommandDraft} from './map-command-context.ts';
import {checkSettingValue, readSetting, settingById, writeSetting, type MapSetting, type SettingKind, type SettingTarget} from './map-settings.ts';

/** The panels' numbers, switches, choices, colours, texts and vectors, set by the id `map_fields` returns. The setting says which target it needs. */
/** A write to a game block makes the level's own copy; the model has to use the copy's id from then on. */
export const copyNote = (block: number | undefined) =>
    block === undefined ? {} : {block, note: "This made the level's own copy of the game block: use block " + block + ' for further changes to it'};
export const gameData = async (_args: unknown, env: {gameData(): Promise<NativeGameData>}) => env.gameData();
export const targetParams = {
    zone: z.string().describe('Zone id, for settings on a zone or on the door into it').optional(),
    block: z.number().int().min(1).describe('Data block id, for settings on a wave, enemy group, scan or balance block (map_fields lists them)').optional(),
    layer: z.literal([0, 1, 2]).describe('Objective layer, for settings on an objective').optional(),
    chain: z.string().describe('Chained objective id; omitted = the layer objective').optional(),
    dimension: z.string().describe('Dimension id, for dimension settings').optional()
} as const;
export const toolOfKind: Readonly<Record<SettingKind, string>> = {
    number: 'native_setNumber',
    switch: 'native_setToggle',
    option: 'native_setOption',
    color: 'native_setColor',
    text: 'native_setText',
    vector: 'native_setVector',
    row: 'native_setRow',
    list: 'native_listAdd, native_listSet, native_listRemove, native_listMove'
};

/** The setting an id names, which must be of the kind the tool sets. */
export function settingOfKind(id: string, kind: SettingKind): MapSetting {
    const setting = settingById(id);
    if (setting.kind !== kind) throw new CommandFailure('BAD_ARGS', 'This setting is a ' + setting.kind + ': use ' + toolOfKind[setting.kind], 'setting');
    return setting;
}
export function focusSetting(draft: MapCommandDraft, setting: MapSetting, args: SettingTarget & {level?: string}) {
    if ((setting.scope === 'zone' || setting.scope === 'supply') && args.zone) draft.focus?.(args.level, {type: 'zone', id: args.zone});
    if (setting.scope === 'objective' && args.layer !== undefined) focusObjective(draft, args.level, args.layer, args.chain);
}
function setter(kind: SettingKind, id: string, summary: string, value: z.ZodType, example: Record<string, unknown>): MapCommand {
    return {
        id,
        workshop: 'map',
        summary,
        params: z.strictObject({level: levelParam, setting: z.string().describe('Setting id from map_fields'), ...targetParams, value}),
        example,
        prepare: gameData,
        run: (draft, args: SettingTarget & {level?: string; setting: string; value: unknown}, _env, data: NativeGameData) => {
            const setting = settingOfKind(args.setting, kind),
                project = levelOf(draft, args.level),
                next = checkSettingValue(setting, args.value, project, data);
            const before = writeSetting(setting, project, data, args, next);
            focusSetting(draft, setting, args);
            return {
                setting: setting.id,
                target: before.target,
                ...(setting.localized ? {} : {before: before.value ?? null}),
                after: next,
                ...copyNote(before.forked)
            };
        }
    };
}
const setVector: MapCommand = {
    id: 'native.setVector',
    workshop: 'map',
    summary: 'Set a three-number setting (the start fog drift direction) as x, y, z.',
    params: z.strictObject({
        level: levelParam,
        setting: z.string().describe('Setting id from map_fields'),
        x: z.number().describe('X'),
        y: z.number().describe('Y'),
        z: z.number().describe('Z')
    }),
    example: {setting: 'FogSettings.DensityNoiseDirection', x: 1, y: 0, z: 0},
    prepare: gameData,
    run: (draft, args: {level?: string; setting: string; x: number; y: number; z: number}, _env, data: NativeGameData) => {
        const setting = settingOfKind(args.setting, 'vector'),
            project = levelOf(draft, args.level),
            next = [args.x, args.y, args.z];
        const before = writeSetting(setting, project, data, {}, next);
        return {setting: setting.id, target: before.target, before: before.value ?? null, after: next};
    }
};
const setRow: MapCommand = {
    id: 'native.setRow',
    workshop: 'map',
    summary:
        'Set one entry of a five-entry setting (the global wave weights and starting heat), by enemy class: 0 weakling, 1 standard, 2 special, 3 mini boss, 4 boss.',
    params: z.strictObject({
        level: levelParam,
        setting: z.string().describe('Setting id from map_fields'),
        slot: z.number().int().min(0).max(4).describe('Enemy class 0-4'),
        value: z.number().min(0).describe('The new value')
    }),
    example: {setting: 'forge.globalWave.Settings.BaseWeights', slot: 1, value: 2},
    prepare: gameData,
    run: (draft, args: {level?: string; setting: string; slot: number; value: number}, _env, data: NativeGameData) => {
        const setting = settingOfKind(args.setting, 'row'),
            project = levelOf(draft, args.level);
        const current = readSetting(setting, project, data, {}).value;
        const row = Array.isArray(current) ? [...(current as number[])] : [0, 0, 0, 0, 0];
        row[args.slot] = args.value;
        const before = writeSetting(setting, project, data, {}, row);
        return {setting: setting.id, slot: args.slot, before: (Array.isArray(before.value) ? before.value[args.slot] : null) ?? null, after: args.value};
    }
};
/** The briefing panel's texts: the level's own `Descriptive` copy, written through the native editing view as the panel writes it. */
const briefingFields = ['ExpeditionDescription', 'RoleplayedWardenIntel', 'EstimatedDuration'] as const;
const setBriefing: MapCommand = {
    id: 'level.setBriefing',
    workshop: 'map',
    summary:
        'Write one text of the level briefing: ExpeditionDescription (the mission briefing), RoleplayedWardenIntel (the communications text) or EstimatedDuration (the estimated duration shown when choosing the level). The level name is level.rename.',
    params: z.strictObject({
        level: levelParam,
        field: z.enum(briefingFields).describe('ExpeditionDescription, RoleplayedWardenIntel or EstimatedDuration'),
        text: authorTextParam('The text')
    }),
    example: {field: 'ExpeditionDescription', text: 'Recover the data cube.'},
    prepare: gameData,
    run: (draft, args: {level?: string; field: (typeof briefingFields)[number]; text: AuthorText}, _env, data: NativeGameData) => {
        const project = levelOf(draft, args.level),
            before = createNativeEditingView(project, data),
            next = deepCopyForgeJson(before);
        const descriptive = nativeObject(next.level.Descriptive) ?? {};
        descriptive[args.field] = authorText(args.text, mapAuthoringLanguage());
        next.level.Descriptive = descriptive;
        Object.assign(project, submitNativeEdit(project, before, next, data));
        return {field: args.field};
    }
};
export const settingCommands: readonly MapCommand[] = [
    setBriefing,
    setter(
        'number',
        'native.setNumber',
        'Set a number setting of the level (fog, light, waves, enemy groups, alarm doors, balance, supplies, global wave). map_fields gives each setting its unit, its limits (min, max) and the range the game stays in (usual).',
        z.number().describe('The new value, in the unit map_fields shows'),
        {setting: 'ExpeditionBalance.HealthPerZone', value: 1}
    ),
    setter('switch', 'native.setToggle', 'Turn a switch setting on or off.', z.boolean().describe('true = on'), {
        setting: 'Environment.GlobalLight.enabled',
        value: true
    }),
    setter(
        'option',
        'native.setOption',
        'Choose one of the listed options of a setting, by the option number map_fields shows (a reference setting takes a block id; 0 = none).',
        z.number().int().describe('Option number'),
        {setting: 'LevelLayout.Zones.CorpsesInZone', zone: '<zone id>', value: 2}
    ),
    setter('color', 'native.setColor', 'Set a colour setting (start fog, global light).', z.string().describe('#rrggbb'), {
        setting: 'Environment.Fog.color',
        value: '#718080'
    }),
    setter(
        'text',
        'native.setText',
        'Set a text setting: a zone name prefix, a scan alarm name, and every text of an objective in your own words (map_fields query "WardenObjective text": the title Header, the instruction MainObjective, and the hints of each phase such as FindLocationInfo, GoToZone, SolveItem, GoToWinCondition_Elevator). Objective texts may hold the game\'s placeholders, which it fills in: [EXTRACTION_ZONE], [ITEM_SERIAL], [ALL_ITEMS], [ITEM_ZONE], [COUNT_REQUIRED], [COUNT_CURRENT], [SPECIAL_COMMAND], [UPLINK_ADDRESS].',
        authorTextParam('The text; "" removes it. A setting that map_fields lists without localized takes plain words only'),
        {setting: 'WardenObjective.Header', layer: 0, value: 'Restart the reactor'}
    ),
    setVector,
    setRow
];
