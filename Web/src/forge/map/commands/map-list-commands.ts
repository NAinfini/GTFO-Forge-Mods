import {z} from 'zod';
import {CommandFailure} from '../../lib/page-commands.ts';
import type {NativeBlock} from '../map-types.ts';
import type {NativeGameData} from '../map-native-types.ts';
import type {JsonValue} from '../../contracts.ts';
import {levelParam, levelOf, type MapCommand} from './map-command-context.ts';
import {copyNote, gameData, focusSetting, settingOfKind, targetParams} from './map-setting-commands.ts';
import {at, checkFieldValue, choicesOf, editContainer, setAt, type ItemField, type SettingTarget} from './map-settings.ts';

/** Lists on the panels (the roles of an enemy group, the enemy classes a wave may spawn, the steps of a scan, the waves an objective starts, resource pack sizes):
 *  add, change, remove and reorder entries. An entry is either one plain value or an object of plain fields; fields it has that are not plain
 *  (nested objects) start at their defaults. */
const valueParams = {
    field: z.string().describe('Which field of the entry, for lists of objects (map_fields lists them); omitted for lists of plain values').optional(),
    number: z.number().describe('New value of a number or option field').optional(),
    on: z.boolean().describe('New value of a switch field').optional()
} as const;
interface Pick extends SettingTarget {
    level?: string;
    setting: string;
}
type Value = {field?: string; number?: number; on?: boolean};

const itemSpec = (setting: ReturnType<typeof settingOfKind>, field: string | undefined): ItemField => {
    const item = setting.item!;
    if (item.scalar) {
        if (field) throw new CommandFailure('BAD_ARGS', 'This list holds plain values: omit field', 'args.field');
        return item.scalar;
    }
    const found = item.fields!.find(row => row.name === field);
    if (!found)
        throw new CommandFailure('BAD_ARGS', 'field must be one of: ' + item.fields!.map(row => row.name + ' (' + row.label + ')').join(', '), 'args.field');
    return found;
};
function valueOf(spec: ItemField, value: Value, project: Parameters<typeof checkFieldValue>[2], data: NativeGameData, path: string): JsonValue {
    const given = spec.kind === 'switch' ? value.on : value.number;
    if (given === undefined) throw new CommandFailure('BAD_ARGS', spec.kind === 'switch' ? 'This field takes on' : 'This field takes number', 'args.' + path);
    return checkFieldValue(spec, given, project, data, 'args.' + path);
}
const listOf = (root: NativeBlock, path: readonly string[]): JsonValue[] => {
    const value = at(root, path);
    return Array.isArray(value) ? [...(value as JsonValue[])] : [];
};
const entryAt = (rows: JsonValue[], index: number) => {
    if (!(index in rows)) throw new CommandFailure('NOT_FOUND', 'Entry ' + index + ' not found; the list has ' + rows.length, 'args.index');
    return rows[index]!;
};
/** A new entry: plain value, or an object whose plain fields start at 0, off or the first option. */
function blankEntry(setting: ReturnType<typeof settingOfKind>, project: Parameters<typeof choicesOf>[1], data: NativeGameData): JsonValue {
    const start = (spec: ItemField): JsonValue =>
        spec.kind === 'switch' ? false : spec.kind === 'option' ? (choicesOf(spec, project, data, 1).choices[0]?.value ?? 0) : 0;
    const item = setting.item!;
    return item.scalar ? start(item.scalar) : Object.fromEntries(item.fields!.map(spec => [spec.name, start(spec)]));
}
const run = <T extends object>(
    draft: Parameters<MapCommand['run']>[0],
    args: Pick,
    data: NativeGameData,
    edit: (rows: JsonValue[], write: (rows: JsonValue[]) => void, project: ReturnType<typeof levelOf>) => T
) => {
    const setting = settingOfKind(args.setting, 'list'),
        project = levelOf(draft, args.level),
        out: {forked?: number} = {};
    const result = editContainer(
        setting,
        project,
        data,
        args,
        root =>
            edit(
                listOf(root, setting.path),
                rows => {
                    setAt(root, setting.path, rows);
                },
                project
            ),
        out
    );
    focusSetting(draft, setting, args);
    return {...result, ...copyNote(out.forked)};
};
const base = {level: levelParam, setting: z.string().describe('List setting id from map_fields'), ...targetParams} as const;

const listAdd: MapCommand = {
    id: 'native.listAdd',
    workshop: 'map',
    summary:
        'Add an entry to a list setting (end of the list, or at index). Give its fields in values, or number / on for a list of plain values; fields left out start at 0, off or the first option. Returns the index.',
    params: z.strictObject({
        ...base,
        index: z.number().int().min(0).describe('Where to insert; omitted = at the end').optional(),
        number: valueParams.number,
        on: valueParams.on,
        values: z
            .array(z.strictObject({field: z.string().describe('Field name'), number: valueParams.number, on: valueParams.on}).describe('One field'))
            .describe('Fields of the new entry')
            .optional()
    }),
    example: {setting: 'EnemyGroup.Roles', block: 1},
    prepare: gameData,
    run: (draft, args: Pick & {index?: number; number?: number; on?: boolean; values?: Value[]}, _env, data: NativeGameData) => {
        const setting = settingOfKind(args.setting, 'list');
        return run(draft, args, data, (rows, write, project) => {
            const at = args.index ?? rows.length;
            if (at > rows.length) throw new CommandFailure('BAD_ARGS', 'index is past the end; the list has ' + rows.length, 'args.index');
            let entry = blankEntry(setting, project, data);
            if (setting.item!.scalar) {
                if (args.number !== undefined || args.on !== undefined) entry = valueOf(setting.item!.scalar, args, project, data, 'number');
            } else
                for (const [position, value] of (args.values ?? []).entries())
                    (entry as Record<string, JsonValue>)[value.field ?? ''] = valueOf(
                        itemSpec(setting, value.field),
                        value,
                        project,
                        data,
                        'values[' + position + ']'
                    );
            write([...rows.slice(0, at), entry, ...rows.slice(at)]);
            return {index: at};
        });
    }
};
const listSet: MapCommand = {
    id: 'native.listSet',
    workshop: 'map',
    summary:
        'Change one field of a list entry (field for lists of objects; omit it for lists of plain values). Give number for numbers and options, on for switches.',
    params: z.strictObject({...base, index: z.number().int().min(0).describe('Entry index'), ...valueParams}),
    example: {setting: 'SurvivalWaveSettings.m_populationFilter', block: 1, index: 0, number: 1},
    prepare: gameData,
    run: (draft, args: Pick & Value & {index: number}, _env, data: NativeGameData) => {
        const setting = settingOfKind(args.setting, 'list'),
            spec = itemSpec(setting, args.field);
        return run(draft, args, data, (rows, write, project) => {
            const entry = entryAt(rows, args.index),
                next = valueOf(spec, args, project, data, spec.kind === 'switch' ? 'on' : 'number');
            const before = setting.item!.scalar ? entry : ((entry as Record<string, JsonValue>)[spec.name] ?? null);
            write(
                rows.map((row, index) =>
                    index !== args.index ? row : setting.item!.scalar ? next : {...(row as Record<string, JsonValue>), [spec.name]: next}
                )
            );
            return {index: args.index, before, after: next};
        });
    }
};
const listRemove: MapCommand = {
    id: 'native.listRemove',
    workshop: 'map',
    summary: 'Remove one entry from a list setting; later entries move up by one.',
    params: z.strictObject({...base, index: z.number().int().min(0).describe('Entry index')}),
    example: {setting: 'EnemyGroup.Roles', block: 1, index: 0},
    prepare: gameData,
    run: (draft, args: Pick & {index: number}, _env, data: NativeGameData) =>
        run(draft, args, data, (rows, write) => {
            entryAt(rows, args.index);
            write(rows.filter((_, index) => index !== args.index));
            return {removed: args.index};
        })
};
const listMove: MapCommand = {
    id: 'native.listMove',
    workshop: 'map',
    summary: 'Move a list entry to another position (the other entries keep their order).',
    params: z.strictObject({
        ...base,
        index: z.number().int().min(0).describe('Entry index now'),
        to: z.number().int().min(0).describe('Index it should have afterwards')
    }),
    example: {setting: 'EnemyGroup.Roles', block: 1, index: 0, to: 1},
    prepare: gameData,
    run: (draft, args: Pick & {index: number; to: number}, _env, data: NativeGameData) =>
        run(draft, args, data, (rows, write) => {
            const entry = entryAt(rows, args.index);
            if (args.to >= rows.length) throw new CommandFailure('BAD_ARGS', 'to must be less than ' + rows.length, 'args.to');
            const rest = rows.filter((_, index) => index !== args.index);
            write([...rest.slice(0, args.to), entry, ...rest.slice(args.to)]);
            return {moved: args.index, to: args.to};
        })
};
export const listCommands: readonly MapCommand[] = [listAdd, listSet, listRemove, listMove];
