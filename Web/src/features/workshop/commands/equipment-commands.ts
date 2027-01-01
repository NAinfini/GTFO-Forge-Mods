import {z} from 'zod';
// 装备工坊的页面命令：作者在检查器里能改的数值与外观，聊天助手调同一组命令。数值走 equipment-fields.ts 的字段表
// （和检查器各行同一组领域函数与显示单位）；外观（部件、位置朝向、表面、模型附件）与检查器、视口用同样的写法。
import {CommandFailure, createCommandRegistry} from '../../../forge/lib/page-commands.ts';
import {itemAppearanceComponent} from '../../../forge/equipment/consumable-data.ts';
import {flashlightLightDefault, withFlashlightMount} from '../../../forge/equipment/flashlight-mount.ts';
import {
    gearPartComponentName,
    gearPartTransformFor,
    normalizedEulerDegrees,
    gearPartChildrenFlat,
    gearPartChildrenFromFlat,
    readGearPartTransform,
    withGearPartTransform,
    type GearPartChildArgs,
    type GearPartVector
} from '../../../forge/equipment/gear-part-transforms.ts';
import {
    createState,
    equipmentType,
    equipmentTypeAllowed,
    extraIdOf,
    isConsumableProject,
    templateSlots,
    type EquipmentProject
} from '../../../forge/equipment/workshop-data.ts';
import {wholeGunAttachment, type WholeGun} from '../../../forge/equipment/whole-gun.ts';
import type {GunVector} from '../../../forge/equipment/gun-hold.ts';
import {changeEquipmentType, equipmentDomain, equipmentNameSchema} from '../../../forge/equipment/equipment-authoring.ts';
import {attachBehavior, behaviorDocument, emptyBehaviorLibrary, removeBehavior, replaceBehaviorDocument} from '../../../forge/behavior-library.ts';
import {behaviorHostMisfit, behaviorHostMisfitParams, behaviorHostMisfitText, type GraphDocument} from '../../../forge/graph-document.ts';
import {weaponProfileChecks} from '../../../forge/equipment/weapon-profiles.ts';
import {identityModelTransform, type ModelPartAppearance} from '../../../forge/composed-model.ts';
import type {ModelAttachmentSource} from '../../../forge/model-assembly.ts';
import {modelSourcePlacementReason} from '../../../shared/editor/model-source-availability.ts';
import {resolveModelSource} from '../../../shared/editor/model-source-picker.tsx';
import {rotationFromDegrees} from '../../model-workshop/model-workshop-editing.ts';
import {keepMagazine, templateOf, weaponChanges} from '../weapon-editing.ts';
import {poseDefaults, partFor, visualParts} from '../workshop-parts.tsx';
import {withExtraPart} from '../workshop-extras.tsx';
import {addWeaponModelAttachment, withReplacedPart, withWeaponModelAttachment} from '../workshop-model-attachments.tsx';
import {withGearSurface} from '../workshop-surfaces.ts';
import {addWeaponProfile, weaponProfilesFull, withProfiles} from '../workshop-profiles.tsx';
import {weaponPropertyProfileLimit} from '../../../forge/weapon/weapon-property-profiles.ts';
import {deepCopyForgeJson, errorMessage, jsonEqual} from '../../../forge/json.ts';
import {behaviorSources} from '../../logic/behavior-source.ts';
import type {BehaviorSource} from '../../logic/behavior-sources.ts';
import type {WorkshopSlot, WorkshopState} from '../workshop-types.ts';
import {
    editItem,
    fieldNotFound,
    objectNotFound,
    type EquipmentCommand,
    type EquipmentCommandDraft,
    type EquipmentCommandEnv
} from './equipment-command-context.ts';
import {equipmentFields, type EquipmentField, type EquipmentFieldKind} from './equipment-fields.ts';

const vector = (description: string, min?: number) =>
    z
        .array((min === undefined ? z.number() : z.number().min(min)).describe('x, y or z'))
        .min(3)
        .max(3)
        .describe(description)
        .optional();
const fieldParam = z.string().describe('Setting id from equipment_fields, e.g. stat:Damage');
const targetHelp =
    "whole (the whole item, surface only), a slot key such as sight or mag, extra:<id>, a model id such as model:..., item (a consumable's body) or flashlight (the light of a flashlight)";

function weaponOf(draft: EquipmentCommandDraft, path: string): WorkshopState {
    if (isConsumableProject(draft.document))
        throw new CommandFailure('INVALID', 'Consumables have no weapon parts; only item and models can be changed here', path);
    return draft.document;
}
function slotOf(env: EquipmentCommandEnv, state: WorkshopState, key: string, path: string): WorkshopSlot {
    const template = templateOf(env.catalog, state);
    const slot = template && templateSlots(env.catalog, template).find(row => row.key === key);
    if (!slot) throw objectNotFound(path);
    return slot;
}
const fields = (env: EquipmentCommandEnv, state: EquipmentProject) => equipmentFields(env.catalog, current => env.original(current), state);
function field(env: EquipmentCommandEnv, draft: EquipmentCommandDraft, id: unknown, kind?: EquipmentFieldKind): EquipmentField {
    const found = fields(env, draft.document).find(row => row.id === id);
    if (!found) throw fieldNotFound();
    if (kind && found.kind !== kind) throw new CommandFailure('BAD_ARGS', `This setting is a ${found.kind}; use the matching command`, 'field');
    if (found.locked) throw new CommandFailure('INVALID', found.locked, 'field');
    return found;
}
const setter = (id: string, kind: EquipmentFieldKind, param: string, spec: z.ZodType, summary: string, example: Record<string, unknown>): EquipmentCommand => ({
    id,
    workshop: 'equipment',
    summary,
    params: z.strictObject({field: fieldParam, [param]: spec}),
    example,
    run: (draft, args, env) => {
        const target = field(env, draft, args.field, kind);
        editItem(draft, () => target.set(args[param]));
        return null;
    }
});

const renameCommand: EquipmentCommand = {
    id: 'equipment.rename',
    workshop: 'equipment',
    summary: 'Rename the item. The name is what players see in the game. An empty name is kept while typing; the item then shows a problem until it has one.',
    params: z.strictObject({name: z.string().describe('New name')}),
    example: {name: 'Heavy Burst Rifle'},
    run: (draft, args) => {
        const name = String(args.name);
        if (name && !equipmentNameSchema.safeParse(name).success)
            throw new CommandFailure('BAD_ARGS', 'A name has no control characters and is not only spaces', 'name');
        draft.document = {...draft.document, name};
        return null;
    }
};

const setBlockIdCommand: EquipmentCommand = {
    id: 'equipment.setBlockId',
    workshop: 'equipment',
    summary: "Set the item's number in the game's data tables. Leave id out to clear it while typing; the item then shows a problem until it has one.",
    params: z.strictObject({id: z.number().int().min(1).describe('A whole number from 1').optional()}),
    example: {id: 9001},
    run: (draft, args) => {
        const {blockId: _cleared, ...rest} = draft.document;
        draft.document = (args.id === undefined ? rest : {...rest, blockId: args.id as number}) as typeof draft.document;
        return null;
    }
};

const setNumber = setter(
    'equipment.setNumber',
    'number',
    'value',
    z
        .number()
        .describe(
            'The number in the unit equipment_fields gives (magazine size and reload time as in the game, animation times in seconds, angles in degrees). Its range there says whether it must be whole, the least and most it takes, and what the vanilla items use'
        ),
    'Change a number setting (damage, fire rate, magazine, reload, spread, sway, melee timing, tool values, recoil, gunfire noise, pickup amount...). Values outside the vanilla range are allowed.',
    {field: 'stat:Damage', value: 4}
);
const setSwitch = setter('equipment.setSwitch', 'switch', 'on', z.boolean().describe('On or off'), 'Turn an on/off setting on or off.', {
    field: 'flashlight:hideShell',
    on: true
});
const setChoice = setter(
    'equipment.setChoice',
    'choice',
    'option',
    z.string().describe('An option value of that setting from equipment_fields (equipment_options lists them all)'),
    'Pick one option of a choice setting (fire mode, ammo type, crosshair, melee swing style, borrowed sound or muzzle flash, equipment slot...).',
    {field: 'equipmentType', option: 'special'}
);
const setText = setter(
    'equipment.setText',
    'text',
    'text',
    z.string().describe('The text'),
    'Change a text setting, such as the description shown in the game or the terminal short name.',
    {field: 'description', text: 'Fires three heavy rounds per pull.'}
);
const setSounds = setter(
    'equipment.setSounds',
    'sounds',
    'sounds',
    z
        .array(z.string().describe('An event name'))
        .describe('Wwise sound event names from equipment_sounds; one for single sound settings, an empty list for silence'),
    'Change which game sounds a sound setting plays (firing, reload, equip, aim, melee swings...).',
    {field: 'native:WeaponAudio:eventReload', sounds: ['PLAY_RELOAD_RIFLE']}
);
setSounds.prepare = async (args, env) => {
    const names = await env.soundNames();
    const unknown = (args.sounds as string[]).find(name => !names.has(name));
    if (unknown) throw new CommandFailure('NOT_FOUND', 'Unknown sound event ' + unknown + '; search equipment_sounds', 'sounds');
    return undefined;
};
const setColor = setter(
    'equipment.setColor',
    'color',
    'color',
    z.string().describe('#RRGGBB, or #RRGGBBAA with opacity'),
    "Change a colour setting, such as the flashlight colour or a tool's laser colour.",
    {field: 'native:FlashlightSettings:color', color: '#FF8800'}
);

/** Whether this weapon has the thing a part:, pose: or surface: id names. */
function weaponHas(env: EquipmentCommandEnv, state: WorkshopState, target: string): boolean {
    if (target === 'item') return true;
    const extra = extraIdOf(target),
        template = templateOf(env.catalog, state);
    if (extra) return !!state.extraParts?.some(row => row.id === extra);
    return !!(template && templateSlots(env.catalog, template).some(row => row.key === target));
}
/** Puts back one thing: a setting, a change listed in equipment_read changes (part:, pose:, surface:, borrow:flashlight, fireNoise...), or everything. */
function resetOne(env: EquipmentCommandEnv, state: EquipmentProject, id: string): EquipmentProject {
    const own = fields(env, state).find(row => row.id === id);
    if (own) return own.reset();
    const model = /^(?:pose|surface):(model:.*)$/.exec(id)?.[1];
    if (model && !state.modelAttachments?.some(row => row.id === model)) throw objectNotFound('fields');
    if (isConsumableProject(state)) {
        if (id === 'all') {
            const {amount: _amount, terminalItemShortName: _name, toolFields: _tools, modelAttachments: _models, ...rest} = state;
            return withGearPartTransform(rest, itemAppearanceComponent, null) as EquipmentProject;
        }
        if (id === 'pose:item') return withGearPartTransform(state, itemAppearanceComponent, null) as EquipmentProject;
        if (id.startsWith('pose:model:'))
            return withWeaponModelAttachment(state, id.slice(5), value => ({...value, transform: structuredClone(identityModelTransform)}));
        if (id.startsWith('surface:model:')) return withWeaponModelAttachment(state, id.slice(8), ({appearance: _old, ...value}) => value);
        throw fieldNotFound('fields');
    }
    if (id === 'pose:flashlight') return withFlashlightMount(state, {...state.flashlightMount, light: undefined}) as WorkshopState;
    if (id.startsWith('pose:extra:')) {
        const extra = extraIdOf(id.slice(5));
        if (!state.extraParts?.some(row => row.id === extra)) throw objectNotFound('fields');
        const defaults = poseDefaults();
        return withExtraPart(state, extra!, row => ({
            ...row,
            localPosition: [...defaults.localPosition],
            localEulerAngles: [...defaults.localEulerAngles],
            localScale: [...defaults.localScale]
        }));
    }
    if (id.startsWith('pose:model:'))
        return withWeaponModelAttachment(state, id.slice(5), value => ({...value, transform: structuredClone(identityModelTransform)}));
    if (id.startsWith('surface:model:')) return withWeaponModelAttachment(state, id.slice(8), ({appearance: _old, ...value}) => value);
    const changes = weaponChanges(env.catalog, state, env.original(state));
    const matched = id === 'all' ? changes : changes.filter(change => change.target.field === id || change.id === id);
    if (!matched.length) {
        if (id === 'all' || id === 'surface') return state;
        const target = /^(?:part|pose|surface):(.*)$/.exec(id)?.[1];
        if (target === undefined) throw fieldNotFound('fields');
        // The thing is there and still as it was; anything else names nothing on this item.
        if (!weaponHas(env, state, target)) throw objectNotFound('fields');
        return state;
    }
    return matched.reduce((next, change) => change.reset(next), state);
}
const resetCommand: EquipmentCommand = {
    id: 'equipment.reset',
    workshop: 'equipment',
    summary:
        'Put things back to the original weapon or item: setting ids from equipment_fields; part:<slot>, pose:<target>, surface:<target> or surface (whole item) for appearance; borrow:flashlight; or all for everything.',
    params: z.strictObject({
        fields: z.array(z.string().describe('A setting id, part:, pose:, surface: id, or all')).min(1).describe('What to put back')
    }),
    example: {fields: ['stat:Damage', 'pose:sight']},
    run: (draft, args, env) => {
        for (const id of args.fields as string[]) editItem(draft, state => resetOne(env, state, id));
        return null;
    }
};

const setPartCommand: EquipmentCommand = {
    id: 'equipment.setPart',
    workshop: 'equipment',
    summary:
        'Swap the part in a slot (sight, magazine, stock, barrel...) or of an added part for another one of the same slot, or leave a slot empty. Parts change the look and some values (a magazine keeps the capacity players see).',
    params: z.strictObject({
        target: z.string().describe('A slot key such as sight, or extra:<id>'),
        part: z
            .string()
            .describe('Part key from equipment_parts, or none for an empty slot (slots only; an added part is taken off with equipment_removeObjects)')
    }),
    example: {target: 'sight', part: 'sight_3'},
    run: (draft, args, env) => {
        const state = weaponOf(draft, 'target'),
            target = String(args.target),
            extra = extraIdOf(target);
        const current = extra ? state.extraParts?.find(row => row.id === extra) : undefined;
        if (extra && !current) throw objectNotFound();
        const slotKey = current ? partFor(env.catalog, current.part)?.slot : target;
        const slot = slotOf(env, state, slotKey ?? '', 'target');
        const none = args.part === 'none';
        if (none && current) throw new CommandFailure('BAD_ARGS', 'An added part cannot be empty; take it off with equipment_removeObjects', 'part');
        if (!none && !visualParts(env.catalog, slot).some(part => part.key === args.part))
            throw new CommandFailure('NOT_FOUND', 'That part does not fit this slot; equipment_parts lists the ones that do', 'part');
        const part = String(args.part);
        editItem(draft, () =>
            current
                ? withExtraPart(state, current.id, row => ({...row, part}))
                : keepMagazine(env.catalog, state, {...state, parts: {...state.parts, [slot.key]: none ? null : part}})
        );
        return {target};
    }
};

const setPoseCommand: EquipmentCommand = {
    id: 'equipment.setPose',
    workshop: 'equipment',
    summary:
        "Move, turn, resize or hide a part, an added model, a consumable's body or a flashlight's light. Give only what changes. A slot part can also pose or hide pieces inside its own model (children).",
    params: z.strictObject({
        target: z.string().describe('What to move: ' + targetHelp.replace('whole (the whole item, surface only), ', '')),
        position: vector('Position in metres, relative to where the part normally sits for slots'),
        rotation: vector('Rotation in degrees about X, Y and Z'),
        scale: vector('Scale per axis; 1 is the original size, a negative number mirrors that axis, 0 is refused'),
        visible: z.boolean().describe("Show (true) or hide (false) a slot's part").optional(),
        children: z
            .array(
                z.strictObject({
                    path: z
                        .string()
                        .describe('The piece inside the part, from the part model root: names joined by /, as equipment_pieces lists them (at most 8 names)'),
                    position: vector('Position in metres'),
                    rotation: vector('Rotation in degrees about X, Y and Z'),
                    scale: vector('Scale per axis; 0 is refused'),
                    visible: z.boolean().describe('Show (true) or hide (false) this piece').optional()
                })
            )
            .describe(
                'Slot parts only. The pieces of the part that have their own pose or are hidden; it replaces the whole list, so give every piece that should stay, and an empty list puts all pieces back'
            )
            .optional()
    }),
    example: {target: 'sight', position: [0, 0.01, 0]},
    run: (draft, args, env) => {
        const target = String(args.target),
            position = args.position as GearPartVector | undefined,
            rotation = (args.rotation as GearPartVector | undefined)?.map(normalizedEulerDegrees) as GearPartVector | undefined,
            scale = args.scale as GearPartVector | undefined;
        if (!position && !rotation && !scale && args.visible === undefined && args.children === undefined)
            throw new CommandFailure('BAD_ARGS', 'Give position, rotation, scale, visible or children');
        if (scale?.some(axis => axis === 0))
            throw new CommandFailure('BAD_ARGS', 'A size of 0 flattens the part to nothing; use a small number, or hide it', 'scale');
        const noVisible = (what: string) => {
            if (args.visible !== undefined) throw new CommandFailure('BAD_ARGS', what + ' cannot be hidden; remove it instead', 'visible');
        };
        const noChildren = (what: string) => {
            if (args.children !== undefined)
                throw new CommandFailure('BAD_ARGS', what + ' has no pieces inside it to pose; children is for a slot part', 'children');
        };
        const state = draft.document;
        if (target.startsWith('model:')) {
            noVisible('A model');
            noChildren('A model');
            if (!state.modelAttachments?.some(row => row.id === target)) throw objectNotFound();
            editItem(draft, () =>
                withWeaponModelAttachment(state, target, value => ({
                    ...value,
                    transform: {
                        ...value.transform,
                        ...(position ? {position} : {}),
                        ...(rotation ? {rotation: rotationFromDegrees(rotation)} : {}),
                        ...(scale ? {scale} : {})
                    }
                }))
            );
            return {target};
        }
        if (target === 'item') {
            if (!isConsumableProject(state)) throw objectNotFound();
            noVisible('The item');
            noChildren('The item');
            const pose = gearPartTransformFor(state, itemAppearanceComponent) ?? {};
            editItem(
                draft,
                () =>
                    withGearPartTransform(state, itemAppearanceComponent, {
                        ...pose,
                        ...(position ? {localPosition: position} : {}),
                        ...(rotation ? {localEulerAngles: rotation} : {}),
                        ...(scale ? {localScale: scale} : {})
                    }) as EquipmentProject
            );
            return {target};
        }
        const weapon = weaponOf(draft, 'target');
        if (target === 'flashlight') {
            noVisible('The light');
            noChildren('The light');
            if (scale) throw new CommandFailure('BAD_ARGS', 'A light has no size', 'scale');
            const mount = weapon.flashlightMount ?? {},
                light = mount.light ?? flashlightLightDefault;
            editItem(
                draft,
                () =>
                    withFlashlightMount(weapon, {
                        ...mount,
                        light: {position: position ?? light.position, rotation: rotation ?? light.rotation}
                    }) as WorkshopState
            );
            return {target};
        }
        const extra = extraIdOf(target);
        if (extra) {
            noVisible('An added part');
            noChildren('An added part');
            if (!weapon.extraParts?.some(row => row.id === extra)) throw objectNotFound();
            editItem(draft, () =>
                keepMagazine(
                    env.catalog,
                    weapon,
                    withExtraPart(weapon, extra, row => ({
                        ...row,
                        ...(position ? {localPosition: position} : {}),
                        ...(rotation ? {localEulerAngles: rotation} : {}),
                        ...(scale ? {localScale: scale} : {})
                    }))
                )
            );
            return {target};
        }
        const slot = slotOf(env, weapon, target, 'target');
        if (!partFor(env.catalog, weapon.parts[slot.key])) throw new CommandFailure('INVALID', 'This slot is empty; there is nothing to move', 'target');
        const {transform} = readGearPartTransform(gearPartTransformFor(weapon, slot.component) ?? {}, String(slot.component));
        const defaults = poseDefaults();
        const {children: current, ...own} = transform;
        // The pieces are written as full paths; the same list in another nesting keeps the stored one.
        let children = current;
        if (args.children !== undefined) {
            let given;
            try {
                given = gearPartChildrenFromFlat(args.children as GearPartChildArgs[]);
            } catch (error) {
                throw new CommandFailure('BAD_ARGS', errorMessage(error), 'children');
            }
            if (given.some(piece => piece.localScale?.some(axis => axis === 0)))
                throw new CommandFailure('BAD_ARGS', 'A size of 0 flattens the piece to nothing; use a small number, or hide it', 'children');
            children = jsonEqual(gearPartChildrenFlat(current), gearPartChildrenFlat(given)) ? current : given;
        }
        const next = {
            ...own,
            localPosition: position ?? transform.localPosition ?? [...defaults.localPosition],
            localEulerAngles: rotation ?? transform.localEulerAngles ?? [...defaults.localEulerAngles],
            localScale: scale ?? transform.localScale ?? [...defaults.localScale],
            ...(args.visible !== undefined ? {enabled: args.visible as boolean} : {}),
            ...(children?.length ? {children} : {})
        };
        editItem(draft, () => keepMagazine(env.catalog, weapon, withGearPartTransform(weapon, slot.component, next)));
        return {target};
    }
};

/** The look written over a part's own: given fields replace, the rest stay (with `replace`, the rest go back to the part's own); nothing left is no look. */
function mergedLook(current: ModelPartAppearance | undefined, args: Record<string, unknown>): ModelPartAppearance | undefined {
    if (args.replace === true) current = undefined;
    const tint = args.tint as [number, number, number] | undefined,
        glow = args.glow as [number, number, number] | undefined;
    const glowLook =
        glow || args.glowBrightness !== undefined
            ? {color: glow ?? current?.glow?.color ?? [1, 1, 1], brightness: (args.glowBrightness as number | undefined) ?? current?.glow?.brightness ?? 1}
            : undefined;
    const look = {
        ...current,
        ...(tint ? {tint} : {}),
        ...(glowLook ? {glow: glowLook} : {}),
        ...(args.invisible !== undefined ? {invisible: args.invisible === true} : {})
    };
    return Object.keys(look).length ? look : undefined;
}
const setLookCommand: EquipmentCommand = {
    id: 'equipment.setLook',
    workshop: 'equipment',
    summary:
        "Change the surface: colour, glow colour and brightness, invisible. Give only what changes, or replace: true to drop what is left out (replace alone puts back the part's own surface). The whole item's look applies under each part's own. Colour channels above 1 shine brighter.",
    params: z.strictObject({
        targets: z
            .array(z.string().describe('A target'))
            .min(1)
            .describe('What to colour: ' + targetHelp.replace(", item (a consumable's body) or flashlight (the light of a flashlight)", '')),
        tint: vector('Colour as red, green, blue: 0 to 1, more than 1 for brighter', 0),
        glow: vector('Glow colour as red, green, blue, 0 to 1', 0),
        glowBrightness: z.number().min(0).describe('Glow brightness factor; 1 is normal').optional(),
        invisible: z.boolean().describe('true: not drawn but still casts its shadow and still takes hits; false: shown').optional(),
        replace: z.boolean().describe("Fields left out go back to the part's own instead of staying").optional()
    }),
    example: {targets: ['whole'], tint: [0.8, 0.1, 0.1]},
    run: (draft, args, env) => {
        if (!args.tint && !args.glow && args.glowBrightness === undefined && args.invisible === undefined && args.replace !== true)
            throw new CommandFailure('BAD_ARGS', 'Give tint, glow, glowBrightness, invisible or replace');
        for (const target of args.targets as string[]) {
            const state = draft.document;
            if (target.startsWith('model:')) {
                if (!state.modelAttachments?.some(row => row.id === target)) throw objectNotFound('targets');
                editItem(draft, () =>
                    withWeaponModelAttachment(state, target, ({appearance, ...value}) => {
                        const look = mergedLook(appearance, args);
                        return look ? {...value, appearance: look} : value;
                    })
                );
                continue;
            }
            const weapon = weaponOf(draft, 'targets');
            if (target === 'whole') {
                editItem(draft, () => withGearSurface(weapon, null, mergedLook(weapon.surfaces?.whole, args)));
                continue;
            }
            const extra = extraIdOf(target);
            if (extra ? !weapon.extraParts?.some(row => row.id === extra) : !partFor(env.catalog, weapon.parts[slotOf(env, weapon, target, 'targets').key]))
                throw objectNotFound('targets');
            editItem(draft, () => withGearSurface(weapon, target, mergedLook(weapon.surfaces?.parts?.[target], args)));
        }
        return null;
    }
};

const addModelCommand: EquipmentCommand = {
    id: 'equipment.addModel',
    workshop: 'equipment',
    summary:
        "Attach a model from the model library (a vanilla model id) or one of the player's saved models (work:<id>) to the item. It starts at the item's root; move it with equipment_setPose and hang it on a part with equipment_setHost.",
    params: z.strictObject({
        source: z.string().describe('Needed: a model id from equipment_models, or work:<id> for a saved model').optional(),
        picked: z.record(z.string(), z.unknown()).describe("The model the page's model picker chose, instead of source").optional()
    }),
    example: {source: 'work:model:1234'},
    prepare: async (args, env) => {
        if (args.picked === undefined && !args.source)
            throw new CommandFailure('BAD_ARGS', 'Give source: a model id from equipment_models, or work:<id> for a saved model', 'source');
        const library = await env.library();
        if (args.picked !== undefined) {
            const reason = modelSourcePlacementReason(args.picked as ModelAttachmentSource, library);
            if (reason) throw new CommandFailure('INVALID', reason, 'picked');
            return args.picked as ModelAttachmentSource;
        }
        return resolveModelSource(
            String(args.source),
            library,
            async key => (await env.works()).find(model => model.reference.id === key),
            'search equipment_models'
        );
    },
    run: (draft, _args, _env, source: ModelAttachmentSource) => {
        const id = 'model:' + crypto.randomUUID();
        editItem(draft, state => addWeaponModelAttachment(state, source, id));
        return {object: id};
    }
};

const setHostCommand: EquipmentCommand = {
    id: 'equipment.setHost',
    workshop: 'equipment',
    summary:
        "Hang an added model or added part on one of the item's parts so it follows that part, or back on the item's root. A model can also follow one piece inside that part (childPath).",
    params: z.strictObject({
        object: z.string().describe('model:<id> or extra:<id>'),
        host: z.string().describe('root, or the slot key of an installed part such as receiver'),
        childPath: z
            .array(z.string().describe('A child name'))
            .max(32)
            .describe("Names from the part's root down to the piece a model follows; leave out for the part itself")
            .optional(),
        childIndices: z
            .array(z.number().int().min(0).describe('A sibling index'))
            .max(32)
            .describe('Sibling index at each step of childPath, for children that share a name')
            .optional()
    }),
    example: {object: 'model:1', host: 'receiver'},
    run: (draft, args, env) => {
        const object = String(args.object),
            host = String(args.host),
            state = draft.document;
        const slot = host === 'root' ? null : slotOf(env, weaponOf(draft, 'host'), host, 'host');
        if (slot) {
            const installed = partFor(env.catalog, (state as WorkshopState).parts[slot.key]);
            if (!installed || installed.empty) throw new CommandFailure('INVALID', 'That slot is empty', 'host');
        }
        if (object.startsWith('model:')) {
            if (!state.modelAttachments?.some(row => row.id === object)) throw objectNotFound('object');
            const childPath = (args.childPath as string[] | undefined) ?? [],
                childIndices = args.childIndices as number[] | undefined;
            if (childIndices && childIndices.length !== childPath.length)
                throw new CommandFailure('BAD_ARGS', 'childIndices has one index per childPath step', 'childIndices');
            editItem(draft, () =>
                withWeaponModelAttachment(state, object, value => ({
                    ...value,
                    host: {
                        kind: 'weapon',
                        part: slot ? gearPartComponentName(slot.component) : 'BaseItem',
                        childPath: [...childPath],
                        ...(childIndices ? {childIndices: [...childIndices]} : {})
                    }
                }))
            );
            return null;
        }
        const weapon = weaponOf(draft, 'object'),
            extra = extraIdOf(object);
        if (!extra || !weapon.extraParts?.some(row => row.id === extra)) throw objectNotFound('object');
        if (args.childPath !== undefined || args.childIndices !== undefined)
            throw new CommandFailure('BAD_ARGS', 'An added part hangs on a whole part', 'childPath');
        editItem(draft, () =>
            keepMagazine(
                env.catalog,
                weapon,
                withExtraPart(weapon, extra, row => ({...row, parent: slot ? slot.component : null}))
            )
        );
        return null;
    }
};

const setTemplateCommand: EquipmentCommand = {
    id: 'equipment.setTemplate',
    workshop: 'equipment',
    summary:
        "Start the weapon over from another vanilla weapon or tool: its parts and values become that one's. The name, description, behaviours, shooting presets, attached models, whole-item surface and publishing details stay.",
    params: z.strictObject({template: z.number().int().describe('Id of the vanilla weapon or tool to start from, from equipment_read section templates')}),
    example: {template: 5},
    run: (draft, args, env) => {
        const current = weaponOf(draft, 'template'),
            target = env.catalog.templates.find(row => row.id === args.template);
        if (!target) throw new CommandFailure('NOT_FOUND', 'No such weapon or tool to start from', 'template');
        if (target.id === current.templateId) return null;
        const next: WorkshopState = {
            ...createState(env.catalog, target.id),
            name: current.name,
            blockId: current.blockId,
            ...(current.description !== undefined ? {description: current.description} : {}),
            ...(current.behaviors !== undefined ? {behaviors: current.behaviors} : {}),
            ...(current.propertyProfiles !== undefined ? {propertyProfiles: current.propertyProfiles} : {}),
            ...(current.modelAttachments !== undefined ? {modelAttachments: current.modelAttachments} : {}),
            ...(current.wholeGun !== undefined ? {wholeGun: current.wholeGun} : {}),
            ...(current.handShapes !== undefined ? {handShapes: current.handShapes} : {}),
            ...(current.partPoints !== undefined ? {partPoints: current.partPoints} : {}),
            ...(current.gunFollowers !== undefined ? {gunFollowers: current.gunFollowers} : {}),
            ...(current.surfaces?.whole !== undefined ? {surfaces: {whole: current.surfaces.whole}} : {}),
            ...(current.origin !== undefined ? {origin: current.origin} : {})
        };
        if (target.kind !== 'weapon' && next.propertyProfiles !== undefined) {
            const incompatible = weaponProfileChecks(env.catalog, target, next.propertyProfiles).errors[0];
            if (incompatible) throw new CommandFailure('INVALID', incompatible, 'template');
        }
        if (target.kind !== 'weapon' && wholeGunAttachment(next.modelAttachments ?? []))
            throw new CommandFailure(
                'INVALID',
                'Only a shooting weapon can have a model standing in for the whole gun. Remove the whole-gun model (equipment_setReplaces with part none) first, or pick a weapon template.',
                'template'
            );
        const classification = equipmentType(current).key;
        editItem(draft, () => changeEquipmentType(next, equipmentTypeAllowed(target, classification) ? classification : next.equipmentType));
        return null;
    }
};

const setReplacesCommand: EquipmentCommand = {
    id: 'equipment.setReplaces',
    workshop: 'equipment',
    summary:
        'Let an attached model stand in for one vanilla part of the gun (that part is no longer drawn; the model hangs on it and keeps its position, angle and size), or for the whole gun (root: the vanilla parts and other models are hidden and both hands hold the model, see equipment_setWholeGun). A part is replaced by one model at most; none stops replacing.',
    params: z.strictObject({
        object: z.string().describe('model:<id>'),
        part: z.string().describe('root for the whole gun, the slot key of an installed part such as front or mag, or none')
    }),
    example: {object: 'model:1', part: 'mag'},
    run: (draft, args, env) => {
        const object = String(args.object),
            part = String(args.part),
            state = weaponOf(draft, 'object');
        if (!state.modelAttachments?.some(row => row.id === object)) throw objectNotFound('object');
        const slot = part === 'root' || part === 'none' ? null : slotOf(env, state, part, 'part');
        if (slot) {
            const installed = partFor(env.catalog, state.parts[slot.key]);
            if (!installed || installed.empty) throw new CommandFailure('INVALID', 'That slot is empty', 'part');
        }
        editItem(draft, () => withReplacedPart(state, object, part === 'none' ? null : slot ? gearPartComponentName(slot.component) : 'BaseItem'));
        return null;
    }
};

const setWholeGunCommand: EquipmentCommand = {
    id: 'equipment.setWholeGun',
    workshop: 'equipment',
    summary:
        "Fine-tune the hands on the model that replaces the whole gun (equipment_setReplaces with part root) and set its own muzzle, sight, shell and flashlight points, in the model's own coordinates, metres. Give only what changes; what is left out stays, and with replace it is dropped: a point goes back to the vanilla gun's, a hand to the model's own RightHand or LeftHand socket. equipment_read parts shows the points now.",
    params: z.strictObject({
        muzzle: vector('Where bullets leave the model'),
        sight: vector('The point that sits at the screen centre when aiming'),
        shellEject: vector('Where shells leave the model'),
        flashlight: vector('Where the flashlight sits on the model'),
        rightOffset: vector("Moves the right hand's touch point along the hand, metres"),
        leftOffset: vector("Moves the left hand's touch point along the hand, metres"),
        rightAngle: z.number().describe('Turns the right hand about the barrel, degrees').optional(),
        leftAngle: z.number().describe('Turns the left hand about the barrel, degrees').optional(),
        replace: z.boolean().describe('Points and hands left out are dropped instead of staying; alone it drops them all').optional()
    }),
    example: {rightOffset: [0, 0.01, 0], rightAngle: 3},
    run: (draft, args) => {
        const state = weaponOf(draft, 'muzzle');
        if (!wholeGunAttachment(state.modelAttachments ?? []))
            throw new CommandFailure('INVALID', 'No model replaces the whole gun; use equipment_setReplaces with part root first');
        if (!Object.keys(args).length) throw new CommandFailure('BAD_ARGS', 'Give a point, a hand offset or angle, or replace');
        const kept: WholeGun = (args.replace === true ? undefined : state.wholeGun) ?? {};
        const given = (key: string) => (args[key] === undefined ? undefined : ([...(args[key] as number[])] as GunVector));
        const point = (key: 'muzzle' | 'sight' | 'shellEject' | 'flashlight') => given(key) ?? kept[key];
        const hand = (side: 'right' | 'left') => {
            const offset = given(side + 'Offset') ?? kept.adjust?.[side]?.offset,
                angle = (args[side + 'Angle'] as number | undefined) ?? kept.adjust?.[side]?.angle;
            return offset?.some(Boolean) || angle ? {...(offset?.some(Boolean) ? {offset} : {}), ...(angle ? {angle} : {})} : undefined;
        };
        const right = hand('right'),
            left = hand('left'),
            muzzle = point('muzzle'),
            sight = point('sight'),
            shellEject = point('shellEject'),
            flashlight = point('flashlight');
        const wholeGun: WholeGun = {
            ...(muzzle ? {muzzle} : {}),
            ...(sight ? {sight} : {}),
            ...(shellEject ? {shellEject} : {}),
            ...(flashlight ? {flashlight} : {}),
            ...(right || left ? {adjust: {...(right ? {right} : {}), ...(left ? {left} : {})}} : {})
        };
        editItem(draft, () => ({...state, wholeGun}));
        return null;
    }
};

const setPartPointsCommand: EquipmentCommand = {
    id: 'equipment.setPartPoints',
    workshop: 'equipment',
    summary:
        "Say where the muzzle, the left hand and the sight are on the model that replaces one vanilla part (equipment_setReplaces with a part, such as a barrel on front), in the model's own coordinates, metres. Give only what changes; a point left out stays, and with replace it goes back to where the vanilla gun has it. One model of a gun can carry these points: naming another one moves them to it, starting empty. equipment_read parts shows the points now.",
    params: z.strictObject({
        object: z.string().describe('model:<id>'),
        muzzle: vector('Where bullets leave the model'),
        leftHand: vector('Where the left palm touches the model'),
        sight: vector('The point that sits at the screen centre when aiming'),
        replace: z.boolean().describe('Points left out go back to the vanilla gun instead of staying; alone it clears them all').optional()
    }),
    example: {object: 'model:1', muzzle: [0, 0, 0.32]},
    run: (draft, args) => {
        const object = String(args.object),
            state = weaponOf(draft, 'object'),
            row = state.modelAttachments?.find(item => item.id === object);
        if (!row) throw objectNotFound('object');
        if (row.replaces === undefined || row.replaces === 'BaseItem')
            throw new CommandFailure('INVALID', 'That model replaces no single part; use equipment_setReplaces with a part first', 'object');
        if (!args.muzzle && !args.leftHand && !args.sight && args.replace !== true)
            throw new CommandFailure('BAD_ARGS', 'Give muzzle, leftHand, sight or replace');
        const kept = args.replace !== true && state.partPoints?.attachment === object ? state.partPoints : undefined;
        const point = (key: 'muzzle' | 'leftHand' | 'sight') => (args[key] === undefined ? kept?.[key] : ([...(args[key] as number[])] as GunVector));
        const muzzle = point('muzzle'),
            leftHand = point('leftHand'),
            sight = point('sight'),
            {partPoints: _old, ...rest} = state;
        editItem(draft, () =>
            muzzle || leftHand || sight
                ? {...rest, partPoints: {attachment: object, ...(muzzle ? {muzzle} : {}), ...(leftHand ? {leftHand} : {}), ...(sight ? {sight} : {})}}
                : rest
        );
        return null;
    }
};

const setFollowNodeCommand: EquipmentCommand = {
    id: 'equipment.setFollowNode',
    workshop: 'equipment',
    summary:
        'Under a model that replaces the whole gun, keep another attached model shown and moving with the vanilla gun node it hangs on (equipment_setHost), for a bolt or magazine that moves on reload. Off hides it with the vanilla gun.',
    params: z.strictObject({object: z.string().describe('model:<id>'), follow: z.boolean().describe('Keep it shown and following')}),
    example: {object: 'model:2', follow: true},
    run: (draft, args) => {
        const object = String(args.object),
            state = weaponOf(draft, 'object'),
            row = state.modelAttachments?.find(item => item.id === object);
        if (!row) throw objectNotFound('object');
        if (row.replaces !== undefined || !wholeGunAttachment(state.modelAttachments ?? []))
            throw new CommandFailure('INVALID', 'Only a model that replaces nothing can follow a node, under a model that replaces the whole gun', 'object');
        const followers = (state.gunFollowers ?? []).filter(id => id !== object),
            next = args.follow === true ? [...followers, object] : followers,
            {gunFollowers: _old, ...rest} = state;
        editItem(draft, () => (next.length ? {...rest, gunFollowers: next} : rest));
        return null;
    }
};

const addProfileCommand: EquipmentCommand = {
    id: 'equipment.addProfile',
    workshop: 'equipment',
    summary:
        "Add a shooting preset: a named set of eight numbers (shot delay, spreads, cone, recoil) that starts from the weapon's current values. Returns its object id (profile:<id>); equipment_fields section profiles lists its numbers, for equipment_setText and equipment_setNumber.",
    params: z.strictObject({name: z.string().describe('Name of the preset; left out, the next free default name').optional()}),
    example: {name: 'Overheated'},
    run: (draft, args, env) => {
        const state = weaponOf(draft, 'profile'),
            template = templateOf(env.catalog, state);
        if (!template) throw objectNotFound();
        if (weaponProfilesFull(state)) throw new CommandFailure('INVALID', `A weapon has at most ${weaponPropertyProfileLimit} presets`);
        const before = new Set((state.propertyProfiles ?? []).map(row => row.id));
        editItem(draft, () => addWeaponProfile(env.catalog, template, state));
        const added = (draft.document as WorkshopState).propertyProfiles!.find(row => !before.has(row.id))!,
            object = 'profile:' + added.id;
        if (args.name !== undefined) {
            const name = field(env, draft, object + ':name', 'text');
            editItem(draft, () => name.set(args.name));
        }
        return {object};
    }
};

/** 种类不对等、挂上也不会运行的行为在写入前就拒绝；还没接动作的照样能挂，检查与导出拦它。 */
function assertBehaviorFits(state: EquipmentProject, document: GraphDocument, path: string) {
    const misfit = behaviorHostMisfit(document, {kind: equipmentDomain(state)});
    if (misfit && misfit.code !== 'no-action')
        throw new CommandFailure('INVALID', behaviorHostMisfitText(behaviorHostMisfitParams(misfit, document, state.name)), path);
}
const mountBehaviorCommand: EquipmentCommand = {
    id: 'equipment.mountBehavior',
    workshop: 'equipment',
    summary:
        'Hang a behavior on the item (when something happens with it, do something), as the + of its behavior panel does: an official template with its values filled in, one the player saved in the behavior workshop, one published in the community, or a blank one. It is added as a copy of its own. Returns the mount id: equipment_openBehavior opens it for editing. Refused with the reason when the behavior does not fit this kind of item.',
    params: z.strictObject({
        from: z.enum(behaviorSources).describe('template (official), saved (the player’s own), community or blank'),
        id: z
            .string()
            .describe('Template or saved behavior id from equipment_behaviors, or a published behavior id from site_community; not for blank')
            .optional(),
        values: z
            .record(z.string(), z.string().describe('JSON text of the value, such as 5, true or [1,0,0]; a word may be given bare'))
            .describe('template only: its values by value id, as equipment_behaviors lists them; the ones marked needed must be given')
            .optional()
    }),
    example: {from: 'blank'},
    prepare: (args, env, draft) => env.behaviorToMount(draft.document, args as unknown as BehaviorSource),
    run: (draft, _args, _env, document: GraphDocument) => {
        const existing = draft.document.behaviors?.references.find(row => row.behavior === document.id);
        if (existing) throw new CommandFailure('INVALID', 'The item already carries this behavior as mount ' + existing.id, 'id');
        const mount = crypto.randomUUID();
        editItem(draft, state => ({
            ...state,
            behaviors: attachBehavior(state.behaviors ?? emptyBehaviorLibrary(), document, equipmentDomain(state), mount)
        }));
        return {mount};
    }
};
const attachBehaviorCommand: EquipmentCommand = {
    id: 'equipment.attachBehaviorDocument',
    workshop: 'equipment',
    summary: 'Hang a behavior document on the item (a copy, kept with it), or replace the copy it already carries under the same mount id.',
    params: z.strictObject({document: z.record(z.string(), z.unknown()).describe('The behavior document'), mount: z.string().describe('Mount id')}),
    example: {document: {}, mount: '0c1f2a'},
    run: (draft, args) => {
        const document = args.document as GraphDocument;
        if (!document || typeof document !== 'object' || typeof document.id !== 'string')
            throw new CommandFailure('BAD_ARGS', 'document is not a behavior', 'document');
        assertBehaviorFits(draft.document, document, 'document');
        editItem(draft, state => ({
            ...state,
            behaviors: attachBehavior(state.behaviors ?? emptyBehaviorLibrary(), document, equipmentDomain(state), String(args.mount))
        }));
        return {mount: args.mount};
    }
};
const replaceBehaviorCommand: EquipmentCommand = {
    id: 'equipment.replaceBehaviorDocument',
    workshop: 'equipment',
    summary: 'Replace the copy of a behavior the item carries with an edited one (same behavior id). The behavior overlay writes the same change.',
    params: z.strictObject({document: z.record(z.string(), z.unknown()).describe('The edited behavior document')}),
    example: {document: {}},
    run: (draft, args) => {
        const document = args.document as GraphDocument;
        if (!document || typeof document !== 'object' || typeof document.id !== 'string')
            throw new CommandFailure('BAD_ARGS', 'document is not a behavior', 'document');
        if (!draft.document.behaviors?.definitions.some(row => row.document.id === document.id))
            throw new CommandFailure('NOT_FOUND', 'The item carries no behavior ' + document.id + '; hang it with equipment_mountBehavior', 'document');
        editItem(draft, state => ({...state, behaviors: replaceBehaviorDocument(state.behaviors!, document)}));
        return {behavior: document.id};
    }
};
const removeBehaviorsCommand: EquipmentCommand = {
    id: 'equipment.removeBehaviors',
    workshop: 'equipment',
    summary:
        'Take behaviors off the item by mount id. The stages of the vanilla flow stay with the item: to undo what was added to one, open it (equipment_openBehavior) and remove its cards.',
    params: z.strictObject({
        mounts: z.array(z.string().describe('A mount id')).min(1).describe('Mount ids, as behaviors in equipment_read overview lists them')
    }),
    example: {mounts: ['0c1f2a']},
    run: (draft, args) => {
        const mounts = [...new Set(args.mounts as string[])];
        for (const mount of mounts) {
            const document = behaviorDocument(draft.document.behaviors, mount);
            if (!document) throw new CommandFailure('NOT_FOUND', 'No behavior ' + mount + ' on this item; equipment_read overview lists them', 'mounts');
            if (document.nativeHook)
                throw new CommandFailure('INVALID', mount + ' is a stage of the vanilla flow; open it and remove the added cards instead', 'mounts');
        }
        editItem(draft, state => ({...state, behaviors: mounts.reduce(removeBehavior, state.behaviors!)}));
        return {removed: mounts.length};
    }
};

const duplicateCommand: EquipmentCommand = {
    id: 'equipment.duplicateObjects',
    workshop: 'equipment',
    summary: 'Copy attached models: each copy hangs where the original does and stands in for no part of the item.',
    params: z.strictObject({objects: z.array(z.string().describe('An id')).min(1).describe('model:<id> ids')}),
    example: {objects: ['model:1']},
    run: (draft, args) => {
        const copies: string[] = [];
        for (const object of args.objects as string[]) {
            const row = draft.document.modelAttachments?.find(value => value.id === object);
            if (!row) throw objectNotFound('objects');
            const {replaces: _replaces, ...rest} = deepCopyForgeJson(row),
                id = 'model:' + crypto.randomUUID();
            copies.push(id);
            editItem(draft, state => ({...state, modelAttachments: [...(state.modelAttachments ?? []), {...rest, id}]}));
        }
        return {objects: copies};
    }
};

const removeCommand: EquipmentCommand = {
    id: 'equipment.removeObjects',
    workshop: 'equipment',
    summary:
        'Remove added models, added parts or shooting presets from the item. Slot parts cannot be removed; swap them with equipment_setPart or hide them with equipment_setPose.',
    params: z.strictObject({objects: z.array(z.string().describe('An id')).min(1).describe('model:<id>, extra:<id> or profile:<id> ids')}),
    example: {objects: ['model:1']},
    run: (draft, args) => {
        for (const object of args.objects as string[]) {
            const state = draft.document,
                extra = extraIdOf(object);
            if (object.startsWith('profile:') && !isConsumableProject(state) && state.propertyProfiles?.some(row => row.id === object.slice(8)))
                editItem(draft, () =>
                    withProfiles(
                        state,
                        state.propertyProfiles!.filter(row => row.id !== object.slice(8))
                    )
                );
            else if (object.startsWith('model:') && state.modelAttachments?.some(row => row.id === object))
                editItem(draft, () => withWeaponModelAttachment(state, object, () => null));
            else if (extra && !isConsumableProject(state) && state.extraParts?.some(row => row.id === extra))
                editItem(draft, () => withExtraPart(state, extra, () => null));
            else throw objectNotFound('objects');
        }
        return null;
    }
};

export const equipmentCommands = createCommandRegistry<EquipmentCommandDraft, EquipmentCommandEnv>([
    renameCommand,
    setBlockIdCommand,
    setNumber,
    setSwitch,
    setChoice,
    setText,
    setSounds,
    setColor,
    resetCommand,
    setPartCommand,
    setPoseCommand,
    setLookCommand,
    addModelCommand,
    setHostCommand,
    setReplacesCommand,
    setWholeGunCommand,
    setPartPointsCommand,
    setFollowNodeCommand,
    setTemplateCommand,
    addProfileCommand,
    duplicateCommand,
    removeCommand,
    mountBehaviorCommand,
    attachBehaviorCommand,
    replaceBehaviorCommand,
    removeBehaviorsCommand
]);
