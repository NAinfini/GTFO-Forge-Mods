import {z} from 'zod';
import {createCommandRegistry, CommandFailure} from '../../../forge/lib/page-commands.ts';
import {groupComposedModel, ungroupComposedModel, type ComposedModel, type ComposedModelPart, type NativeModelSource} from '../../../forge/composed-model.ts';
import {
    addModelPart,
    alignModelPart,
    deleteModelPart,
    duplicateModelPart,
    nestModel,
    nestingRefusal,
    rotationFromDegrees,
    setModelPartsAppearance,
    updateModelPart,
    type AlignHow
} from '../model-workshop-editing.ts';
import {identityPose, newNativePart} from '../model-workshop-works.ts';
import {editWork, partNotFound, vector, type ModelCommand, type ModelCommandDraft, type ModelCommandEnv} from './model-command-context.ts';
import {nativeSingleMax} from '../../../forge/native-single.ts';

// 模型工坊的页面命令：界面上的改名、加零件、复制、删除、摆放、对齐、表面，视口里的拖动与聊天助手调用的是同一份执行。
// 每条命令在作品的副本上改，一次提交 = 一步撤销；失败什么都不改。

type Vector = [number, number, number];
type Pose = ComposedModelPart['transform'];
const lookFields = ['tint', 'glow', 'invisible'] as const;
const poseFields = ['position', 'rotation', 'scale'] as const;

const part = (draft: ModelCommandDraft, id: string, path = 'part') => {
    const found = draft.document.parts.find(row => row.id === id);
    if (!found) throw partNotFound(path);
    return found;
};
const parts = (draft: ModelCommandDraft, ids: readonly string[], path = 'parts') => {
    const unique = [...new Set(ids)];
    for (const [index, id] of unique.entries()) part(draft, id, path + '[' + index + ']');
    return unique;
};
const finite = (values: readonly number[], path: string) => {
    if (values.some(value => Math.abs(value) > nativeSingleMax)) throw new CommandFailure('BAD_ARGS', path + ' is larger than the game can store', path);
    return values as Vector;
};
/** A material slot the part has: a vanilla leaf's selected materials (a whole root has no known slots). */
const slotOf = (draft: ModelCommandDraft, id: string, slot: unknown): number | undefined => {
    if (slot === undefined) return undefined;
    const source = part(draft, id).source,
        count = source.kind === 'native' ? (source.selection?.materialSlots.length ?? 0) : 0;
    if (typeof slot !== 'number' || slot >= count) throw new CommandFailure('BAD_ARGS', 'Part ' + id + ' has ' + count + ' material slots', 'slot');
    return slot;
};
const colour = (values: readonly number[], path: string) => {
    if (values.some(value => value < 0)) throw new CommandFailure('BAD_ARGS', path + ' channels cannot be negative', path);
    return [...values] as Vector;
};

/** The vanilla part a new part uses: it must exist and have an exact native source the game can load. */
function nativeSource(env: ModelCommandEnv, id: string, path: string): NativeModelSource {
    const entry = env.entry(id);
    if (!entry) throw new CommandFailure('NOT_FOUND', 'Part ' + id + ' is not in the model library; search it for ids', path);
    if (!entry.source || !entry.selectable) throw new CommandFailure('INVALID', 'This part cannot be used: it has no exact game source', path);
    return entry.source;
}
/** One of the player's saved works, read for nesting into the open work. */
async function savedWork(env: ModelCommandEnv, draft: ModelCommandDraft, id: string, path: string): Promise<ComposedModel> {
    if (id === draft.document.reference.id) throw new CommandFailure('INVALID', 'A work cannot contain itself', path);
    const work = await env.loadWork(id);
    if (!work) throw new CommandFailure('NOT_FOUND', "No saved model has this id; search the library for the player's models", path);
    if (!work.parts.length) throw new CommandFailure('INVALID', 'That model has no parts', path);
    const refusal = nestingRefusal(work, draft.document.reference.id);
    if (refusal) throw new CommandFailure('INVALID', refusal, path);
    return work;
}
const placed = (env: ModelCommandEnv, position: readonly number[] | undefined): Vector | null => (position ? finite(position, 'position') : env.placement());

const renameCommand: ModelCommand = {
    id: 'model.rename',
    workshop: 'model',
    summary: 'Rename the work.',
    params: z.strictObject({name: z.string().describe('The new name')}),
    example: {name: 'Watch tower'},
    run: (draft, args) => {
        const name = String(args.name).trim();
        if (!name) throw new CommandFailure('BAD_ARGS', 'name must not be empty', 'name');
        draft.document = {...draft.document, name};
        return null;
    }
};

const addPartCommand: ModelCommand = {
    id: 'model.addPart',
    workshop: 'model',
    summary:
        'Add a vanilla part from the model library. Without a position it goes beside the selected part (or where the view looks). Returns the new part id.',
    params: z.strictObject({part: z.string().describe('A vanilla part id from model_library'), position: vector("Metres in the work's frame, y up", true)}),
    example: {part: 'native:part', position: [0, 0, 0]},
    run: (draft, args, env) => {
        nativeSource(env, String(args.part), 'part');
        const created = newNativePart(env.entry(String(args.part))!);
        const position = placed(env, args.position);
        if (position) created.transform = {...created.transform, position};
        editWork(draft, model => addModelPart(model, created));
        return {part: created.id};
    }
};

const addWorkCommand: ModelCommand = {
    id: 'model.addWork',
    workshop: 'model',
    summary:
        "Copy the parts of one of the player's saved models into this work as one group; they go beside the selected part. Later changes to that model do not reach this copy. Returns the new part ids.",
    params: z.strictObject({work: z.string().describe('A model id from model_library (kind mine)')}),
    example: {work: 'model-id'},
    prepare: (args, env, draft) => savedWork(env, draft, String(args.work), 'work'),
    run: (draft, _args, env, work: ComposedModel) => {
        const at = env.placement();
        let ids: string[] = [];
        editWork(draft, model => {
            const next = nestModel(model, work, at);
            ids = next.parts;
            return next.model;
        });
        return {part: ids[0], parts: ids};
    }
};

const duplicateCommand: ModelCommand = {
    id: 'model.duplicatePart',
    workshop: 'model',
    summary: 'Copy one part (same source, pose and surface) as a new part. Returns the new part id.',
    params: z.strictObject({part: z.string().describe('The part id')}),
    example: {part: 'part:1'},
    run: (draft, args) => {
        part(draft, String(args.part));
        const copy = duplicateModelPart(draft.document, String(args.part))!;
        draft.document = copy.model;
        return {part: copy.id};
    }
};

const removeCommand: ModelCommand = {
    id: 'model.removeParts',
    workshop: 'model',
    summary: 'Remove parts from the work.',
    params: z.strictObject({parts: z.array(z.string().describe('A part id')).min(1).describe('Part ids')}),
    example: {parts: ['part:1']},
    run: (draft, args) => {
        for (const id of parts(draft, args.parts)) draft.document = deleteModelPart(draft.document, id);
        return {removed: args.parts.length};
    }
};

const moveCommand: ModelCommand = {
    id: 'model.movePart',
    workshop: 'model',
    summary: 'Set where a part stands, how it is turned and its size. Give only what changes. A negative size on an axis mirrors the part along it.',
    params: z.strictObject({
        part: z.string().describe('The part id'),
        position: vector("Metres in the work's frame, y up", true),
        rotation: vector('Degrees about X, Y and Z', true),
        scale: vector('Size factor on X, Y and Z (1 is the original size, negative mirrors that axis, 0 is refused)', true)
    }),
    example: {part: 'part:1', position: [0, 0, 1.5], rotation: [0, 90, 0], scale: [1, 1, 1]},
    run: (draft, args) => {
        part(draft, String(args.part));
        if (!args.position && !args.rotation && !args.scale) throw new CommandFailure('BAD_ARGS', 'Give position, rotation or scale');
        // A size of 0 on an axis collapses the part to a flat sheet or a point: its collider and its matrix cannot be used. Any other finite number
        // works in the game (Unity draws a part with an odd number of negative axes mirrored, with the faces turned the right way round).
        if ((args.scale as Vector | undefined)?.some(axis => axis === 0))
            throw new CommandFailure(
                'BAD_ARGS',
                'A size of 0 flattens the part to nothing; use a small number such as 0.001, or make the part invisible',
                'scale'
            );
        const position = args.position ? finite(args.position, 'position') : undefined,
            scale = args.scale ? finite(args.scale, 'scale') : undefined;
        const rotation = args.rotation ? rotationFromDegrees(finite(args.rotation, 'rotation')) : undefined;
        draft.document = updateModelPart(draft.document, String(args.part), row => ({
            ...row,
            transform: {...row.transform, ...(position ? {position} : {}), ...(rotation ? {rotation} : {}), ...(scale ? {scale} : {})}
        }));
        return null;
    }
};

const resetPoseCommand: ModelCommand = {
    id: 'model.resetPose',
    workshop: 'model',
    summary: "Put a part's position, rotation, size, or all three back to the start (origin, unturned, size 1).",
    params: z.strictObject({part: z.string().describe('The part id'), field: z.enum([...poseFields, 'all']).describe('What to put back')}),
    example: {part: 'part:1', field: 'rotation'},
    run: (draft, args) => {
        part(draft, String(args.part));
        const fields = args.field === 'all' ? poseFields : [args.field as (typeof poseFields)[number]];
        draft.document = updateModelPart(draft.document, String(args.part), row => ({
            ...row,
            transform: {...row.transform, ...(Object.fromEntries(fields.map(field => [field, structuredClone(identityPose[field])])) as Partial<Pose>)}
        }));
        return null;
    }
};

const alignCommand: ModelCommand = {
    id: 'model.align',
    workshop: 'model',
    summary:
        "Align a part to the origin or to another part: center puts it over the other's centre on the floor plane, floor sets its bottom level with the other's bottom (or the ground), rotation copies the other's rotation (or none).",
    params: z.strictObject({
        part: z.string().describe('The part id that moves'),
        to: z.string().describe('The other part id; empty for the origin'),
        how: z.enum(['center', 'floor', 'rotation']).describe('center, floor or rotation')
    }),
    example: {part: 'part:1', to: '', how: 'floor'},
    run: (draft, args, env) => {
        const id = String(args.part),
            to = String(args.to);
        part(draft, id);
        if (to === id) throw new CommandFailure('BAD_ARGS', 'A part cannot be aligned to itself', 'to');
        if (to) part(draft, to, 'to');
        editWork(draft, model => alignModelPart(model, id, args.how as AlignHow, env.box(id), to ? {id: to, box: env.box(to)} : null));
        return null;
    }
};

const setLookCommand: ModelCommand = {
    id: 'model.setLook',
    workshop: 'model',
    summary:
        'Change the surface of parts: colour, glow colour and brightness, invisible. Give only what changes. Colour channels above 1 make the part shine brighter.',
    params: z.strictObject({
        parts: z.array(z.string().describe('A part id')).min(1).describe('Part ids'),
        tint: vector('Colour as red, green, blue: 0 to 1, more than 1 for brighter', true, 0),
        glow: vector('Glow colour as red, green, blue, 0 to 1', true, 0),
        glowBrightness: z.number().min(0).describe('Glow brightness factor; 1 is normal').optional(),
        invisible: z.boolean().describe('true: the part is not drawn but still casts its shadow and still takes hits; false: shown').optional(),
        slot: z.number().int().min(0).max(63).describe('Only this material slot of the parts (from 0); leave out for the whole part').optional()
    }),
    example: {parts: ['part:1'], tint: [1, 0.2, 0.2]},
    run: (draft, args) => {
        const ids = parts(draft, args.parts);
        if (!args.tint && !args.glow && args.glowBrightness === undefined && args.invisible === undefined)
            throw new CommandFailure('BAD_ARGS', 'Give tint, glow, glowBrightness or invisible');
        for (const id of ids) {
            const whole = part(draft, id).appearance,
                look = args.slot === undefined ? whole : {...whole, ...whole?.slots?.find(row => row.index === args.slot)};
            const glow =
                args.glow || args.glowBrightness !== undefined
                    ? {
                          color: args.glow ? colour(args.glow, 'glow') : (look?.glow?.color ?? ([1, 1, 1] as Vector)),
                          brightness: args.glowBrightness ?? look?.glow?.brightness ?? 1
                      }
                    : undefined;
            draft.document = setModelPartsAppearance(
                draft.document,
                [id],
                {
                    ...(args.tint ? {tint: colour(args.tint, 'tint')} : {}),
                    ...(glow ? {glow} : {}),
                    ...(args.invisible !== undefined ? {invisible: args.invisible === true} : {})
                },
                slotOf(draft, id, args.slot)
            );
        }
        return null;
    }
};

const resetLookCommand: ModelCommand = {
    id: 'model.resetLook',
    workshop: 'model',
    summary: 'Put the colour, glow or invisible setting of parts back to the original surface.',
    params: z.strictObject({
        parts: z.array(z.string().describe('A part id')).min(1).describe('Part ids'),
        fields: z.array(z.enum(lookFields).describe('tint, glow or invisible')).min(1).max(3).describe('What to put back'),
        slot: z.number().int().min(0).max(63).describe('Only this material slot of the parts (from 0); leave out for the whole part').optional()
    }),
    example: {parts: ['part:1'], fields: ['tint', 'glow', 'invisible']},
    run: (draft, args) => {
        const ids = parts(draft, args.parts);
        for (const id of ids) slotOf(draft, id, args.slot);
        draft.document = setModelPartsAppearance(
            draft.document,
            ids,
            Object.fromEntries((args.fields as string[]).map(field => [field, null])) as Record<(typeof lookFields)[number], null>,
            args.slot as number | undefined
        );
        return null;
    }
};

const groupCommand: ModelCommand = {
    id: 'model.group',
    workshop: 'model',
    summary: 'Put parts into a new group, so they can be selected together and taken apart again with model.ungroup. Returns the group id.',
    params: z.strictObject({
        parts: z.array(z.string().describe('A part id')).min(1).describe('Part ids'),
        name: z.string().describe('The group name')
    }),
    example: {parts: ['part:1', 'part:2'], name: 'Roof'},
    run: (draft, args) => {
        const ids = parts(draft, args.parts),
            name = String(args.name).trim();
        if (!name) throw new CommandFailure('BAD_ARGS', 'name must not be empty', 'name');
        const grouped = groupComposedModel(draft.document, ids, name);
        draft.document = grouped.model;
        return {group: grouped.group};
    }
};

const ungroupCommand: ModelCommand = {
    id: 'model.ungroup',
    workshop: 'model',
    summary: 'Break up a group: its parts stay where they are as separate parts of the work.',
    params: z.strictObject({group: z.string().describe('The id of a group, from the overview read')}),
    example: {group: 'group:1'},
    run: (draft, args) => {
        if (!(draft.document.groups ?? []).some(group => group.id === args.group))
            throw new CommandFailure('NOT_FOUND', 'No group has this id; read the overview for the groups', 'group');
        editWork(draft, model => ungroupComposedModel(model, String(args.group)));
        return null;
    }
};

export const modelCommands = createCommandRegistry<ModelCommandDraft, ModelCommandEnv>([
    renameCommand,
    addPartCommand,
    addWorkCommand,
    duplicateCommand,
    removeCommand,
    moveCommand,
    resetPoseCommand,
    alignCommand,
    setLookCommand,
    resetLookCommand,
    groupCommand,
    ungroupCommand
]);
