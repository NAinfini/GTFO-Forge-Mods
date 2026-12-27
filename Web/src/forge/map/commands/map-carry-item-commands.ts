import {z} from 'zod';
import {carryItemBaseKeys, type CarryItem, type CarryItemBase} from '../../device/carry-item.ts';
import type {ModelAttachmentSource} from '../../model-assembly.ts';
import type {NativeGameData} from '../map-native-types.ts';
import {quaternionFromDegrees} from '../../rotation.ts';
import {deepCopyForgeJson} from '../../json.ts';
import {addCarryItem, carryItemUsed, editCarryItem, mapCarryItemId, removeCarryItem, type CarryItemEdit} from '../map-carry-items.ts';
import {applyLookArgs} from '../../enemy/commands/enemy-look-commands.ts';
import {attempt, notFound, type MapCommand} from './map-command-context.ts';

/** The rundown's own mission items (the place panel's "new mission item" and its edit dialog): a vanilla carry body (power cell, cargo
 *  crate, HSU) with a model as its look. Every level of the rundown can then place it like any item, by its item number. */
const baseParam = z.enum(carryItemBaseKeys as [CarryItemBase, ...CarryItemBase[]]).describe('power-cell, cargo or hsu: what it can be inserted into');
const vec3 = z.array(z.number()).min(3).max(3);
const view = (item: CarryItem, used: boolean) => ({
    id: item.id,
    item: mapCarryItemId(item),
    name: item.name,
    terminalName: item.terminalName,
    base: item.base,
    used
});
const itemOf = (rundown: {carryItems?: CarryItem[]}, id: string) => {
    const item = rundown.carryItems?.find(row => row.id === id);
    if (!item) throw notFound('Mission item ' + id + ' (map_read rundown lists them)', 'id');
    return item;
};

const carryItemAdd: MapCommand = {
    id: 'carryItem.add',
    workshop: 'map',
    summary:
        "Make a new mission item for the whole rundown: a vanilla carry body (base) that looks like a library or saved model (source, catalog/modelSources). Returns its id and its item number, which item.add, zone.setRandomItem, objective forms and behaviours take like any item's.",
    params: z.strictObject({
        name: z.string().describe('Name shown to players'),
        base: baseParam,
        source: z.string().describe('Model id (catalog/modelSources)')
    }),
    example: {name: 'Data core', base: 'cargo', source: '<model id>'},
    prepare: async (args: {source: string}, env) => ({source: await env.modelSource(args.source), data: await env.gameData()}),
    run: (draft, args: {name: string; base: CarryItemBase}, _env, prepared: {source: ModelAttachmentSource; data: NativeGameData}) => {
        const item = attempt('name', () => addCarryItem(draft.rundown, args.name, args.base, prepared.source, prepared.data));
        return view(item, false);
    }
};
const carryItemSet: MapCommand = {
    id: 'carryItem.set',
    workshop: 'map',
    summary:
        "Change a mission item, as its edit dialog does; every level using it changes with it. name, terminalName (capitals, digits and _; what terminal LIST and QUERY show), base, source (a new look), noInsert / noInteract, autoFit, the model's position / rotation (degrees) / scale on the body, hand grips (gripLeft / gripRight, null = the body's own) and its colour (tint, glowColor, glowBrightness, invisible). Only the given fields change.",
    params: z.strictObject({
        id: z.string().describe('Mission item id'),
        name: z.string().describe('Name').optional(),
        terminalName: z.string().describe('Terminal short name').optional(),
        base: baseParam.optional(),
        source: z.string().describe('New look: model id (catalog/modelSources)').optional(),
        noInsert: z.boolean().describe('Cannot be inserted into slots of its base').optional(),
        noInteract: z.boolean().describe('Cannot be picked up').optional(),
        autoFit: z.boolean().describe('Scale the model to the body').optional(),
        position: vec3.describe('[x,y,z] model offset in metres').optional(),
        rotation: vec3.describe('[x,y,z] model rotation in degrees').optional(),
        scale: vec3.describe('[x,y,z] model scale').optional(),
        gripLeft: vec3.nullable().describe('Left hand grip [x,y,z] in the item frame; null = the body grip').optional(),
        gripRight: vec3.nullable().describe('Right hand grip [x,y,z]; null = the body grip').optional(),
        tint: vec3.describe('Colour [r,g,b], 0 to 1').optional(),
        glowColor: vec3.describe('Glow colour [r,g,b]').optional(),
        glowBrightness: z.number().min(0).describe('Glow brightness').optional(),
        invisible: z.boolean().describe('Hide the model').optional(),
        clearLook: z.boolean().describe('true = remove the colour override first').optional()
    }),
    example: {id: '<mission item id>', terminalName: 'DATA_CORE', noInsert: true},
    prepare: async (args: {source?: string}, env) => ({source: args.source === undefined ? undefined : await env.modelSource(args.source)}),
    run: (
        draft,
        args: {
            id: string;
            name?: string;
            terminalName?: string;
            base?: CarryItemBase;
            noInsert?: boolean;
            noInteract?: boolean;
            autoFit?: boolean;
            position?: number[];
            rotation?: number[];
            scale?: number[];
            gripLeft?: number[] | null;
            gripRight?: number[] | null;
            tint?: number[];
            glowColor?: number[];
            glowBrightness?: number;
            invisible?: boolean;
            clearLook?: boolean;
        },
        _env,
        prepared: {source?: ModelAttachmentSource}
    ) => {
        const item = itemOf(draft.rundown, args.id);
        const v3 = (value: number[]) => [value[0]!, value[1]!, value[2]!] as [number, number, number];
        const edit: CarryItemEdit = {
            ...(args.name !== undefined ? {name: args.name} : {}),
            ...(args.terminalName !== undefined ? {terminalName: args.terminalName} : {}),
            ...(args.base !== undefined ? {base: args.base} : {}),
            ...(prepared.source ? {source: prepared.source} : {}),
            ...(args.noInsert !== undefined ? {noInsert: args.noInsert || null} : {}),
            ...(args.noInteract !== undefined ? {noInteract: args.noInteract || null} : {}),
            ...(args.autoFit !== undefined ? {autoFit: args.autoFit} : {})
        };
        if (args.position || args.rotation || args.scale)
            edit.transform = {
                position: args.position ? v3(args.position) : item.transform.position,
                rotation: args.rotation ? quaternionFromDegrees(args.rotation) : item.transform.rotation,
                scale: args.scale ? v3(args.scale) : item.transform.scale
            };
        if (args.gripLeft !== undefined || args.gripRight !== undefined) {
            const grip = {...item.grip};
            for (const [hand, value] of [
                ['left', args.gripLeft],
                ['right', args.gripRight]
            ] as const) {
                if (value === null) delete grip[hand];
                else if (value) grip[hand] = v3(value);
            }
            edit.grip = Object.keys(grip).length ? grip : null;
        }
        if (args.clearLook || args.tint || args.glowColor || args.glowBrightness !== undefined || args.invisible !== undefined) {
            const look = args.clearLook ? {} : deepCopyForgeJson(item.appearance ?? {});
            applyLookArgs(look, args);
            edit.appearance = Object.keys(look).length ? look : null;
        }
        attempt('id', () => editCarryItem(draft.rundown.carryItems, args.id, edit));
        return view(itemOf(draft.rundown, args.id), carryItemUsed(draft.rundown, args.id));
    }
};
const carryItemRemove: MapCommand = {
    id: 'carryItem.remove',
    workshop: 'map',
    summary: 'Delete a mission item from the rundown. Refused while a level still uses it (map_read rundown shows used).',
    params: z.strictObject({id: z.string().describe('Mission item id')}),
    example: {id: '<mission item id>'},
    run: (draft, args: {id: string}) => {
        itemOf(draft.rundown, args.id);
        attempt('id', () => removeCarryItem(draft.rundown, args.id));
    }
};

export const carryItemCommands: readonly MapCommand[] = [carryItemAdd, carryItemSet, carryItemRemove];
