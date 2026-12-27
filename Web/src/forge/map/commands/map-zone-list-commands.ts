import {z} from 'zod';
import {CommandFailure} from '../../lib/page-commands.ts';
import type {JsonValue} from '../../contracts.ts';
import type {NativeBlock} from '../map-types.ts';
import type {NativeGameData} from '../map-native-types.ts';
import {editNativeBlock} from '../map-native-document.ts';
import {nativeObjects} from '../map-native-values.ts';
import {
    createNativeZoneListEntry,
    editNativeZoneList,
    nativeZoneListTypes,
    type NativeZoneListEdit,
    type NativeZoneListName
} from '../map-native-zone-lists.ts';
import {gameData, levelOf, levelParam, nativeEdit, notFound, zoneOf, type MapCommand} from './map-command-context.ts';

/** A zone's native request lists, as the zone's "more settings" list editor edits them: specific terminals (SpecificTerminalSpawnDatas, then
 *  set up with the terminal tools and `specific`), specific pickups (SpecificPickupSpawningDatas) and static spawn containers
 *  (StaticSpawnDataContainers). Every change goes through the editor's own `editNativeZoneList`. */
const listNames = Object.keys(nativeZoneListTypes) as [NativeZoneListName, ...NativeZoneListName[]];
const listParams = {
    level: levelParam,
    zone: z.string().describe('Zone id'),
    list: z.enum(listNames).describe('SpecificTerminalSpawnDatas, SpecificPickupSpawningDatas or StaticSpawnDataContainers')
} as const;
const indexParam = z.number().int().min(0).max(2147483647).describe('Entry index in the list');
type ListArgs = {level?: string; zone: string; list: NativeZoneListName};

/** Runs one edit of the list on the zone's row in its layout block and returns the list afterwards. */
function editList(draft: Parameters<MapCommand['run']>[0], args: ListArgs, data: NativeGameData, edit: (current: JsonValue | undefined) => NativeZoneListEdit) {
    const project = levelOf(draft, args.level);
    zoneOf(project, args.zone);
    return nativeEdit(project, data, 'list', game => {
        const binding = game.bindings.zones[args.zone],
            layoutId = binding && game.bindings.layouts[binding.layoutId]?.id;
        if (layoutId === undefined) throw notFound('Zone ' + args.zone, 'zone');
        let rows: NativeBlock[] = [];
        editNativeBlock(game, data, 'LevelLayout', layoutId, root => {
            const zone = nativeObjects(root.Zones).find(row => row.authorId === args.zone);
            if (!zone) throw notFound('Zone ' + args.zone, 'zone');
            rows = editNativeZoneList(args.list, zone[args.list], edit(zone[args.list]));
            zone[args.list] = rows;
        });
        draft.focus?.(args.level, {type: 'zone', id: args.zone});
        return rows;
    });
}
const entryOf = (current: JsonValue | undefined, index: number) => {
    const row = Array.isArray(current) ? current[index] : undefined;
    if (!row) throw notFound('Entry ' + index, 'index');
    return row;
};

const zoneListAdd: MapCommand = {
    id: 'zoneList.add',
    workshop: 'map',
    summary:
        "Add an entry to one of a zone's native request lists (a specific terminal, a specific pickup or a static spawn container) with the game's default values; returns its index and id. Set its fields with zoneList.set; a specific terminal's start page, password, commands and logs take its id as specific in the terminal tools.",
    params: z.strictObject(listParams),
    example: {zone: '<zone id>', list: 'SpecificTerminalSpawnDatas'},
    prepare: gameData,
    run: (draft, args: ListArgs, _env, data: NativeGameData) => {
        const rows = editList(draft, args, data, () => ({kind: 'add', entry: createNativeZoneListEntry(args.list, data)}));
        return {index: rows.length - 1, id: rows.at(-1)?.authorId ?? null};
    }
};
const zoneListRemove: MapCommand = {
    id: 'zoneList.remove',
    workshop: 'map',
    summary: "Delete an entry from a zone's native request list; later entries move up by one.",
    params: z.strictObject({...listParams, index: indexParam}),
    example: {zone: '<zone id>', list: 'SpecificTerminalSpawnDatas', index: 0},
    prepare: gameData,
    run: (draft, args: ListArgs & {index: number}, _env, data: NativeGameData) => {
        editList(draft, args, data, current => (entryOf(current, args.index), {kind: 'remove', index: args.index}));
    }
};
const zoneListDuplicate: MapCommand = {
    id: 'zoneList.duplicate',
    workshop: 'map',
    summary: "Copy an entry of a zone's native request list right after it (the copy gets its own ids); returns the copy's index and id.",
    params: z.strictObject({...listParams, index: indexParam}),
    example: {zone: '<zone id>', list: 'SpecificPickupSpawningDatas', index: 0},
    prepare: gameData,
    run: (draft, args: ListArgs & {index: number}, _env, data: NativeGameData) => {
        const rows = editList(draft, args, data, current => (entryOf(current, args.index), {kind: 'duplicate', index: args.index}));
        return {index: args.index + 1, id: rows[args.index + 1]?.authorId ?? null};
    }
};
const zoneListMove: MapCommand = {
    id: 'zoneList.move',
    workshop: 'map',
    summary: "Move an entry of a zone's native request list to another position.",
    params: z.strictObject({...listParams, index: indexParam, to: indexParam.describe('Index it should have afterwards')}),
    example: {zone: '<zone id>', list: 'StaticSpawnDataContainers', index: 1, to: 0},
    prepare: gameData,
    run: (draft, args: ListArgs & {index: number; to: number}, _env, data: NativeGameData) => {
        editList(draft, args, data, current => {
            entryOf(current, args.index);
            entryOf(current, args.to);
            return {kind: 'move', index: args.index, to: args.to};
        });
    }
};
const zoneListSet: MapCommand = {
    id: 'zoneList.set',
    workshop: 'map',
    summary:
        "Change one plain field of an entry of a zone's native request list (map_read on the zone shows the fields): number for numbers, options and block references, on for switches, text for texts.",
    params: z.strictObject({
        ...listParams,
        index: indexParam,
        field: z.string().describe('Field name of the entry'),
        number: z.number().describe('New number, option or block id').optional(),
        on: z.boolean().describe('New switch value').optional(),
        text: z.string().describe('New text').optional()
    }),
    example: {zone: '<zone id>', list: 'SpecificPickupSpawningDatas', index: 0, field: 'PickupToSpawn', number: 131},
    prepare: gameData,
    run: (draft, args: ListArgs & {index: number; field: string; number?: number; on?: boolean; text?: string}, _env, data: NativeGameData) => {
        const given = [args.number, args.on, args.text].filter(value => value !== undefined);
        if (given.length !== 1) throw new CommandFailure('BAD_ARGS', 'Give exactly one of number, on or text', 'number');
        const value = given[0]!;
        const rows = editList(draft, args, data, current => (entryOf(current, args.index), {kind: 'value', index: args.index, field: args.field, value}));
        return {entry: rows[args.index] ?? null};
    }
};

export const zoneListCommands: readonly MapCommand[] = [zoneListAdd, zoneListRemove, zoneListDuplicate, zoneListMove, zoneListSet];
