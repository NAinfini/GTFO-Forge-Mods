import {flattenComposedModel, sealComposedModel, type ComposedModel} from '../../forge/composed-model.ts';
import type {ModelLibraryEntry} from '../../forge/model-parts-library.ts';
import {canonicalResourceJson, errorMessage} from '../../forge/json.ts';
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
    type AssistantWorkshop
} from '../../shared/editor/assistant/assistant-workshop.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {listComposedModels} from '../../shared/storage/composed-models.ts';
import {modelAssistantTools} from './commands/model-assistant-tools.ts';
import type {ModelCommandEnv} from './commands/model-command-context.ts';
import {base64Bytes, base64ToBytes} from '../../forge/base64.ts';
import {importGlbModel, importModelErrorText} from './model-import.ts';
import {runModelBatch, runModelCommandAsync} from './model-command-run.ts';
import {nestingRefusal, rotationDegrees} from './model-workshop-editing.ts';
import {entriesBySource, entryOfPart} from './model-workshop-library.ts';

// 模型工坊的聊天助手：模型的每次工具调用都是模型命令（和顶栏改名、右栏摆放与表面、视口拖动同一份执行），立即写进作品，
// 改到的零件随即选中并框在视口里，聊天里多一行短句。读工具只读，答案来自作品的最新样子。

export interface ModelAssistantHost {
    /** The editor's newest context (the shell makes a new one on every change). */
    context(): EditorContext<ComposedModel>;
    env: ModelCommandEnv;
    signal: AbortSignal;
    library(): readonly ModelLibraryEntry[];
    /** The part names the outline shows (source name, numbered when repeated). */
    names(model: ComposedModel): ReadonlyMap<string, string>;
    /** The library's name of a vanilla part, in the reader's language. */
    entryName(entry: ModelLibraryEntry): string;
    /** Frames the selected parts in the viewport. */
    frame(): void;
}

const round = (values: readonly number[]) => values.map(value => Math.round(value * 1000) / 1000);
const stepText = (key: string, values?: Record<string, unknown>) => t(('modelWorkshop.assistantStep.' + key) as never, values as never);

/** The export dialog's backup and site_backup: the model, sealed, as a backup file on this computer. */
export async function downloadModelBackup(model: ComposedModel) {
    const sealed = await sealComposedModel(model);
    const {downloadWorkBackup} = await import('../../shared/storage/all-backup.ts');
    await downloadWorkBackup({kind: 'model', model: sealed}, sealed.name);
}

export function createModelAssistant(host: ModelAssistantHost): AssistantWorkshop {
    const work = () => host.context().latest();
    const kindOf = (part: ComposedModel['parts'][number]) =>
        part.source.kind === 'imported' ? 'imported' : part.source.kind === 'room-part' ? 'room part' : 'vanilla';
    const partName = (model: ComposedModel, id: unknown) => host.names(model).get(textOf(id)) ?? stepText('somePart');
    const partsName = (model: ComposedModel, ids: unknown) => {
        const list = Array.isArray(ids) ? [...new Set(ids.map(textOf))] : [];
        return list.length === 1 ? partName(model, list[0]) : stepText('someParts', {count: list.length});
    };
    const libraryName = (id: unknown) => {
        const value = textOf(id);
        if (value.startsWith('work:')) return stepText('someModel');
        const entry = host.library().find(row => row.id === value);
        return entry ? host.entryName(entry) : stepText('somePart');
    };

    /** The step line of one call, in the author's words, never an id. `model` is the work before the call. */
    function stepLine(name: string, input: Record<string, unknown>, model: ComposedModel): string {
        switch (name) {
            case 'model_rename':
                return stepText(name, {name: textOf(input.name)});
            case 'model_addPart':
                return stepText(name, {name: libraryName(input.part)});
            case 'model_addWork':
                return stepText(name);
            case 'model_duplicatePart':
            case 'model_movePart':
            case 'model_resetPose':
                return stepText(name, {name: partName(model, input.part)});
            case 'model_removeParts':
            case 'model_setLook':
            case 'model_resetLook':
            case 'model_group':
                return stepText(name, {name: partsName(model, input.parts)});
            case 'model_align':
                return stepText(input.to ? 'model_alignTo' : 'model_alignOrigin', {name: partName(model, input.part), other: partName(model, input.to)});
            case 'model_read':
            case 'model_library':
            case 'model_ungroup':
                return stepText(name);
            default:
                return stepText('unknown');
        }
    }

    function summary(): string {
        const model = work(),
            names = host.names(model),
            selection = host.context().selection;
        const lines = [`Model "${model.name}". ${model.parts.length} parts.`];
        const rows = model.parts.map(
            part =>
                `- ${part.id}: ${names.get(part.id) ?? 'part'} (${kindOf(part)}) at ${round(part.transform.position).join(', ')}, rotation ${rotationDegrees(part.transform.rotation).join(', ')}, scale ${round(part.transform.scale).join(', ')}${part.appearance ? ', surface changed' : ''}`
        );
        lines.push(...rows);
        lines.push(
            selection.length
                ? `Selected: ${selection.slice(0, 8).join(', ')}${selection.length > 8 ? ` and ${selection.length - 8} more` : ''}.`
                : 'Nothing is selected.'
        );
        let body = lines.join('\n');
        if (body.length > summaryBytes) body = body.slice(0, summaryBytes) + '\n... more parts: use model_read';
        return `[Open work]\n${body}\n\n[Request]`;
    }

    async function read(input: Record<string, unknown>): Promise<AssistantToolResult> {
        const model = work(),
            names = host.names(model),
            entries = entriesBySource(host.library());
        let hidden = new Set<string>();
        try {
            hidden = new Set(
                flattenComposedModel(model)
                    .parts.filter(
                        leaf => entries.get(canonicalResourceJson({resource: leaf.resource, selection: leaf.selection}))?.availability !== 'game-ready'
                    )
                    .map(leaf => leaf.authorPath[1]!)
            );
        } catch {
            /* a work that cannot be flattened is reported part by part below */
        }
        let value: unknown;
        if (input.section === 'overview')
            value = {
                name: model.name,
                parts: model.parts.length,
                groups: (model.groups ?? []).map(group => ({id: group.id, name: group.name, parts: model.parts.filter(part => part.group === group.id).length}))
            };
        else {
            const offset = typeof input.offset === 'number' ? Math.max(0, input.offset) : 0,
                limit = Math.max(1, Math.min(100, typeof input.limit === 'number' ? input.limit : 40));
            value = {
                total: model.parts.length,
                offset,
                items: model.parts.slice(offset, offset + limit).map(part => {
                    const box = host.env.box(part.id),
                        entry = entryOfPart(entries, part);
                    return {
                        id: part.id,
                        name: names.get(part.id) ?? null,
                        kind: kindOf(part),
                        ...(part.group ? {group: part.group} : {}),
                        ...(entry ? {library: entry.id} : {}),
                        position: round(part.transform.position),
                        rotation: rotationDegrees(part.transform.rotation),
                        scale: round(part.transform.scale),
                        ...(part.appearance ? {surface: part.appearance} : {}),
                        showsInGame: !hidden.has(part.id),
                        ...(box ? {sizeMetres: round(box.max.map((value, axis) => value - box.min[axis]!))} : {})
                    };
                })
            };
        }
        return toolDone(value, stepText('model_read'));
    }

    async function library(input: Record<string, unknown>): Promise<AssistantToolResult> {
        const query = textOf(input.query).trim().toLowerCase(),
            limit = Math.min(40, typeof input.limit === 'number' ? input.limit : 15),
            current = work().reference.id;
        const matches = (...values: string[]) => !query || values.some(value => value.toLowerCase().includes(query));
        const vanilla =
            input.kind === 'mine'
                ? []
                : host
                      .library()
                      .filter(entry => matches(host.entryName(entry), entry.name, entry.id))
                      .map(entry => ({
                          id: entry.id,
                          kind: 'vanilla',
                          name: host.entryName(entry),
                          category: entry.category.split('/').at(-1),
                          canAdd: !!entry.source && entry.selectable,
                          showsInGame: entry.availability === 'game-ready'
                      }));
        const mine =
            input.kind === 'vanilla'
                ? []
                : (await listComposedModels()).models
                      .map(row => row.model)
                      .filter(model => model.reference.id !== current && matches(model.name))
                      .map(model => {
                          const refusal = model.parts.length ? nestingRefusal(model, current) : 'empty';
                          return {
                              id: model.reference.id,
                              kind: 'mine',
                              name: model.name,
                              parts: model.parts.length,
                              canAdd: !refusal,
                              ...(refusal ? {why: refusal} : {})
                          };
                      });
        const items = [...mine, ...vanilla];
        return toolDone({total: items.length, items: items.slice(0, limit)}, stepText('model_library'));
    }

    /** The model list's "Import model" (`importGlbModel`) on a file given as base64: a new saved one-part model, not added to the open work. */
    async function importGlb(input: Record<string, unknown>): Promise<AssistantToolResult> {
        const line = stepText('model_importGlb'),
            data = textOf(input.data),
            name = textOf(input.name).trim();
        if (!name) return toolRefused('BAD_ARGS', 'name is the file name, e.g. crate.glb', line);
        if (base64Bytes(data) < 0) return toolRefused('BAD_ARGS', 'data must be the whole .glb file as base64', line);
        try {
            const saved = await importGlbModel(new File([base64ToBytes(data)], /\.glb$/i.test(name) ? name : name + '.glb', {type: 'model/gltf-binary'}));
            return toolDone({work: saved.reference.id, name: saved.name, parts: saved.parts.length}, line);
        } catch (error) {
            const reason = importModelErrorText(error);
            return toolRefused('INVALID', reason, line, reason);
        }
    }

    /** What a command touched, for selecting and framing. */
    function touched(command: string, input: Record<string, unknown>, value: unknown): string[] | null {
        switch (command) {
            case 'model.addPart':
            case 'model.addWork':
            case 'model.duplicatePart':
                return [textOf(recordOf(value).part)];
            case 'model.movePart':
            case 'model.resetPose':
            case 'model.align':
                return [textOf(input.part)];
            case 'model.setLook':
            case 'model.resetLook':
            case 'model.group':
                return (input.parts as string[]).slice();
            case 'model.removeParts':
                return [];
            default:
                return null;
        }
    }

    return {
        workshop: 'model',
        signal: host.signal,
        documentKey: () => work().reference.id,
        title: () => work().name,
        // A name half typed in the top bar is the author's: commit it before the assistant edits.
        prepare: commitTypedInput,
        summary: async () => summary(),
        batch: (steps, group) => runModelBatch(host.context(), host.env, steps, {group}),
        backup: () => downloadModelBackup(work()),
        registry: modelAssistantTools.registry,
        run: workshopRun({
            spec: modelAssistantTools,
            reads: {model_read: read, model_library: library, model_importGlb: importGlb},
            line: (name, input) => stepLine(name, input, work()),
            unknown: () => stepText('unknown'),
            command: async (id, input, group) => {
                const run = await runModelCommandAsync(host.context(), host.env, id, input, {group});
                if (!run) return {ok: false, error: {code: 'FAILED', message: 'The editor did not take the change'}};
                return run.ok ? run : {ok: false, error: run.error, reason: run.thrown instanceof Error ? run.thrown.message : undefined};
            },
            show: async (id, input, value) => {
                const ids = touched(id, input, value);
                if (!ids) return null;
                host.context().select(ids.length ? ids : null);
                await afterStepFrames(host.signal);
                if (!ids.length) return null;
                host.frame();
                return () => {
                    host.context().select(ids);
                    host.frame();
                };
            },
            thrown: (error, name, input) => ({line: stepLine(name, input, work()), reason: errorMessage(error)})
        })
    };
}
