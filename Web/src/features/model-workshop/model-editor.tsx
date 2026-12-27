import * as React from 'react';
import {Box, Boxes, Copy, Magnet, Maximize, Move, MousePointer2, Plus, RefreshCw, RotateCcw, Scaling, Trash2, Ungroup} from 'lucide-react';
import {flattenComposedModel, sealComposedModel, type ComposedModel} from '../../forge/composed-model.ts';
import type {ModelLibraryEntry} from '../../forge/model-parts-library.ts';
import {canonicalResourceJson} from '../../forge/json.ts';
import type {EditorContext, EditorDefinition} from '../../shared/editor/definition.ts';
import {useEditorDocumentSource} from '../../shared/editor/document.ts';
import {CommunityFields, publishToCommunity} from '../../shared/editor/export-destinations.tsx';
import {createCommunityDraft} from '../../shared/editor/community-draft.ts';
import type {SelectedObject} from '../../shared/editor/inspector.tsx';
import type {EditorProblem} from '../../shared/editor/problems.tsx';
import {EditorShell} from '../../shared/editor/shell.tsx';
import {UseInLevelButton} from '../../shared/editor/use-in-level.tsx';
import {t} from '../../shared/i18n/i18n.ts';
import {isKnownRemoved, removedResourceLine} from '../../shared/ui/removed-resources.tsx';
import type {ImportedModelSource} from '../../forge/composed-model.ts';
import {useLanguage} from '../../shared/i18n/use-language.ts';
import {Button, IconButton} from '../../shared/ui/button.tsx';
import {Empty} from '../../shared/ui/empty.tsx';
import {StatusPage} from '../../shared/ui/status-page.tsx';
import {SearchInput} from '../../shared/ui/search-input.tsx';
import {dismiss, notify} from '../../shared/ui/toast.tsx';
import {ToolbarButton, ToolbarSeparator} from '../../shared/ui/toolbar.tsx';
import {ViewportTools, ViewportViewBar} from '../../shared/ui/viewport-toolbar.tsx';
import {Kbd} from '../../shared/ui/kbd.tsx';
import {EmptyIllustration} from '../../shared/visual/empty-state.tsx';
import {modelSourcePlacementReason} from '../../shared/editor/model-source-availability.ts';
import {uniqueModelPartNames} from '../../forge/library-names.ts';
import {useModelPartNames} from '../../shared/render/model-attachment/model-part-copy.ts';
import {WhereUsed} from '../where-used/where-used-button.tsx';
import {ModelOutline, type ModelOutlineRow} from './model-outline.tsx';
import {ModelOverview} from './model-overview.tsx';
import {ModelPartPicker, modelPartState} from './model-workshop-picker.tsx';
import {ModelPartSettings} from './model-settings.tsx';
import {rotationDegrees} from './model-workshop-editing.ts';
import {entriesBySource, entryOfPart, rememberPart, useModelLibrary} from './model-workshop-library.ts';
import {createModelWorkSource, type ModelWorkSource} from './model-workshop-source.ts';
import {runModelCommand, runModelCommandAsync, runModelSteps, type ModelCommandRun} from './model-command-run.ts';
import {copiedSelection, copySelection} from '../../shared/editor/selection.ts';
import type {ModelCommandEnv} from './commands/model-command-context.ts';
import {ModelAssistantLink} from './model-assistant-link.tsx';
import {loadComposedModel} from '../../shared/storage/composed-models.ts';
import {ModelWorkshopStage, modelSnapStep, type ModelStageHandle, type ModelView, type ModelWorkshopTool} from './model-workshop-stage.tsx';

type Context = EditorContext<ComposedModel>;
type Vector = [number, number, number];
type Sizes = {selected: Vector | null; whole: Vector | null};
const toolIcons = {select: MousePointer2, translate: Move, rotate: RotateCcw, scale: Scaling} as const;
const toolKeys = ['select', 'translate', 'rotate', 'scale'] as const;
const views = ['perspective', 'top', 'front', 'side'] as const satisfies readonly ModelView[];
/** 零件超过这么多时左栏才出现搜索。 */
const SEARCH_FROM = 30;
const sizeText = (size: Vector) => size.map(value => value.toFixed(2)).join('×') + ' m';

interface Ui {
    stage: React.RefObject<ModelStageHandle | null>;
    /** What the work's commands read: the part catalogue, the viewport's placement and boxes, the saved works. */
    env: ModelCommandEnv;
    tool: ModelWorkshopTool;
    setTool: (tool: ModelWorkshopTool) => void;
    snap: boolean;
    setSnap: (snap: boolean) => void;
    /** 移动吸附步长（米），按选中零件大小定。 */
    snapStep: number;
    library: readonly ModelLibraryEntry[];
    libraryStatus: 'loading' | 'ready' | 'error';
    retryLibrary: () => void;
    failed: readonly string[];
    setFailed: (ids: readonly string[]) => void;
    pickerOpen: boolean;
    setPickerOpen: (open: boolean) => void;
    previewNote: string | null;
    setPreviewNote: (note: string | null) => void;
    setSizes: (sizes: Sizes) => void;
    onPicture: () => void;
}

const partId = (run: ModelCommandRun | null) => (run?.ok ? String((run.value as {part: string}).part) : null);
/** 新零件贴在选中零件旁边（没有选中时放在视口中心对着的地面点），加入后选中它并切到移动工具。 */
function addNativePart(context: Context, ui: Pick<Ui, 'env' | 'setTool'>, entry: ModelLibraryEntry): boolean {
    const id = partId(runModelCommand(context, ui.env, 'model.addPart', {part: entry.id}));
    if (!id) return false;
    context.seal();
    context.select(id);
    ui.setTool('translate');
    rememberPart(entry.id);
    return true;
}
function addNestedWork(context: Context, ui: Pick<Ui, 'env' | 'setTool'>, work: ComposedModel): boolean {
    void runModelCommandAsync(context, ui.env, 'model.addWork', {work: work.reference.id}).then(run => {
        const id = partId(run);
        if (!id) {
            if (run && !run.ok) notify(t('modelWorkshop.nestedInvalid', {reason: run.error.message}), {id: 'model-nested-invalid'});
            return;
        }
        context.seal();
        context.select(id);
        ui.setTool('translate');
    });
    return true;
}
/** Alt+方向键：选中的零件整体移一步（一步是吸附步长，Shift 十步），一次撤销。 */
function nudgeParts(context: Context, ui: Pick<Ui, 'env' | 'snapStep'>, delta: readonly number[]) {
    const steps = context.selection.flatMap(id => {
        const part = context.latest().parts.find(row => row.id === id);
        return part
            ? [{command: 'model.movePart', args: {part: id, position: part.transform.position.map((value, axis) => value + delta[axis]! * ui.snapStep)}}]
            : [];
    });
    if (steps.length && runModelSteps(context, ui.env, steps)?.ok) context.seal();
}
/** 选中的零件编成一组（位姿不变）。 */
function groupParts(context: Context, env: ModelCommandEnv) {
    const name = t('modelWorkshop.newGroupName', {number: (context.document.groups?.length ?? 0) + 1});
    if (runModelCommand(context, env, 'model.group', {parts: [...context.selection], name})?.ok) context.seal();
}
/** 选中的零件所在的组，选中项里出现的各解开一次。 */
const selectedGroups = (context: Context) => [
    ...new Set(context.document.parts.filter(part => context.selection.includes(part.id)).flatMap(part => (part.group ? [part.group] : [])))
];
function ungroupParts(context: Context, env: ModelCommandEnv) {
    const steps = selectedGroups(context).map(group => ({command: 'model.ungroup', args: {group}}));
    if (steps.length && runModelSteps(context, env, steps)?.ok) context.seal();
}
/** 复制这些零件（默认是全部选中的），复制出来的成为新的选中。 */
function duplicateParts(context: Context, env: ModelCommandEnv, ids: readonly string[] = context.selection) {
    const copies = ids.map(id => partId(runModelCommand(context, env, 'model.duplicatePart', {part: id}))).filter((id): id is string => !!id);
    if (copies.length) {
        context.seal();
        context.select(copies);
    }
}
/** 删除全部选中的零件；一次撤销全部回来。 */
function removeParts(context: Context, env: ModelCommandEnv) {
    if (context.selection.length && runModelCommand(context, env, 'model.removeParts', {parts: [...context.selection]})?.ok) {
        context.seal();
        context.select(null);
    }
}

/** 顶栏的作品名：点一下就能改，这是唯一的改名处；回车或失焦写入，Esc 放弃。 */
function WorkName({context, env}: {context: Context; env: ModelCommandEnv}) {
    const value = context.document.name,
        [text, setText] = React.useState(value);
    React.useEffect(() => setText(value), [value]);
    const done = () => {
        const next = text.trim();
        if (!next) {
            setText(value);
            return;
        }
        if (next !== value && runModelCommand(context, env, 'model.rename', {name: next})?.ok) context.seal();
    };
    return (
        <input
            data-model-name=""
            aria-label={t('modelWorkshop.name')}
            value={text}
            size={Math.max(6, Math.min(28, text.length + 1))}
            onChange={event => setText(event.currentTarget.value)}
            onBlur={done}
            onKeyDown={event => {
                if (event.key === 'Enter') event.currentTarget.blur();
                if (event.key === 'Escape') {
                    event.preventDefault();
                    event.stopPropagation();
                    setText(value);
                    event.currentTarget.blur();
                }
            }}
            className="h-7 min-w-0 truncate rounded-control border border-transparent bg-transparent px-1.5 font-medium text-fg-1 outline-none hover:border-line focus-visible:border-accent focus-visible:bg-raised"
        />
    );
}

/** 导入零件的名字来自引用快照；模型被删后写明。 */
const importedPartName = (source: ImportedModelSource) => {
    const name = source.snapshot?.name || t('modelWorkshop.importedPart');
    return isKnownRemoved(source.reference.id) ? removedResourceLine({kind: 'model', name}) : name;
};

export function ModelEditor({id, back}: {id: string; back: {label: string; run: () => void}}) {
    const language = useLanguage();
    const stage = React.useRef<ModelStageHandle | null>(null);
    // useEditorDocumentSource keeps the instance stable but types it as the plain document source.
    const source = useEditorDocumentSource<ComposedModel>(
        () => createModelWorkSource(id, {capture: () => stage.current?.capture() ?? Promise.reject(Error(t('modelWorkshop.previewUnavailable')))}),
        [id]
    ) as ModelWorkSource;
    React.useEffect(() => source.attach(), [source]);
    const {library, status: libraryStatus, retry: retryLibrary} = useModelLibrary();
    const naming = useModelPartNames();
    const [tool, setTool] = React.useState<ModelWorkshopTool>('select');
    const [snap, setSnap] = React.useState(true);
    const [failed, setFailed] = React.useState<readonly string[]>([]);
    const [pickerOpen, setPickerOpen] = React.useState(false);
    const [previewNote, setPreviewNote] = React.useState<string | null>(null);
    const [sizes, setSizesState] = React.useState<Sizes>({selected: null, whole: null});
    // 拖动时每帧都会报尺寸；读数只到厘米，没变就不重画。
    const setSizes = React.useCallback(
        (next: Sizes) =>
            setSizesState(previous => {
                const text = (value: Sizes) => [value.selected, value.whole].map(size => (size ? sizeText(size) : '')).join('|');
                return text(previous) === text(next) ? previous : next;
            }),
        []
    );
    const [query, setQuery] = React.useState('');
    const [communityDraft] = React.useState(createCommunityDraft);
    const bySource = React.useMemo(() => entriesBySource(library), [library]);

    // 零件名：来源名，重名自动加序号。describe 在每次作品变化时都会问，所以同一份零件表只算一次。
    const labelsFor = React.useMemo(() => {
        let last: {parts: unknown; value: ReadonlyMap<string, string>} | null = null;
        return (model: ComposedModel): ReadonlyMap<string, string> => {
            if (last && last.parts === model.parts) return last.value;
            const value = uniqueModelPartNames(
                model.parts.map(part => ({
                    id: part.id,
                    name:
                        part.source.kind === 'native'
                            ? naming.sourceName(part.source)
                            : part.source.kind === 'room-part'
                              ? part.source.locator.selection.childPath.at(-1)!
                              : importedPartName(part.source)
                }))
            );
            last = {parts: model.parts, value};
            return value;
        };
    }, [naming.status, naming.sourceName, language]);

    const snapStep = modelSnapStep(sizes.selected);
    const env = React.useMemo<ModelCommandEnv>(() => {
        const entries = new Map(library.map(entry => [entry.id, entry]));
        return {
            entry: id => entries.get(id),
            placement: () => stage.current?.placement() ?? null,
            box: id => stage.current?.box(id) ?? null,
            loadWork: loadComposedModel
        };
    }, [library]);
    const [lifetime] = React.useState(() => new AbortController());
    React.useEffect(() => () => lifetime.abort(), [lifetime]);
    const ui: Ui = React.useMemo(
        () => ({
            stage,
            env,
            tool,
            setTool,
            snap,
            setSnap,
            snapStep,
            library,
            libraryStatus,
            retryLibrary,
            failed,
            setFailed,
            pickerOpen,
            setPickerOpen,
            previewNote,
            setPreviewNote,
            setSizes,
            onPicture: () => source.pictureIfMissing()
        }),
        [env, tool, snap, snapStep, library, libraryStatus, retryLibrary, failed, pickerOpen, previewNote, source]
    );

    const definition = React.useMemo<EditorDefinition<ComposedModel>>(
        () => ({
            kind: 'model',
            label: t('site.model-workshop'),
            back,
            name: model => model.name,
            document: source,
            breadcrumb: context => <WorkName context={context} env={env} />,
            toolbar: context => {
                const placementSource = {kind: 'composed' as const, reference: context.document.reference, snapshot: context.document};
                const placementReason = context.document.parts.length ? modelSourcePlacementReason(placementSource, library) : t('modelWorkshop.noPartYet');
                // 「放进关卡…」挂在工具条里（浮层关上后选关对话框仍在），由外壳的位置槽画进「用在哪」浮层底部。
                return (
                    <>
                        <WhereUsed target={{kind: 'model', referenceId: context.document.reference.id}} />
                        <UseInLevelButton
                            selection={context.selection}
                            disabledReason={placementReason}
                            prepare={async () => {
                                const reason = modelSourcePlacementReason(placementSource, library);
                                if (reason) throw Error(reason);
                                await source.save();
                                const stored = source.stored();
                                if (source.saveState().status !== 'saved' || !stored) throw Error(t('modelWorkshop.saveInvalid'));
                                return {kind: 'model' as const, ...stored.reference, name: stored.name};
                            }}
                        />
                    </>
                );
            },
            check: model => modelProblems(model, labelsFor(model), bySource),
            describe: (model, partId) => {
                const part = model.parts.find(row => row.id === partId);
                return part ? {type: t('modelWorkshop.part'), name: labelsFor(model).get(partId) ?? partId} : null;
            },
            header: context => {
                const part = context.document.parts.find(row => row.id === context.selection.at(-1));
                if (!part) return null;
                const entry = entryOfPart(bySource, part),
                    name = labelsFor(context.document).get(part.id) ?? part.id;
                const facts: string[] = [];
                if (entry) facts.push(modelPartState(entry));
                const group = context.document.groups?.find(row => row.id === part.group);
                if (group) facts.push(group.name);
                return {
                    type: t('modelWorkshop.part'),
                    name,
                    facts,
                    icon: <Box />,
                    menu: [
                        ...(group
                            ? [
                                  {
                                      id: 'select-group',
                                      label: t('modelWorkshop.selectGroup'),
                                      icon: <Boxes />,
                                      run: () => context.select(context.document.parts.filter(row => row.group === group.id).map(row => row.id))
                                  },
                                  {
                                      id: 'ungroup',
                                      label: t('modelWorkshop.ungroup'),
                                      icon: <Ungroup />,
                                      run: () => {
                                          if (runModelCommand(context, env, 'model.ungroup', {group: group.id})?.ok) context.seal();
                                      }
                                  }
                              ]
                            : []),
                        {
                            id: 'duplicate',
                            label: t('modelWorkshop.duplicate'),
                            icon: <Copy />,
                            shortcut: 'Ctrl+D',
                            run: () => duplicateParts(context, env)
                        },
                        {id: 'remove', label: t('modelWorkshop.remove'), icon: <Trash2 />, danger: true, run: () => removeParts(context, env)}
                    ]
                } satisfies SelectedObject;
            },
            library: [
                {
                    id: 'outline',
                    label: t('modelWorkshop.outline'),
                    icon: <Boxes />,
                    actions: () => (
                        <IconButton size="icon-sm" label={t('modelWorkshop.addPart')} icon={<Plus />} data-model-add="" onClick={() => setPickerOpen(true)} />
                    ),
                    render: context => {
                        const labels = labelsFor(context.document),
                            hidden = notInGameParts(context.document, bySource);
                        const rows: ModelOutlineRow[] = context.document.parts.map(part => ({
                            id: part.id,
                            name: labels.get(part.id) ?? part.id,
                            notInGame: hidden.has(part.id),
                            thumbnail: (() => {
                                const entry = entryOfPart(bySource, part);
                                return entry ? '/' + entry.preview.thumbnail : null;
                            })()
                        }));
                        return (
                            <ModelOutline
                                context={context}
                                rows={rows}
                                failed={new Set(failed)}
                                query={context.document.parts.length > SEARCH_FROM ? query : ''}
                                onDuplicate={() => duplicateParts(context, env)}
                                onRemove={() => removeParts(context, env)}
                            />
                        );
                    }
                }
            ],
            assistant: context => (
                <ModelAssistantLink
                    context={context}
                    env={env}
                    signal={lifetime.signal}
                    library={library}
                    names={labelsFor}
                    frame={() => stage.current?.frame(true)}
                />
            ),
            librarySearch: context =>
                context.document.parts.length > SEARCH_FROM ? (
                    <SearchInput
                        value={query}
                        onValueChange={setQuery}
                        label={t('modelWorkshop.searchOutline')}
                        placeholder={t('modelWorkshop.searchOutline')}
                        shortcutKey="/"
                        clearLabel={t('modelWorkshop.clearSearch')}
                    />
                ) : undefined,
            inspector: context => {
                const part = context.document.parts.find(row => row.id === context.selection.at(-1));
                const selected = context.document.parts.filter(row => context.selection.includes(row.id));
                return part
                    ? [
                          {
                              id: 'settings',
                              render: () => (
                                  <ModelPartSettings context={context} env={env} part={part} selected={selected} names={labelsFor(context.document)} />
                              )
                          }
                      ]
                    : [{id: 'settings', render: () => <ModelOverview context={context} library={library} libraryStatus={libraryStatus} />}];
            },
            viewport: context => <ModelViewport context={context} ui={ui} />,
            commands: context => {
                const part = context.document.parts.find(row => row.id === context.selection.at(-1)),
                    group = t('modelWorkshop.tools');
                const none = part ? undefined : t('modelWorkshop.noPart');
                return [
                    {
                        id: 'model.duplicate',
                        label: t('modelWorkshop.duplicate'),
                        group,
                        shortcuts: ['Ctrl+D'],
                        disabledReason: none,
                        run: () => duplicateParts(context, env)
                    },
                    {
                        id: 'model.remove',
                        label: t('modelWorkshop.remove'),
                        group,
                        shortcuts: ['Delete', 'Backspace'],
                        disabledReason: none,
                        run: () => removeParts(context, env)
                    },
                    {
                        id: 'model.selectAll',
                        label: t('editorShell.viewportRow.selectAll'),
                        group,
                        shortcuts: ['Ctrl+A'],
                        run: () => context.select(context.document.parts.map(row => row.id))
                    },
                    {
                        id: 'model.copy',
                        label: t('editorShell.viewportRow.copy'),
                        group,
                        shortcuts: ['Ctrl+C'],
                        disabledReason: none,
                        run: () => copySelection('model', context.selection)
                    },
                    {
                        id: 'model.paste',
                        label: t('editorShell.viewportRow.paste'),
                        group,
                        shortcuts: ['Ctrl+V'],
                        disabledReason: copiedSelection('model').length ? undefined : t('modelWorkshop.noPart'),
                        run: () => {
                            const existing = new Set(context.document.parts.map(row => row.id));
                            duplicateParts(
                                context,
                                env,
                                copiedSelection('model').filter(id => existing.has(id))
                            );
                        }
                    },
                    {
                        id: 'model.group',
                        label: t('modelWorkshop.group'),
                        group,
                        shortcuts: ['Ctrl+G'],
                        disabledReason: context.selection.length > 1 ? undefined : t('modelWorkshop.needTwoParts'),
                        run: () => groupParts(context, env)
                    },
                    {
                        id: 'model.ungroup',
                        label: t('modelWorkshop.ungroup'),
                        group,
                        shortcuts: ['Ctrl+Shift+G'],
                        disabledReason: selectedGroups(context).length ? undefined : t('modelWorkshop.noGroup'),
                        run: () => ungroupParts(context, env)
                    },
                    {
                        id: 'model.frame',
                        label: t('modelWorkshop.framePart'),
                        group,
                        shortcuts: ['F'],
                        disabledReason: none,
                        run: () => stage.current?.frame(true)
                    },
                    {id: 'model.frameAll', label: t('modelWorkshop.frameAll'), group, shortcuts: ['Home'], run: () => stage.current?.frame(false)},
                    {
                        id: 'model.cancelTool',
                        label: t('modelWorkshop.cancelTool'),
                        group,
                        shortcuts: ['Escape'],
                        disabledReason: tool === 'select' ? t('modelWorkshop.noTool') : undefined,
                        run: () => setTool('select')
                    },
                    ...toolKeys.map((value, index) => ({
                        id: 'model.tool.' + value,
                        label: t('modelWorkshop.tool.' + value),
                        group,
                        shortcuts: [['Q', 'W', 'E', 'R'][index]!],
                        disabledReason: value !== 'select' && !part ? t('modelWorkshop.noPart') : undefined,
                        run: () => setTool(value)
                    }))
                ];
            },
            export: {
                steps: () => [],
                destinations: {
                    backup: {
                        run: async model => {
                            await (await import('./model-assistant.ts')).downloadModelBackup(model);
                        }
                    },
                    community: {
                        details: model => (
                            <CommunityFields draft={communityDraft} item={() => ({id: model.reference.id, kind: 'model', name: model.name, project: model})} />
                        ),
                        check: model => modelProblems(model, labelsFor(model), bySource),
                        run: async model => {
                            const sealed = await sealComposedModel(model);
                            await publishToCommunity(communityDraft, {id: sealed.reference.id, kind: 'model', name: sealed.name, project: sealed});
                        }
                    }
                }
            },
            status: context => (
                <>
                    <span>{t('modelWorkshop.selectedCount', {count: context.selection.length})}</span>
                    {sizes.selected && <span data-readout="selected">{sizeText(sizes.selected)}</span>}
                    {sizes.whole && <span data-readout="whole">{t('modelWorkshop.wholeSize', {size: sizeText(sizes.whole)})}</span>}
                    <span data-readout="snap">{snap ? t('modelWorkshop.snapStep', {value: snapStep}) : t('modelWorkshop.snapOff')}</span>
                </>
            )
        }),
        [
            source,
            back,
            naming.status,
            language,
            labelsFor,
            bySource,
            failed,
            tool,
            snap,
            library,
            libraryStatus,
            communityDraft,
            ui,
            env,
            lifetime,
            sizes,
            query
        ]
    );

    return <EditorShell definition={definition} className="model-editor" />;
}

/** 哪些原版零件还没过游戏内探针；零件表还没读到时一个也不算。 */
function notInGameParts(model: ComposedModel, entries: ReadonlyMap<string, ModelLibraryEntry>): ReadonlySet<string> {
    const hidden = new Set<string>();
    if (!entries.size || !model.parts.length) return hidden;
    let flat: ReturnType<typeof flattenComposedModel>['parts'];
    try {
        flat = flattenComposedModel(model).parts;
    } catch {
        return hidden;
    }
    for (const leaf of flat) {
        if (entries.get(canonicalResourceJson({resource: leaf.resource, selection: leaf.selection}))?.availability !== 'game-ready')
            hidden.add(leaf.authorPath[1]!);
    }
    return hidden;
}

/** 问题：名字空了拦导出；进游戏后不会显示的零件逐个说清，但不拦导出（游戏里本来就还没验证）。 */
function modelProblems(model: ComposedModel, labels: ReadonlyMap<string, string>, entries: ReadonlyMap<string, ModelLibraryEntry>): EditorProblem[] {
    const problems: EditorProblem[] = [];
    if (!model.name.trim()) problems.push({id: 'name', severity: 'blocker', message: t('modelWorkshop.nameMissing')});
    const hiddenByPart = notInGameParts(model, entries);
    for (const part of model.parts) {
        if (!hiddenByPart.has(part.id)) continue;
        const name = labels.get(part.id) ?? part.id;
        problems.push({
            id: 'game:' + part.id,
            severity: 'warning',
            message: t('modelWorkshop.notInGame', {name}),
            where: name,
            field: {object: part.id, page: 'settings', field: 'part'}
        });
    }
    return problems;
}

function ModelViewport({context, ui}: {context: Context; ui: Ui}) {
    const part = context.document.parts.find(row => row.id === context.selection.at(-1)) ?? null;
    const hasParts = context.document.parts.length > 0,
        phone = context.tier === 'phone';
    const ready = ui.libraryStatus === 'ready' || !hasParts;
    // 选中的零件没了或没选：非选择工具回到选择。
    React.useEffect(() => {
        if (!part && ui.tool !== 'select') ui.setTool('select');
    }, [part, ui.tool, ui.setTool]);
    React.useEffect(() => {
        if (ui.previewNote) notify(t('modelWorkshop.previewFailed', {reason: ui.previewNote}), {id: 'model-workshop-preview', type: 'warning'});
        else dismiss('model-workshop-preview');
    }, [ui.previewNote]);
    React.useEffect(() => () => dismiss('model-workshop-preview'), []);
    return (
        <section aria-label={t('modelWorkshop.preview')} className="@container relative size-full overflow-hidden bg-stage-3d" data-model-viewport="">
            {ready && (
                <ModelWorkshopStage
                    ref={ui.stage}
                    model={context.document}
                    library={ui.library}
                    selected={part?.id ?? null}
                    selection={context.selection}
                    tool={ui.tool}
                    onTool={ui.setTool}
                    onNudge={delta => nudgeParts(context, ui, delta)}
                    snap={ui.snap}
                    snapStep={ui.snapStep}
                    onMeasure={ui.setSizes}
                    onSelect={(partId, mode) => context.select(partId, mode)}
                    onTransform={(partId, transform) => {
                        const before = context.latest().parts.find(row => row.id === partId)?.transform;
                        if (!before) return;
                        const same = (a: readonly number[], b: readonly number[]) => a.every((value, index) => value === b[index]);
                        const args = {
                            part: partId,
                            ...(same(before.position, transform.position) ? {} : {position: [...transform.position]}),
                            ...(same(before.rotation, transform.rotation) ? {} : {rotation: rotationDegrees(transform.rotation)}),
                            ...(same(before.scale, transform.scale) ? {} : {scale: [...transform.scale]})
                        };
                        if (Object.keys(args).length > 1 && runModelCommand(context, ui.env, 'model.movePart', args)?.ok) context.seal();
                    }}
                    onStatus={ui.setPreviewNote}
                    onFailed={ui.setFailed}
                    onLoaded={ui.onPicture}
                />
            )}
            {ready && hasParts && !phone && (
                <ViewportTools
                    label={t('modelWorkshop.tools')}
                    value={ui.tool}
                    onValueChange={ui.setTool}
                    tools={toolKeys.map((value, index) => {
                        const Icon = toolIcons[value];
                        return {
                            value,
                            label: t('modelWorkshop.tool.' + value),
                            icon: <Icon />,
                            shortcut: 'QWER'[index]!,
                            disabled: value !== 'select' && !part
                        };
                    })}
                >
                    <ToolbarButton
                        render={
                            <Button
                                variant="ghost"
                                size="sm"
                                aria-pressed={ui.snap}
                                data-model-snap={ui.snap}
                                aria-label={t('modelWorkshop.snap')}
                                onClick={() => ui.setSnap(!ui.snap)}
                                className="aria-pressed:text-accent-ink"
                            >
                                <Magnet />
                                <span className="@max-[760px]:hidden">
                                    {ui.snap ? t('modelWorkshop.snapMetres', {value: ui.snapStep}) : t('modelWorkshop.snapOff')}
                                </span>
                            </Button>
                        }
                    />
                </ViewportTools>
            )}
            {ready && hasParts && (
                <ViewportViewBar label={t('modelWorkshop.view')}>
                    <ToolbarButton
                        render={
                            <Button variant="ghost" size="sm" data-model-frame-all="" onClick={() => ui.stage.current?.frame(false)}>
                                <Maximize />
                                <span className="@max-[760px]:sr-only">{t('modelWorkshop.wholeView')}</span>
                                <Kbd className="border-0 bg-transparent px-0 text-fg-3 shadow-none @max-[760px]:hidden">Home</Kbd>
                            </Button>
                        }
                    />
                    <ToolbarSeparator className="@max-[560px]:hidden" />
                    {views.map(view => (
                        <ToolbarButton
                            key={view}
                            render={
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    data-model-view-item={view}
                                    className="@max-[560px]:hidden"
                                    onClick={() => ui.stage.current?.view(view)}
                                >
                                    {t('modelWorkshop.views.' + view)}
                                </Button>
                            }
                        />
                    ))}
                </ViewportViewBar>
            )}
            {!hasParts && (
                <div className="pointer-events-none absolute inset-0 grid place-items-center p-6">
                    <Empty
                        icon={<EmptyIllustration art="model" tone="model" />}
                        title={t('modelWorkshop.assemblyEmpty')}
                        className="pointer-events-auto max-w-md"
                        actions={
                            phone ? undefined : (
                                <Button onClick={() => ui.setPickerOpen(true)} data-model-add-first="">
                                    <Plus />
                                    {t('modelWorkshop.addFirstPart')}
                                </Button>
                            )
                        }
                    />
                </div>
            )}
            {ui.libraryStatus === 'error' && hasParts && (
                <div className="absolute inset-0 z-10 bg-page/85 backdrop-blur-sm">
                    <StatusPage
                        size="area"
                        kind="failed"
                        title={t('modelWorkshop.libraryUnavailable')}
                        actions={
                            <Button onClick={ui.retryLibrary}>
                                <RefreshCw />
                                {t('modelWorkshop.retry')}
                            </Button>
                        }
                    />
                </div>
            )}
            <ModelPartPicker
                open={ui.pickerOpen}
                onOpenChange={ui.setPickerOpen}
                library={ui.library}
                libraryStatus={ui.libraryStatus}
                currentId={context.document.reference.id}
                onAddPart={entry => addNativePart(context, ui, entry)}
                onAddWork={work => addNestedWork(context, ui, work)}
            />
        </section>
    );
}
