import {z} from 'zod';
import {CommandFailure} from '../../lib/page-commands.ts';
import type {JsonValue} from '../../contracts.ts';
import {
    copyMapFeature,
    mapFeatureRemovalImpact,
    placeMapFeature,
    removeMapFeature,
    setMapFeatureMessage,
    setMapFeatureRows,
    setMapFeatureSlot,
    setMapFeatureValue,
    splitMapFeature,
    type MechanismFill,
    type MechanismRowFill
} from '../map-features.ts';
import type {LevelObjectSpec} from '../map-level-objects.ts';
import {mapObjectChoiceSpec, mapObjectChoices} from '../map-object-choices.ts';
import type {MapProject} from '../map-types.ts';
import {
    confirmParam,
    focusObject,
    levelOf,
    levelParam,
    notFound,
    requireConfirmation,
    type MapCommand,
    type MapCommandDraft,
    type MapCommandEnv
} from './map-command-context.ts';
import type {NativeGameData} from '../map-native-types.ts';
import {loadFloors, placeInteractionDevice} from './map-place-commands.ts';
import {errorMessage} from '../../json.ts';
import {authorTextBlank, authorTextParam, isTextResource, readTextResource, type AuthorText} from '../../text-resource.ts';

/** 机关：放下、改格子、改数值、选消息范围、拆开、复制、删除，每条一笔撤销。表单和对话都走这几条，内容都写成普通行为与挂载（`map-features.ts`）。 */
type ObjectArg = {category: string; target: string};
const objectParam = z
    .strictObject({category: z.string().describe('Object kind'), target: z.string().describe('Object id')})
    .describe('One object: its kind and its id as map_read shows it; "level" for the whole level, "player" for all players');
const objectsParam = z.array(objectParam).describe('The objects for this slot (one unless the slot takes many)');
const specOf = (project: MapProject, row: ObjectArg): LevelObjectSpec => {
    if (row.category === 'level' || row.category === 'player') return {category: row.category, target: row.category, name: project.name};
    const choice = mapObjectChoices(project).find(value => value.category === row.category && value.objectId === row.target);
    if (!choice) throw notFound('Object ' + row.target, 'slots');
    return mapObjectChoiceSpec(choice);
};
/** 一个数值的有类型表单：数字、文字、是否、一个资源引用（波次的 `{id, revision}`）或一组资源引用（指定的敌人）五选一，
 *  没有自由 JSON。表单与对话都用它。 */
type ResourceRef = {id: string; revision: string};
export interface MechanismValueForm {
    number?: number;
    text?: AuthorText;
    flag?: boolean;
    resource?: ResourceRef;
    resources?: ResourceRef[];
    clear?: true;
}
const resourceParam = z.strictObject({id: z.string().describe('Resource id'), revision: z.string().describe('Resource revision')});
const valueFormParam = z
    .strictObject({
        number: z.number().describe('A number; for a value that map_read lists with unit "seconds" it is seconds').optional(),
        text: authorTextParam('A word or a sentence; for a value of kind choice one of its choice ids (plain words)').optional(),
        flag: z.boolean().describe('Yes or no').optional(),
        resource: resourceParam.describe('A resource of this level, as its catalog row gives it').optional(),
        resources: z
            .array(resourceParam.describe('One resource, as its catalog row gives it'))
            .describe('For a value that map_read marks many (the chosen enemies): every resource it takes, in any number')
            .optional(),
        clear: z.literal(true).describe('Leave an optional value empty: the part that needs it is left out').optional()
    })
    .describe(
        'One value: give exactly one of number, text, flag, resource (a wave takes the id and revision of a wave from catalog/waves), resources (for a value marked many) or clear'
    );
export const mechanismValueOfForm = (form: MechanismValueForm): JsonValue => {
    const given = Object.entries(form).filter(([, value]) => value !== undefined);
    if (given.length !== 1) throw new CommandFailure('BAD_ARGS', 'Give exactly one of number, text, flag, resource, resources or clear', 'to');
    const [key, value] = given[0]!;
    return key === 'clear'
        ? null
        : key === 'resource'
          ? {...(value as ResourceRef)}
          : key === 'resources'
            ? (value as ResourceRef[]).map(row => ({...row}))
            : key === 'text' && typeof value !== 'string'
              ? authorTextBlank(value as AuthorText)
                  ? ''
                  : (readTextResource(value) as unknown as JsonValue)
              : (value as JsonValue);
};
export const mechanismFormOfValue = (value: JsonValue): MechanismValueForm =>
    value === null
        ? {clear: true}
        : typeof value === 'number'
          ? {number: value}
          : typeof value === 'string'
            ? {text: value}
            : typeof value === 'boolean'
              ? {flag: value}
              : Array.isArray(value)
                ? {resources: value as ResourceRef[]}
                : isTextResource(value)
                  ? {text: readTextResource(value)}
                  : {resource: value as ResourceRef};
/** 一行：种类、对象、这一种的值、附带的东西（一句话或一个对象）。 */
export interface MechanismRowArg {
    kind: string;
    object: ObjectArg;
    values?: Record<string, MechanismValueForm>;
    extras?: Record<string, {text?: AuthorText; object?: ObjectArg}>;
}
const rowsParam = z
    .array(
        z
            .strictObject({
                kind: z.string().describe('Row kind id (read catalog/mechanisms)'),
                object: objectParam,
                values: z.record(z.string(), valueFormParam).describe('Values of this kind; omitted ones keep the default').optional(),
                extras: z
                    .record(
                        z.string(),
                        z
                            .strictObject({text: authorTextParam('A sentence shown to the player').optional(), object: objectParam.optional()})
                            .describe('One extra: a sentence or an object, as catalog/mechanisms says')
                    )
                    .describe('What this row also does, per extra id; an omitted extra is left out')
                    .optional()
            })
            .describe('One row')
    )
    .describe('The rows of a mechanism that has rows, in order (steps, conditions)');
const rowsOf = (project: MapProject, rows: readonly MechanismRowArg[]): MechanismRowFill[] =>
    rows.map(row => ({
        kind: row.kind,
        object: specOf(project, row.object),
        ...(row.values ? {values: Object.fromEntries(Object.entries(row.values).map(([id, form]) => [id, mechanismValueOfForm(form)]))} : {}),
        ...(row.extras
            ? {
                  extras: Object.fromEntries(
                      Object.entries(row.extras).flatMap(([id, extra]): [string, AuthorText | LevelObjectSpec][] =>
                          extra.object ? [[id, specOf(project, extra.object)]] : extra.text ? [[id, extra.text]] : []
                      )
                  )
              }
            : {})
    }));
type FillArgs = {
    name: string;
    slots: Record<string, ObjectArg[]>;
    devices?: Record<string, {room: string}[]>;
    valueSet?: Record<string, MechanismValueForm>;
    messages?: MechanismFill['messages'];
    rows?: MechanismRowArg[];
};
const deviceRooms = (args: FillArgs) => Object.values(args.devices ?? {}).flatMap(rows => rows.map(row => row.room));
function focusMechanism(draft: MapCommandDraft, level: string | undefined, slots: MechanismFill['slots'], rows?: MechanismFill['rows']) {
    if (!draft.focus) return;
    const targets = Object.values(slots).flat();
    for (const row of rows ?? []) targets.push(row.object);
    const object = targets.reverse().find(row => row.category !== 'level' && row.category !== 'player');
    if (object) focusObject(draft, level, object);
}

/** 「放一个」的装置在这里放下并算进格子；它们记在机关的 `created.objects`，删除机关时一并回收。 */
const fillOf = (draft: MapCommandDraft, project: MapProject, args: FillArgs & {level?: string}): MechanismFill => {
    const slots: Record<string, LevelObjectSpec[]> = Object.fromEntries(
            Object.entries(args.slots).map(([id, rows]) => [id, rows.map(row => specOf(project, row))])
        ),
        objects: string[] = [];
    for (const [slot, rows] of Object.entries(args.devices ?? {}))
        for (const {room} of rows) {
            const point = placeInteractionDevice(project, room);
            (slots[slot] ??= []).push({category: 'interaction_point', target: point.id, name: point.name});
            objects.push(point.id);
        }
    const rows = args.rows && rowsOf(project, args.rows);
    focusMechanism(draft, args.level, slots, rows);
    return {
        name: args.name,
        slots,
        ...(objects.length ? {objects} : {}),
        ...(args.valueSet ? {values: Object.fromEntries(Object.entries(args.valueSet).map(([id, form]) => [id, mechanismValueOfForm(form)]))} : {}),
        ...(args.messages ? {messages: args.messages} : {}),
        ...(rows ? {rows} : {})
    };
};
const failing = <T>(run: () => T): T => {
    try {
        return run();
    } catch (error) {
        throw error instanceof CommandFailure ? error : new CommandFailure('FAILED', errorMessage(error));
    }
};
/** 先把要放的装置落地，再交出原版数据：机关的原版事件部件要用它写效果。 */
const withGameData = async (env: MapCommandEnv, ready: Promise<void>): Promise<NativeGameData> => {
    await ready;
    return env.gameData();
};
const featureParam = z.string().describe('The placed mechanism (level/features in map_read)');
const fillParams = {
    name: z.string().describe('Name of this placed mechanism'),
    slots: z.record(z.string(), objectsParam).describe('Objects per slot id (read catalog/mechanisms)'),
    devices: z
        .record(
            z.string(),
            z
                .array(z.strictObject({room: z.string().describe('Room id')}).describe('One new interaction point'))
                .describe('New interaction points for this slot')
        )
        .describe('New interaction points to place for a slot, added to its chosen objects')
        .optional(),
    valueSet: z
        .record(z.string(), valueFormParam)
        .describe(
            "Values per value id (read catalog/mechanisms for each one's kind); omitted ones keep the default. A wave value has no default and must be given."
        )
        .optional(),
    messages: z
        .record(z.string(), z.string().describe('The name'))
        .describe('For a message open to the whole level: its level-wide name; omitted ones stay inside this mechanism')
        .optional(),
    rows: rowsParam.optional()
} as const;

const place: MapCommand = {
    id: 'mechanism.place',
    workshop: 'map',
    summary: 'Place a mechanism (read catalog/mechanisms): every slot must be filled. It becomes ordinary behaviors on those objects, one undo step.',
    params: z.strictObject({level: levelParam, mechanism: z.string().describe('Mechanism id (read catalog/mechanisms)'), ...fillParams}),
    example: {mechanism: '<mechanism id>', name: '<name>', slots: {'<slot id>': [{category: 'door', target: '<door id>'}]}},
    prepare: (args: FillArgs, env) => withGameData(env, loadFloors(env, deviceRooms(args))),
    run: (draft, args: FillArgs & {level?: string; mechanism: string}, env, data: NativeGameData) => {
        const project = levelOf(draft, args.level),
            catalog = {...env.mechanisms(), gameData: data};
        if (!catalog.mechanisms.some(row => row.id === args.mechanism))
            throw notFound('Mechanism ' + args.mechanism + ' (read catalog/mechanisms)', 'mechanism');
        return {feature: failing(() => placeMapFeature(project, catalog, args.mechanism, fillOf(draft, project, args))).id};
    }
};
const setSlot: MapCommand = {
    id: 'mechanism.setSlot',
    workshop: 'map',
    summary: 'Choose other objects for a slot of a placed mechanism, one undo step.',
    params: z.strictObject({level: levelParam, feature: featureParam, slot: z.string().describe('Slot id'), objects: objectsParam}),
    example: {feature: '<feature id>', slot: '<slot id>', objects: [{category: 'door', target: '<door id>'}]},
    prepare: (_args: unknown, env) => env.gameData(),
    run: (draft, args: {level?: string; feature: string; slot: string; objects: ObjectArg[]}, env, data: NativeGameData) => {
        const project = levelOf(draft, args.level);
        const objects = failing(() => args.objects.map(row => specOf(project, row)));
        failing(() => setMapFeatureSlot(project, {...env.mechanisms(), gameData: data}, args.feature, args.slot, objects));
        focusMechanism(draft, args.level, {[args.slot]: objects});
    }
};
const setValue: MapCommand = {
    id: 'mechanism.setValue',
    workshop: 'map',
    summary:
        'Change a value of a placed mechanism (read level/features and catalog/mechanisms for the value ids and kinds): a number (seconds for a time value), a word, a yes/no, or a wave taken from catalog/waves.',
    params: z.strictObject({
        level: levelParam,
        feature: featureParam,
        value: z.string().describe('Value id'),
        to: valueFormParam,
        also: z
            .record(z.string(), valueFormParam)
            .describe('Other values changed in the same step, per value id: a choice that adds a part goes together with the values that part needs')
            .optional(),
        slots: z
            .record(z.string(), objectsParam)
            .describe('Objects per slot id for a slot this choice starts asking for (choosing a door trigger goes together with the door)')
            .optional()
    }),
    example: {feature: '<feature id>', value: '<value id>', to: {number: 10}},
    prepare: (_args: unknown, env) => env.gameData(),
    run: (
        draft,
        args: {
            level?: string;
            feature: string;
            value: string;
            to: MechanismValueForm;
            also?: Record<string, MechanismValueForm>;
            slots?: Record<string, ObjectArg[]>;
        },
        env,
        data: NativeGameData
    ) => {
        const project = levelOf(draft, args.level);
        const values = {
            ...Object.fromEntries(Object.entries(args.also ?? {}).map(([id, form]) => [id, mechanismValueOfForm(form)])),
            [args.value]: mechanismValueOfForm(args.to)
        };
        const slots = Object.fromEntries(Object.entries(args.slots ?? {}).map(([id, rows]) => [id, rows.map(row => specOf(project, row))]));
        failing(() => setMapFeatureValue(project, {...env.mechanisms(), gameData: data}, args.feature, values, slots));
        focusMechanism(draft, args.level, slots);
    }
};
const setRows: MapCommand = {
    id: 'mechanism.setRows',
    workshop: 'map',
    summary: 'Replace the rows of a placed mechanism that has rows (its steps or conditions): give the whole list in order. One undo step.',
    params: z.strictObject({level: levelParam, feature: featureParam, rows: rowsParam}),
    example: {feature: '<feature id>', rows: [{kind: '<kind id>', object: {category: 'door', target: '<door id>'}}]},
    run: (draft, args: {level?: string; feature: string; rows: MechanismRowArg[]}, env) => {
        const project = levelOf(draft, args.level);
        const rows = failing(() => rowsOf(project, args.rows));
        failing(() => setMapFeatureRows(project, env.mechanisms(), args.feature, rows));
        focusMechanism(draft, args.level, {}, rows);
    }
};
const setMessage: MapCommand = {
    id: 'mechanism.setMessage',
    workshop: 'map',
    summary: 'Keep a message inside this mechanism (name omitted) or give it a level-wide name other behaviors can use.',
    params: z.strictObject({
        level: levelParam,
        feature: featureParam,
        message: z.string().describe('Message id'),
        name: z.string().describe('The level-wide name; omitted = inside this mechanism').optional()
    }),
    example: {feature: '<feature id>', message: '<message id>', name: '<name>'},
    run: (draft, args: {level?: string; feature: string; message: string; name?: string}, env) => {
        failing(() => setMapFeatureMessage(levelOf(draft, args.level), env.mechanisms(), args.feature, args.message, args.name ?? null));
    }
};
const split: MapCommand = {
    id: 'mechanism.split',
    workshop: 'map',
    summary: 'Split a placed mechanism: its behaviors, mounts and variables stay as ordinary content and are no longer managed together.',
    params: z.strictObject({level: levelParam, feature: featureParam}),
    example: {feature: '<feature id>'},
    run: (draft, args: {level?: string; feature: string}, env) => {
        failing(() => splitMapFeature(levelOf(draft, args.level), env.mechanisms(), args.feature));
    }
};
const copy: MapCommand = {
    id: 'mechanism.copy',
    workshop: 'map',
    summary: 'Copy a placed mechanism elsewhere: new behaviors with the current edits, for the objects given in slots. One undo step.',
    params: z.strictObject({level: levelParam, feature: featureParam, ...fillParams}),
    example: {feature: '<feature id>', name: '<name>', slots: {'<slot id>': [{category: 'door', target: '<door id>'}]}},
    prepare: (args: FillArgs, env) => withGameData(env, loadFloors(env, deviceRooms(args))),
    run: (draft, args: FillArgs & {level?: string; feature: string}, env, data: NativeGameData) => {
        const project = levelOf(draft, args.level);
        return {feature: failing(() => copyMapFeature(project, {...env.mechanisms(), gameData: data}, args.feature, fillOf(draft, project, args))).id};
    }
};
const remove: MapCommand = {
    id: 'mechanism.remove',
    workshop: 'map',
    summary:
        'Delete a placed mechanism with the behaviors, variables and objects only it uses. Anything used elsewhere stays and is listed. Needs confirm with the impact list.',
    params: z.strictObject({level: levelParam, feature: featureParam, confirm: confirmParam}),
    example: {feature: '<feature id>'},
    run: (draft, args: {level?: string; feature: string; confirm?: unknown}) => {
        const project = levelOf(draft, args.level);
        requireConfirmation(
            failing(() => mapFeatureRemovalImpact(project, args.feature)),
            args.confirm
        );
        failing(() => removeMapFeature(project, args.feature));
    }
};
export const mechanismCommands: readonly MapCommand[] = [place, setSlot, setValue, setRows, setMessage, split, copy, remove];
