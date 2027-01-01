import * as React from 'react';
import type {EquipmentProject} from '../../forge/equipment/workshop-data.ts';
import {loadModelPartsLibrary} from '../../forge/model-parts-library.ts';
import type {EditorContext} from '../../shared/editor/definition.ts';
import {
    runPageBatch,
    runPageCommand,
    runPageCommandAsync,
    runPageSteps,
    type PageCommandRun,
    type PageRunOptions
} from '../../shared/editor/page-command-run.ts';
import type {ModelAttachmentSource} from '../../forge/model-assembly.ts';
import {CommandFailure, type CommandStep} from '../../forge/lib/page-commands.ts';
import {behaviorToMount} from '../logic/behavior-sources.ts';
import {equipmentBehaviorTarget} from './hosted-triggers.tsx';
import {t} from '../../shared/i18n/i18n.ts';
import type {ModelPartAppearance} from '../../forge/composed-model.ts';
import {itemAppearanceComponent} from '../../forge/equipment/consumable-data.ts';
import {gearPartChildrenFlat, gearPartComponentName, gearPartTransformFor, readGearPartExtraPose} from '../../forge/equipment/gear-part-transforms.ts';
import {extraSlotKey, isConsumableProject, templateSlots} from '../../forge/equipment/workshop-data.ts';
import {rotationDegrees} from '../model-workshop/model-workshop-editing.ts';
import {equipmentFields} from './commands/equipment-fields.ts';
import {templateOf} from './weapon-editing.ts';
import {listComposedModels} from '../../shared/storage/composed-models.ts';
import {notify} from '../../shared/ui/toast.tsx';
import {loadAudioBrowseCatalog} from '../audio/audio-browse-data.ts';
import type {EquipmentCommandEnv} from './commands/equipment-command-context.ts';
import {equipmentCommands} from './commands/equipment-commands.ts';
import type {WorkshopCatalog, WorkshopState} from './workshop-types.ts';
import {jsonEqual} from '../../forge/json.ts';

// 装备工坊的命令在页面里怎么执行：检查器的还原、说明、移除与聊天助手都经这一处，在作品的最新样子上执行一条命令，
// 成功就作为一笔撤销写进作品，失败什么都不改。

/** The outside inputs of the equipment commands for one open item. `original` is read through a ref so a new template table does not rebuild the assistant. */
export function useEquipmentCommandEnv(
    catalog: WorkshopCatalog,
    original: (state: WorkshopState) => WorkshopState,
    documentKey: string,
    signal: AbortSignal
): EquipmentCommandEnv {
    const latest = React.useRef(original);
    latest.current = original;
    return React.useMemo(
        () => ({
            catalog,
            original: state => latest.current(state),
            library: () => loadModelPartsLibrary(signal),
            works: async () => (await listComposedModels()).models.map(row => row.model),
            soundNames: async () =>
                new Set((await loadAudioBrowseCatalog()).entries.flatMap(entry => entry.references.flatMap(row => (row.kind === 'event' ? [row.name] : [])))),
            behaviorToMount: async (state, source) => {
                const target = equipmentBehaviorTarget(state, documentKey);
                if (!target.lock) throw new CommandFailure('INVALID', t('workshop.validation.blockId') + ' (equipment.setBlockId)', 'from');
                return behaviorToMount(target, source, signal, 'equipment_behaviors');
            }
        }),
        [catalog, documentKey, signal]
    );
}

/** Commands keep the item's kind (a weapon stays a weapon), so the editor of one kind hands its context to the shared runner. */
const equipmentContext = <T extends EquipmentProject>(context: Pick<EditorContext<T>, 'edit' | 'latest'>) =>
    context as unknown as Pick<EditorContext<EquipmentProject>, 'edit' | 'latest'>;

const told = (run: PageCommandRun | null) => {
    if (run && !run.ok) notify(run.thrown instanceof Error ? run.thrown.message : run.error.message, {id: 'workshop-error'});
    return run?.ok ? run : null;
};

/** Runs one command from an inspector control; a refusal is shown as a toast and changes nothing. */
export function runEquipmentCommand<T extends EquipmentProject>(
    context: Pick<EditorContext<T>, 'edit' | 'latest'>,
    env: EquipmentCommandEnv,
    command: string,
    args: Record<string, unknown>,
    options?: PageRunOptions
): boolean {
    return !!told(runPageCommand(equipmentCommands, equipmentContext(context), env, command, args, options));
}
/** Several commands as one edit (one undo step); a refusal is shown as a toast and changes nothing. The commands' results, or null. */
export function runEquipmentSteps<T extends EquipmentProject>(
    context: Pick<EditorContext<T>, 'edit' | 'latest'>,
    env: EquipmentCommandEnv,
    steps: readonly CommandStep[],
    options?: PageRunOptions
): unknown[] | null {
    return (told(runPageSteps(equipmentCommands, equipmentContext(context), env, steps, options))?.value as unknown[] | null) ?? null;
}

/** Hangs the model the author picked on the item (the command a script runs too). The new model's id, or null when it was refused. */
export async function addEquipmentModel<T extends EquipmentProject>(
    context: Pick<EditorContext<T>, 'edit' | 'latest'>,
    env: EquipmentCommandEnv,
    source: ModelAttachmentSource
): Promise<string | null> {
    const run = told(await runPageCommandAsync(equipmentCommands, equipmentContext(context), env, 'equipment.addModel', {picked: source}));
    return run ? (run.value as {object: string}).object : null;
}

const same = (left: unknown, right: unknown) => jsonEqual(left, right);
const lookArgs = (look: ModelPartAppearance | undefined) => ({
    replace: true,
    ...(look?.tint ? {tint: [...look.tint]} : {}),
    ...(look?.glow ? {glow: [...look.glow.color], glowBrightness: look.glow.brightness} : {}),
    ...(look?.invisible !== undefined ? {invisible: look.invisible} : {})
});
const vector = (value: readonly number[] | undefined) => (value ? [...value] : undefined);

/** The commands that take `before` to `after` when an inspector control hands back the whole item: each changed setting by its set command, and each
 *  changed pose, host, surface, preset or model by its own command. A swapped part or a new model is not read here: those controls run their command. */
export function equipmentSteps(env: EquipmentCommandEnv, before: EquipmentProject, after: EquipmentProject): CommandStep[] {
    const steps: CommandStep[] = [],
        step = (command: string, args: Record<string, unknown>) => steps.push({command, args});
    /** A pose given, or none: back to where the part normally sits. */
    const placed = (target: string, args: Record<string, unknown> | null) =>
        args ? step('equipment.setPose', {target, ...args}) : step('equipment.reset', {fields: ['pose:' + target]});
    if (before.name !== after.name) step('equipment.rename', {name: after.name});
    if (!Object.is(before.blockId, after.blockId)) step('equipment.setBlockId', Number.isFinite(after.blockId) ? {id: after.blockId} : {});
    const weapon = !isConsumableProject(before) && !isConsumableProject(after) ? {before, after} : null;
    if (weapon) {
        const was = new Set((weapon.before.propertyProfiles ?? []).map(row => row.id)),
            now = new Set((weapon.after.propertyProfiles ?? []).map(row => row.id));
        const gone = [...was].filter(id => !now.has(id));
        if (gone.length) step('equipment.removeObjects', {objects: gone.map(id => 'profile:' + id)});
        for (const id of now) if (!was.has(id)) step('equipment.addProfile', {});
    }
    const setters: Record<string, [string, string]> = {
        number: ['equipment.setNumber', 'value'],
        switch: ['equipment.setSwitch', 'on'],
        choice: ['equipment.setChoice', 'option'],
        text: ['equipment.setText', 'text'],
        sounds: ['equipment.setSounds', 'sounds'],
        color: ['equipment.setColor', 'color']
    };
    const fields = (state: EquipmentProject) => equipmentFields(env.catalog, current => env.original(current), state);
    const old = new Map(fields(before).map(row => [row.id, row.value]));
    for (const row of fields(after)) {
        if (!old.has(row.id) || same(old.get(row.id), row.value)) continue;
        const [command, param] = setters[row.kind]!;
        step(command, {field: row.id, [param]: row.value});
    }
    if (weapon) {
        const {before: from, after: to} = weapon;
        if (!same(from.flashlightMount?.light, to.flashlightMount?.light))
            placed(
                'flashlight',
                to.flashlightMount?.light ? {position: [...to.flashlightMount.light.position], rotation: [...to.flashlightMount.light.rotation]} : null
            );
        const template = templateOf(env.catalog, to);
        for (const slot of template && from.templateId === to.templateId ? templateSlots(env.catalog, template) : []) {
            const pose = gearPartTransformFor(to, slot.component);
            if (same(gearPartTransformFor(from, slot.component), pose)) continue;
            // The pieces inside the part go as one list that replaces the part's; sent only when they changed.
            const children = gearPartChildrenFlat(pose?.children);
            placed(
                slot.key,
                pose
                    ? {
                          position: vector(pose.localPosition),
                          rotation: vector(pose.localEulerAngles),
                          scale: vector(pose.localScale),
                          ...(pose.enabled !== undefined ? {visible: pose.enabled} : {}),
                          ...(same(gearPartChildrenFlat(gearPartTransformFor(from, slot.component)?.children), children) ? {} : {children})
                      }
                    : null
            );
        }
        const slotOfComponent = (component: number | null) =>
            component === null ? 'root' : template && templateSlots(env.catalog, template).find(slot => slot.component === component)?.key;
        const extras = new Map((from.extraParts ?? []).map(row => [row.id, row]));
        for (const extra of to.extraParts ?? []) {
            const was = extras.get(extra.id);
            if (!was) continue;
            const key = extraSlotKey(extra.id);
            if (was.parent !== extra.parent) step('equipment.setHost', {object: key, host: slotOfComponent(extra.parent)});
            const pose = readGearPartExtraPose(extra, extra.id).pose;
            if (!same(readGearPartExtraPose(was, was.id).pose, pose))
                step('equipment.setPose', {target: key, position: [...pose.localPosition], rotation: [...pose.localEulerAngles], scale: [...pose.localScale]});
        }
        if (!same(from.surfaces?.whole, to.surfaces?.whole)) step('equipment.setLook', {targets: ['whole'], ...lookArgs(to.surfaces?.whole)});
        for (const key of new Set([...Object.keys(from.surfaces?.parts ?? {}), ...Object.keys(to.surfaces?.parts ?? {})]))
            if (!same(from.surfaces?.parts?.[key], to.surfaces?.parts?.[key]))
                step('equipment.setLook', {targets: [key], ...lookArgs(to.surfaces?.parts?.[key])});
    }
    if (isConsumableProject(before) && isConsumableProject(after)) {
        const pose = gearPartTransformFor(after, itemAppearanceComponent);
        if (!same(gearPartTransformFor(before, itemAppearanceComponent), pose))
            placed('item', pose ? {position: vector(pose.localPosition), rotation: vector(pose.localEulerAngles), scale: vector(pose.localScale)} : null);
    }
    const models = new Map((before.modelAttachments ?? []).map(row => [row.id, row]));
    const kept = new Set((after.modelAttachments ?? []).map(row => row.id)),
        gone = [...models.keys()].filter(id => !kept.has(id));
    if (gone.length) step('equipment.removeObjects', {objects: gone});
    for (const row of after.modelAttachments ?? []) {
        const was = models.get(row.id);
        if (!was) continue;
        const slotKey = (part: string) => {
            const template = isConsumableProject(after) ? undefined : templateOf(env.catalog, after);
            return part === 'BaseItem'
                ? 'root'
                : template && templateSlots(env.catalog, template).find(entry => gearPartComponentName(entry.component) === part)?.key;
        };
        // Replacing a part hangs the model on that part: the host follows.
        if (was.replaces !== row.replaces && !isConsumableProject(after))
            step('equipment.setReplaces', {object: row.id, part: row.replaces ? slotKey(row.replaces) : 'none'});
        else if (!same(was.host, row.host) && row.host.kind === 'weapon' && !isConsumableProject(after)) {
            const slot = slotKey(row.host.part);
            step('equipment.setHost', {
                object: row.id,
                host: slot ?? 'root',
                childPath: [...row.host.childPath],
                ...(row.host.childIndices ? {childIndices: [...row.host.childIndices]} : {})
            });
        }
        if (!same(was.transform, row.transform))
            step('equipment.setPose', {
                target: row.id,
                position: [...row.transform.position],
                rotation: rotationDegrees(row.transform.rotation),
                scale: [...row.transform.scale]
            });
        if (!same(was.appearance, row.appearance)) step('equipment.setLook', {targets: [row.id], ...lookArgs(row.appearance)});
    }
    if (weapon && weapon.after.wholeGun && !same(weapon.before.wholeGun, weapon.after.wholeGun)) {
        const whole = weapon.after.wholeGun,
            right = whole.adjust?.right,
            left = whole.adjust?.left;
        step('equipment.setWholeGun', {
            replace: true,
            ...(whole.muzzle ? {muzzle: [...whole.muzzle]} : {}),
            ...(whole.sight ? {sight: [...whole.sight]} : {}),
            ...(whole.shellEject ? {shellEject: [...whole.shellEject]} : {}),
            ...(whole.flashlight ? {flashlight: [...whole.flashlight]} : {}),
            ...(right?.offset ? {rightOffset: [...right.offset]} : {}),
            ...(right?.angle ? {rightAngle: right.angle} : {}),
            ...(left?.offset ? {leftOffset: [...left.offset]} : {}),
            ...(left?.angle ? {leftAngle: left.angle} : {})
        });
    }
    if (weapon && !same(weapon.before.partPoints, weapon.after.partPoints)) {
        const points = weapon.after.partPoints,
            object = points?.attachment ?? weapon.before.partPoints!.attachment;
        if (kept.has(object))
            step('equipment.setPartPoints', {
                object,
                replace: true,
                ...(points?.muzzle ? {muzzle: [...points.muzzle]} : {}),
                ...(points?.leftHand ? {leftHand: [...points.leftHand]} : {}),
                ...(points?.sight ? {sight: [...points.sight]} : {})
            });
    }
    if (weapon && !same(weapon.before.gunFollowers, weapon.after.gunFollowers)) {
        const before = weapon.before.gunFollowers ?? [],
            after = weapon.after.gunFollowers ?? [];
        for (const object of before) if (!after.includes(object) && kept.has(object)) step('equipment.setFollowNode', {object, follow: false});
        for (const object of after) if (!before.includes(object)) step('equipment.setFollowNode', {object, follow: true});
    }
    return steps;
}
/** An inspector control that hands back the whole item: its change, as the commands that make it (one undo step). A change no command makes is refused.
 *  A change that includes a command reading resources first (a sound setting checks the event names) runs as an async batch: the answer is then a promise. */
export function editEquipment<T extends EquipmentProject>(
    context: Pick<EditorContext<T>, 'edit' | 'latest'>,
    env: EquipmentCommandEnv,
    next: T,
    options?: PageRunOptions
): boolean | Promise<boolean> {
    const current = context.latest(),
        steps = equipmentSteps(env, current, next);
    if (!steps.length) {
        if (!same(current, next)) notify(t('workshop.editUnsupported'), {id: 'workshop-error'});
        return false;
    }
    if (steps.some(step => equipmentCommands.commands.get(step.command)?.prepare))
        return runPageBatch(equipmentCommands, equipmentContext(context), env, steps, options).then(run => {
            if (!run.ok) notify(run.error.message, {id: 'workshop-error'});
            return run.ok;
        });
    return !!runEquipmentSteps(context, env, steps, options);
}
