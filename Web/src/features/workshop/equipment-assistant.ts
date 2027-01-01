import {itemAppearanceComponent, itemProjectBase} from '../../forge/equipment/consumable-data.ts';
import {gearPartChildrenFlat, gearPartComponentName, gearPartTransformFor} from '../../forge/equipment/gear-part-transforms.ts';
import {
    extraIdOf,
    extraPartLabel,
    extraSlotKey,
    isConsumableProject,
    templateSlots,
    type EquipmentProject,
    type WorkshopCatalog
} from '../../forge/equipment/workshop-data.ts';
import {behaviorDocument} from '../../forge/behavior-library.ts';
import {behaviorDisplayName} from '../../forge/behavior-name.ts';
import {errorMessage} from '../../forge/json.ts';
import {CommandFailure} from '../../forge/lib/page-commands.ts';
import type {EditorProblem} from '../../shared/editor/problems.tsx';
import type {AssistantView} from '../../shared/editor/assistant/assistant-view.ts';
import {openMountedBehavior} from '../../shared/editor/assistant/open-behavior.ts';
import {mountableBehaviors} from '../logic/behavior-sources.ts';
import type {EditorContext} from '../../shared/editor/definition.ts';
import {
    afterStepFrames,
    commitTypedInput,
    recordOf,
    summaryBytes,
    textOf,
    toolDone,
    toolRefused,
    workshopRun,
    type AssistantToolResult,
    type AssistantWorkshop,
    type ProblemRemedy
} from '../../shared/editor/assistant/assistant-workshop.ts';
import {runPageBatch, runPageCommandAsync} from '../../shared/editor/page-command-run.ts';
import {downloadBlob} from '../../shared/lib/download-blob.ts';
import {downloadResponse} from '../../shared/lib/model-downloads.ts';
import {documentKeyId, type DocumentStore} from '../../shared/storage/document-store.ts';
import {getLanguage, t} from '../../shared/i18n/i18n.ts';
import type {PackIdentity} from '../../shared/editor/content-pack-draft.ts';
import {audioCatalog} from '../audio/audio-selection.ts';
import {loadAudioCatalog} from '../audio/audio-data.ts';
import {modelAttachmentSourceName, searchModelSources} from '../../shared/editor/model-source-picker.tsx';
import {rotationDegrees} from '../model-workshop/model-workshop-editing.ts';
import {equipmentAssistantTools} from './commands/equipment-assistant-tools.ts';
import type {EquipmentCommandEnv} from './commands/equipment-command-context.ts';
import {equipmentCommands} from './commands/equipment-commands.ts';
import {equipmentFields, type EquipmentField} from './commands/equipment-fields.ts';
import {equipmentTypeLabel} from './equipment-copy.ts';
import {matcher, page, type Page} from '../../shared/editor/assistant/assistant-lists.ts';
import {usedIn} from '../where-used/used-in.ts';
import {mountedBehaviors, partPieces, weaponPerformance} from './equipment-reads.ts';
import {equipmentBehaviorTarget} from './hosted-triggers.tsx';
import {templateOf, weaponChanges} from './weapon-editing.ts';
import {partDisplayName, partFor, slotLabel, visualParts} from './workshop-parts.tsx';

// 装备工坊的聊天助手：每次工具调用都是装备命令（和检查器里改数值、换部件、摆放与表面同一份写法），立即写进作品；
// 改到的数值随即定位到检查器那一行，改到的部件或模型随即选中，聊天里多一行短句。读工具只读，答案来自作品的最新样子。

export interface EquipmentAssistantHost {
    /** The editor's newest context (the shell makes a new one on every change). */
    context(): EditorContext<EquipmentProject>;
    env: EquipmentCommandEnv;
    signal: AbortSignal;
    /** The open item's key in the equipment library: the conversation belongs to it. */
    documentKey: string;
    /** Scrolls the inspector to a setting and marks it (`equipment_fields` id). */
    locate(field: string): void;
    /** Saves the item as a backup file on this computer. */
    backup(): Promise<void>;
    /** "Download 3D model"; false on an item without one (a consumable). */
    downloadModel(): Promise<boolean>;
    view: AssistantView;
}

/** The export dialog's backup and site_backup: the item goes into the local library first, then downloads as name.weapon.forge (no online check). */
export async function downloadEquipmentBackup(store: DocumentStore<EquipmentProject>, projectKey: string, state: EquipmentProject) {
    store.edit(projectKey, state);
    await store.flush(projectKey);
    const {downloadWorkBackup} = await import('../../shared/storage/all-backup.ts');
    await downloadWorkBackup({kind: 'weapon', id: documentKeyId(projectKey)}, state.name);
}
/** The export dialog's pack builder for a weapon or consumable (the pack code loads only when an export runs). */
export const weaponPackBuilder = (catalog: WorkshopCatalog, state: EquipmentProject) => (identity: PackIdentity) =>
    import('./weapon-content-pack.ts').then(({exportWeaponContentPack}) =>
        exportWeaponContentPack({...identity, state: structuredClone(state), catalog, language: getLanguage()})
    );
/** Windows and the game both refuse these characters in a file name. */
const exportFileName = (name: string) => name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/g, '') || 'GTFO-weapon';
/** "Download 3D model": the assembled item as a GLB on this computer (the export is recorded on the site first). */
export async function downloadEquipmentModel(build: (name: string) => Promise<ArrayBuffer>, state: EquipmentProject) {
    const snapshot = structuredClone(state),
        data = await build(snapshot.name);
    await downloadResponse('/api/v1/model-exports', {project: snapshot});
    downloadBlob(new Blob([data], {type: 'model/gltf-binary'}), exportFileName(snapshot.name) + '.glb');
}

const round = (values: readonly number[] | undefined) => values?.map(value => Math.round(value * 1000) / 1000);
const stepText = (key: string, values?: Record<string, unknown>) => t(('workshop.assistantStep.' + key) as never, values as never);
const listOf = (value: unknown) => (Array.isArray(value) ? value.map(textOf) : []);
const fieldRow = (field: EquipmentField) => ({
    id: field.id,
    name: field.label,
    section: field.section,
    kind: field.kind,
    value: field.value,
    original: field.original,
    ...(field.changed ? {changed: true} : {}),
    ...(field.unit ? {unit: field.unit} : {}),
    ...(field.range && Object.keys(field.range).length ? {range: field.range} : {}),
    ...(field.locked ? {locked: field.locked} : {}),
    ...(field.options
        ? {
              options: field.options.slice(0, 40).map(option => ({value: option.value, name: option.label})),
              ...(field.options.length > 40 ? {moreOptions: `${field.options.length - 40} more: equipment_options`} : {})
          }
        : {})
});

const setterOf = {
    number: 'equipment_setNumber',
    switch: 'equipment_setSwitch',
    choice: 'equipment_setChoice',
    text: 'equipment_setText',
    sounds: 'equipment_setSounds',
    color: 'equipment_setColor'
} as const;

export function createEquipmentAssistant(host: EquipmentAssistantHost): AssistantWorkshop {
    const item = () => host.context().latest();
    const {catalog} = host.env;
    const fields = (state: EquipmentProject) => equipmentFields(catalog, current => host.env.original(current), state);
    /** The author's name of a thing on the item: a slot, an added part, an attached model, the whole item. */
    function objectName(state: EquipmentProject, id: string): string {
        if (id === 'whole') return stepText('wholeItem');
        if (id === 'item') return stepText('itemBody');
        if (id === 'flashlight') return stepText('light');
        if (id === 'root') return stepText('root');
        const model = state.modelAttachments?.find(row => row.id === id);
        if (model) return modelAttachmentSourceName(model.source);
        if (id.startsWith('profile:') && !isConsumableProject(state)) {
            const profile = state.propertyProfiles?.find(row => row.id === id.slice(8));
            if (profile) return profile.name;
        }
        if (isConsumableProject(state)) return stepText('somePart');
        const extra = extraIdOf(id),
            index = extra ? (state.extraParts ?? []).findIndex(row => row.id === extra) : -1;
        if (index >= 0) return extraPartLabel(index);
        const template = templateOf(catalog, state),
            slot = template && templateSlots(catalog, template).find(row => row.key === id);
        return slot ? slotLabel(slot) : stepText('somePart');
    }
    const objectsName = (state: EquipmentProject, ids: unknown) => {
        const list = [...new Set(listOf(ids))];
        return list.length === 1 ? objectName(state, list[0]!) : stepText('someParts', {count: list.length});
    };
    const fieldName = (state: EquipmentProject, id: unknown) => fields(state).find(field => field.id === id)?.label ?? stepText('someSetting');
    const optionName = (state: EquipmentProject, id: unknown, value: unknown) =>
        fields(state)
            .find(field => field.id === id)
            ?.options?.find(option => option.value === value)?.label ?? textOf(value);
    const partName = (key: unknown) => {
        const part = partFor(catalog, key);
        return part ? partDisplayName(part) : textOf(key);
    };

    /** The step line of one call, in the author's words, never an id. `state` is the item before the call. */
    function stepLine(name: string, input: Record<string, unknown>, state: EquipmentProject): string {
        switch (name) {
            case 'equipment_rename':
                return stepText(name, {name: textOf(input.name)});
            case 'equipment_setNumber':
                return stepText(name, {name: fieldName(state, input.field), value: String(input.value)});
            case 'equipment_setSwitch':
                return stepText(input.on ? 'equipment_switchOn' : 'equipment_switchOff', {name: fieldName(state, input.field)});
            case 'equipment_setChoice':
                return stepText(name, {name: fieldName(state, input.field), value: optionName(state, input.field, input.option)});
            case 'equipment_setColor':
                return stepText(name, {name: fieldName(state, input.field), value: textOf(input.color)});
            case 'equipment_setText':
            case 'equipment_setSounds':
                return stepText(name, {name: fieldName(state, input.field)});
            case 'equipment_reset': {
                const ids = listOf(input.fields);
                if (ids.includes('all')) return stepText('equipment_resetAll');
                if (ids.length !== 1) return stepText('equipment_resetMany', {count: ids.length});
                const id = ids[0]!,
                    own = fields(state).find(field => field.id === id);
                if (own) return stepText(name, {name: own.label});
                const change = isConsumableProject(state)
                    ? undefined
                    : weaponChanges(catalog, state, host.env.original(state)).find(row => row.target.field === id || row.id === id);
                const object = /^(part|pose|surface):/.exec(id) ? id.slice(id.indexOf(':') + 1) : null;
                return stepText(name, {
                    name: change?.label ?? (object ? objectName(state, object) : id === 'surface' ? stepText('wholeItem') : stepText('someSetting'))
                });
            }
            case 'equipment_setPart':
                return stepText(name, {slot: objectName(state, textOf(input.target)), name: partName(input.part)});
            case 'equipment_setPose':
                return stepText(name, {name: objectName(state, textOf(input.target))});
            case 'equipment_setLook':
                return stepText(name, {name: objectsName(state, input.targets)});
            case 'equipment_addModel':
                return stepText(name);
            case 'equipment_setHost':
                return stepText(name, {name: objectName(state, textOf(input.object)), host: objectName(state, textOf(input.host))});
            case 'equipment_addProfile':
                return stepText(name);
            case 'equipment_removeObjects':
            case 'equipment_duplicateObjects':
                return stepText(name, {name: objectsName(state, input.objects)});
            case 'equipment_setReplaces':
            case 'equipment_setPartPoints':
            case 'equipment_setFollowNode':
                return stepText(name, {name: objectName(state, textOf(input.object))});
            case 'equipment_setWholeGun':
            case 'equipment_setTemplate':
            case 'equipment_removeBehaviors':
            case 'equipment_mountBehavior':
                return stepText(name);
            case 'equipment_openBehavior': {
                const document = behaviorDocument(state.behaviors, textOf(input.mount));
                return stepText(name, {name: document ? behaviorDisplayName(document, undefined, state.name) : ''});
            }
            case 'equipment_read':
            case 'equipment_fields':
            case 'equipment_options':
            case 'equipment_parts':
            case 'equipment_pieces':
            case 'equipment_models':
            case 'equipment_sounds':
            case 'equipment_behaviors':
            case 'equipment_performance':
            case 'equipment_usedIn':
            case 'equipment_downloadModel':
                return stepText(name);
            default:
                return stepText('unknown');
        }
    }

    function models(state: EquipmentProject) {
        const template = isConsumableProject(state) ? undefined : templateOf(catalog, state),
            slots = template ? templateSlots(catalog, template) : [];
        /** The slot key the commands take for a component name of the item. */
        const slotKey = (part: string) => (part === 'BaseItem' ? 'root' : (slots.find(slot => gearPartComponentName(slot.component) === part)?.key ?? part));
        return (state.modelAttachments ?? []).map(row => ({
            id: row.id,
            name: modelAttachmentSourceName(row.source),
            on: slotKey(row.host.part),
            ...(row.host.childPath.length ? {childPath: row.host.childPath, ...(row.host.childIndices ? {childIndices: row.host.childIndices} : {})} : {}),
            ...(row.replaces ? {replaces: slotKey(row.replaces)} : {}),
            ...(!isConsumableProject(state) && state.gunFollowers?.includes(row.id) ? {followsNode: true} : {}),
            position: round(row.transform.position),
            rotation: rotationDegrees(row.transform.rotation),
            scale: round(row.transform.scale),
            ...(row.appearance ? {surface: row.appearance} : {})
        }));
    }
    function parts(state: EquipmentProject) {
        if (isConsumableProject(state)) {
            const pose = gearPartTransformFor(state, itemAppearanceComponent);
            return {
                item: {position: pose?.localPosition ?? [0, 0, 0], rotation: pose?.localEulerAngles ?? [0, 0, 0], scale: pose?.localScale ?? [1, 1, 1]},
                models: models(state)
            };
        }
        const template = templateOf(catalog, state),
            slots = template ? templateSlots(catalog, template) : [];
        return {
            surface: state.surfaces?.whole ?? null,
            slots: slots.map(slot => {
                const part = partFor(catalog, state.parts[slot.key]),
                    pose = gearPartTransformFor(state, slot.component);
                return {
                    slot: slot.key,
                    name: slotLabel(slot),
                    part: part && !part.empty ? {key: part.key, name: partDisplayName(part)} : null,
                    ...(pose
                        ? {
                              pose: {
                                  ...(pose.enabled === false ? {hidden: true} : {}),
                                  position: pose.localPosition,
                                  rotation: pose.localEulerAngles,
                                  scale: pose.localScale,
                                  ...(pose.children?.length ? {children: gearPartChildrenFlat(pose.children)} : {})
                              }
                          }
                        : {}),
                    ...(state.surfaces?.parts?.[slot.key] ? {surface: state.surfaces.parts[slot.key]} : {})
                };
            }),
            added: (state.extraParts ?? []).map((extra, index) => ({
                id: extraSlotKey(extra.id),
                name: extraPartLabel(index),
                part: partName(extra.part),
                on: extra.parent === null ? 'root' : (slots.find(slot => slot.component === extra.parent)?.key ?? 'root'),
                position: extra.localPosition,
                rotation: extra.localEulerAngles,
                scale: extra.localScale,
                ...(state.surfaces?.parts?.[extraSlotKey(extra.id)] ? {surface: state.surfaces.parts[extraSlotKey(extra.id)]} : {})
            })),
            models: models(state),
            ...(state.wholeGun ? {wholeGun: state.wholeGun} : {}),
            ...(state.partPoints ? {partPoints: state.partPoints} : {}),
            ...(state.flashlightMount?.light ? {flashlightLight: state.flashlightMount.light} : {})
        };
    }
    function changes(state: EquipmentProject) {
        if (isConsumableProject(state))
            return fields(state)
                .filter(field => field.changed)
                .map(field => ({reset: field.id, name: field.label, value: field.value, original: field.original}));
        return weaponChanges(catalog, state, host.env.original(state)).map(change => ({
            reset: change.target.field,
            name: change.label,
            value: change.value,
            original: change.original
        }));
    }
    function overview(state: EquipmentProject) {
        const triggers = mountedBehaviors(state);
        if (isConsumableProject(state)) {
            const base = itemProjectBase(catalog, state.item);
            return {name: state.name, kind: equipmentTypeLabel(state.equipmentType), from: base?.name ?? null, blockId: state.blockId, ...triggers};
        }
        return {
            name: state.name,
            kind: equipmentTypeLabel(state.equipmentType),
            from: templateOf(catalog, state)?.name ?? null,
            blockId: state.blockId,
            ...triggers
        };
    }

    function summary(): string {
        const state = item(),
            selection = host.context().selection,
            head = overview(state);
        const lines = [`${head.kind} "${head.name}"${head.from ? `, built from ${head.from}` : ''}.`];
        const shape = parts(state) as Record<string, unknown>;
        if (Array.isArray(shape.slots))
            lines.push(
                'Parts: ' +
                    (shape.slots as {slot: string; part: {key: string; name: string} | null}[])
                        .filter(row => row.part)
                        .map(row => `${row.slot}: ${row.part!.name} (${row.part!.key})`)
                        .join('; ') +
                    '.'
            );
        if (Array.isArray(shape.added) && shape.added.length)
            lines.push('Added parts: ' + (shape.added as {id: string; part: string}[]).map(row => `${row.id} ${row.part}`).join('; ') + '.');
        const attached = models(state);
        if (attached.length) lines.push('Models: ' + attached.map(row => `${row.id} ${row.name} on ${row.on}`).join('; ') + '.');
        const list = changes(state);
        lines.push(list.length ? `${list.length} changes from the original:` : 'Nothing is changed from the original yet.');
        lines.push(...list.slice(0, 30).map(row => `- ${row.name}: ${String(row.value)} (was ${String(row.original)}) [${row.reset}]`));
        if (list.length > 30) lines.push(`... ${list.length - 30} more: equipment_read changes`);
        lines.push(selection.length ? `Selected: ${selection.slice(0, 8).join(', ')}.` : 'Nothing is selected.');
        let body = lines.join('\n');
        if (body.length > summaryBytes) body = body.slice(0, summaryBytes) + '\n... more: use equipment_read';
        return `[Open item]\n${body}\n\n[Request]`;
    }

    function readFields(input: Record<string, unknown>) {
        const query = textOf(input.query).trim().toLowerCase();
        const rows = fields(item()).filter(
            field =>
                (!input.section || field.section === input.section) &&
                (!input.changedOnly || field.changed) &&
                (!query || query.split(/\s+/).every(word => field.label.toLowerCase().includes(word) || field.id.toLowerCase().includes(word)))
        );
        const offset = typeof input.offset === 'number' ? Math.max(0, input.offset) : 0,
            limit = Math.max(1, Math.min(80, typeof input.limit === 'number' ? input.limit : 40));
        return {total: rows.length, offset, items: rows.slice(offset, offset + limit).map(fieldRow)};
    }
    /** The open item as a weapon; a consumable has none of what the caller reads. */
    function weapon() {
        const state = item();
        if (isConsumableProject(state)) throw new CommandFailure('INVALID', 'A consumable has no slot parts and deals no damage of its own');
        return state;
    }
    function readParts(input: Record<string, unknown>) {
        const state = weapon();
        const target = textOf(input.target),
            extra = extraIdOf(target),
            current = extra ? state.extraParts?.find(row => row.id === extra)?.part : state.parts[target];
        if (extra && !current) throw new CommandFailure('NOT_FOUND', 'No such added part; equipment_read parts lists them');
        const slotKey = extra ? partFor(catalog, current)?.slot : target;
        const template = templateOf(catalog, state),
            slot = template && templateSlots(catalog, template).find(row => row.key === slotKey);
        if (!slot) throw new CommandFailure('NOT_FOUND', 'No such slot; equipment_read parts lists them');
        const matches = matcher(input.query);
        const items = visualParts(catalog, slot)
            .filter(part => matches(partDisplayName(part), part.key))
            .map(part => ({key: part.key, name: partDisplayName(part), ...(part.key === current ? {installed: true} : {})}));
        return {slot: slot.key, ...page(items, {limit: 60, ...(input as Page)})};
    }
    function readOptions(input: Record<string, unknown>) {
        const field = fields(item()).find(row => row.id === input.field);
        if (!field) throw new CommandFailure('NOT_FOUND', 'No such setting on this item; equipment_fields lists the ids it has');
        if (!field.options) throw new CommandFailure('INVALID', 'That setting is a ' + field.kind + ', not a choice');
        const matches = matcher(input.query);
        return {
            field: field.id,
            value: field.value,
            ...page(
                field.options.filter(row => matches(row.label, row.value)).map(row => ({value: row.value, name: row.label})),
                input as Page
            )
        };
    }
    async function readModels(input: Record<string, unknown>) {
        const query = textOf(input.query).trim().toLowerCase();
        const items = await searchModelSources(await host.env.library(), host.env.works, {query, kind: input.kind}, 'canAttach');
        return page(items, {limit: 15, ...(input as Page)});
    }
    async function readSounds(input: Record<string, unknown>) {
        const matches = matcher(input.query);
        const options = audioCatalog(await loadAudioCatalog()).filter(option => option.kind === 'event' && matches(option.name, option.displayName));
        return page(
            options.map(option => ({name: option.name, label: option.displayName})),
            {limit: 15, ...(input as Page)}
        );
    }
    /** A read's answer, or its refusal in the shape a command's has. */
    async function answered(name: string, value: () => unknown): Promise<AssistantToolResult> {
        try {
            return toolDone(await value(), stepText(name));
        } catch (error) {
            if (error instanceof CommandFailure) return toolRefused(error.code, error.message, stepText(name));
            throw error;
        }
    }
    /** What settles a problem of the check, by the setting or thing it names. */
    function remedies({field: at}: EditorProblem): ProblemRemedy[] {
        const state = item(),
            field = at?.field ?? '',
            own = fields(state).find(row => row.id === field);
        if (own)
            return [
                {tool: setterOf[own.kind], args: {field}},
                {tool: 'equipment_reset', args: {fields: [field]}}
            ];
        const mount = /^behavior:(.*):\d+$/.exec(field)?.[1];
        if (mount) return [{tool: 'equipment_openBehavior', args: {mount}}];
        const target = /^part:(.*)$/.exec(field)?.[1];
        if (target)
            return [
                {tool: 'equipment_parts', args: {target}},
                {tool: 'equipment_setPart', args: {target}}
            ];
        switch (field) {
            case 'name':
                return [{tool: 'equipment_rename'}];
            case 'blockId':
                return [{tool: 'equipment_setBlockId'}];
            case 'template':
                return [{tool: 'equipment_read', args: {section: 'templates'}}, {tool: 'equipment_setTemplate'}];
            case 'modelAttachments':
                return [{tool: 'equipment_read', args: {section: 'parts'}}, {tool: 'equipment_setHost'}, {tool: 'equipment_removeObjects'}];
            case 'behaviors':
                return [{tool: 'equipment_read', args: {section: 'overview'}}];
            case 'recoil':
            case 'profiles':
            case 'tools':
                return [{tool: 'equipment_fields', args: {section: field}}, {tool: 'equipment_setNumber'}];
            case 'fireNoise':
            case 'amount':
                return [{tool: 'equipment_fields', args: {query: field}}, {tool: 'equipment_setNumber'}];
            default:
                return [];
        }
    }

    /** What a command touched: objects to select, or a setting to show in the inspector. */
    function touched(command: string, input: Record<string, unknown>, value: unknown): {select?: string[]; locate?: string} | null {
        switch (command) {
            case 'equipment.setNumber':
            case 'equipment.setSwitch':
            case 'equipment.setChoice':
            case 'equipment.setText':
            case 'equipment.setSounds':
            case 'equipment.setColor':
                return {locate: textOf(input.field)};
            case 'equipment.setPart':
            case 'equipment.setPose': {
                const target = textOf(input.target);
                return {select: target === 'item' || target === 'flashlight' ? [] : [target]};
            }
            case 'equipment.setLook': {
                const targets = listOf(input.targets),
                    parts = targets.filter(id => id !== 'whole');
                return parts.length ? {select: parts} : {select: [], locate: 'surface'};
            }
            case 'equipment.addModel':
                return {select: [textOf(recordOf(value).object)]};
            case 'equipment.setHost':
            case 'equipment.setReplaces':
            case 'equipment.setPartPoints':
            case 'equipment.setFollowNode':
                return {select: [textOf(input.object)]};
            case 'equipment.duplicateObjects':
                return {select: listOf(recordOf(value).objects)};
            case 'equipment.addProfile':
            case 'equipment.removeObjects':
                return {select: []};
            case 'equipment.mountBehavior':
            case 'equipment.removeBehaviors':
                return {locate: 'behaviors'};
            case 'equipment.reset': {
                const ids = listOf(input.fields);
                return ids.length === 1 && fields(item()).some(field => field.id === ids[0]) ? {locate: ids[0]!} : null;
            }
            default:
                return null;
        }
    }

    return {
        workshop: 'equipment',
        signal: host.signal,
        documentKey: () => host.documentKey,
        title: () => host.context().latest().name,
        // A value half typed in the inspector is the author's: commit it before the assistant edits.
        prepare: commitTypedInput,
        summary: async () => summary(),
        batch: (steps, group) => runPageBatch(equipmentCommands, host.context(), host.env, steps, {group}),
        backup: () => host.backup(),
        view: host.view,
        remedies,
        registry: equipmentAssistantTools.registry,
        run: workshopRun({
            spec: equipmentAssistantTools,
            reads: {
                equipment_read: input =>
                    toolDone(
                        input.section === 'overview'
                            ? overview(item())
                            : input.section === 'changes'
                              ? {items: changes(item())}
                              : input.section === 'templates'
                                ? {items: catalog.templates.map(template => ({id: template.id, name: template.name, kind: template.kind}))}
                                : parts(item()),
                        stepText('equipment_read')
                    ),
                equipment_fields: input => toolDone(readFields(input), stepText('equipment_fields')),
                equipment_options: input => answered('equipment_options', () => readOptions(input)),
                equipment_parts: input => answered('equipment_parts', () => readParts(input)),
                equipment_pieces: input =>
                    answered('equipment_pieces', () => partPieces(host.env, weapon(), textOf(input.slot), input.query, input as Page, host.signal)),
                equipment_models: async input => toolDone(await readModels(input), stepText('equipment_models')),
                equipment_sounds: async input => toolDone(await readSounds(input), stepText('equipment_sounds')),
                equipment_behaviors: input =>
                    answered('equipment_behaviors', () =>
                        mountableBehaviors(
                            equipmentBehaviorTarget(item(), host.documentKey),
                            input as unknown as Parameters<typeof mountableBehaviors>[1],
                            host.signal
                        )
                    ),
                equipment_performance: input => answered('equipment_performance', () => weaponPerformance(host.env, weapon(), input, host.signal)),
                equipment_usedIn: () => answered('equipment_usedIn', () => usedIn({kind: 'weapon', documentKey: host.documentKey})),
                equipment_downloadModel: async () => {
                    const line = stepText('equipment_downloadModel');
                    try {
                        return (await host.downloadModel())
                            ? toolDone({downloaded: true}, line)
                            : toolRefused('INVALID', 'Only a weapon has a model to download', line);
                    } catch (error) {
                        return toolRefused('FAILED', errorMessage(error), line);
                    }
                },
                equipment_openBehavior: input => {
                    const mount = textOf(input.mount),
                        state = item(),
                        document = behaviorDocument(state.behaviors, mount),
                        line = stepLine('equipment_openBehavior', input, state);
                    if (!document)
                        return toolRefused(
                            'NOT_FOUND',
                            'No behavior ' + mount + ' on this item; behaviors and flow in equipment_read overview list the mounts',
                            line
                        );
                    return openMountedBehavior(
                        {mount, behavior: document.id, name: behaviorDisplayName(document, undefined, state.name)},
                        host.context().openBehavior,
                        line,
                        host.signal
                    );
                }
            },
            line: (name, input) => stepLine(name, input, item()),
            unknown: () => stepText('unknown'),
            command: async (id, input, group) => {
                const run = await runPageCommandAsync(equipmentCommands, host.context(), host.env, id, input, {group});
                if (!run) return {ok: false, error: {code: 'FAILED', message: 'The editor did not take the change'}};
                if (run.ok) return run;
                const reason =
                    run.thrown instanceof Error
                        ? run.thrown.message
                        : run.error.code === 'INVALID' || run.error.code === 'NOT_FOUND'
                          ? run.error.message
                          : undefined;
                return {ok: false, error: run.error, reason};
            },
            show: async (id, input, value) => {
                const shown = touched(id, input, value);
                if (!shown) return null;
                const show = () => {
                    if (shown.select) host.context().select(shown.select.length ? shown.select : null);
                    if (shown.locate) host.locate(shown.locate);
                };
                show();
                await afterStepFrames(host.signal);
                return show;
            },
            thrown: (error, name, input) => ({line: stepLine(name, input, item()), reason: errorMessage(error)})
        })
    };
}
