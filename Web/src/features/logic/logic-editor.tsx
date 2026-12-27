import {withContentIds} from '../../forge/content-ids.ts';
import {createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore} from 'react';
import {savedLevelWork} from '../../shared/editor/use-in-level-intent.ts';
import {Blocks, BookOpen, CircleAlert, Layers} from 'lucide-react';
import {getLanguage, t} from '../../shared/i18n/i18n.ts';
import {BehaviorDocumentReadError} from '../../forge/behavior-library.ts';
import {createListeners} from '../../forge/lib/listeners.ts';
import {behaviorNameLimit, graphDocumentRegistry, readGraphDocument, type GraphDocument} from '../../forge/graph-document.ts';
import {isBehaviorModule, type BehaviorModuleDefinition} from '../../forge/behavior-module.ts';
import {nodeCopy, nodeNames} from '../../forge/logic-node-copy.ts';
import {type DocumentStore} from '../../shared/storage/document-store.ts';
import type {EditorContext, EditorDefinition} from '../../shared/editor/definition.ts';
import type {EditorCommand} from '../../shared/editor/commands.ts';
import {documentStoreSource} from '../../shared/editor/document.ts';
import {useEditorShellInternals} from '../../shared/editor/shell.tsx';
import {notify} from '../../shared/ui/toast.tsx';
import {CommunityFields, PackFields, exportPack, publishToCommunity} from '../../shared/editor/export-destinations.tsx';
import {createCommunityDraft} from '../../shared/editor/community-draft.ts';
import {createPackDraft} from '../../shared/editor/content-pack-draft.ts';
import {loadBehaviorModules} from './behavior-module-store.ts';
import {BehaviorAssistantLink} from './logic-assistant-link.tsx';
import {LogicCanvas, LogicZoomStatus, kindLabel, useCanvasPlacement, type AddRequest} from './logic-canvas.tsx';
import {logicText as text} from './logic-copy.ts';
import {behaviorDisplayName} from '../../forge/behavior-name.ts';
import {logicErrorMessage} from './logic-errors.ts';
import {LazyTutorialBrowser} from './tutorials/tutorial-browser-lazy.tsx';
import {resourceEntriesVersion, subscribeResourceEntries} from './resource-data.ts';
import {BehaviorCheck, BehaviorWhole, LogicInspector, LogicModuleDialogs, logicInspectorHeader} from './logic-inspector.tsx';
import {useModuleEditing, type ModuleEditing} from './logic-module-changes.tsx';
import {OUTLINE_SEARCH_FROM, OutlinePanel, Page} from './logic-panels.tsx';
import {behaviorProblems, editorProblems, useBehaviorProblems} from './logic-problems.tsx';
import {behaviorHostNameKey, useBehaviorHostName} from './behavior-fit.ts';
import {logicShellText as shell} from './logic-shell-copy.ts';
import {LogicUsedWhere} from './logic-used-where.tsx';
import {useLogicWorkspace, type LogicWorkspaceState} from './logic-workspace.tsx';
import {behaviorCommands as behaviorRegistry} from './commands/behavior-commands.ts';
import {createBehaviorEnv} from './commands/behavior-command-context.ts';
import {runPageCommand} from '../../shared/editor/page-command-run.ts';

// 打开的一份行为（FORGE-FRAMEWORK §4.7）：共享编辑器外壳里的行为工坊。外壳管顶栏、撤销、检查、导出确认与分档布局；
// 这里给出定义：左栏「搭建」（大纲），中间的画布，右栏是选中卡片的设置，什么都没选时是作品概览。
// 加卡只有画布上的快速添加（A、双击、拖线到空白、大纲的「＋」）。画布的状态只在中间那一块里；左栏与右栏经 `bus` 读同一份。

/** 画布那一块交出来的东西：工作区与（打开的是模块时）模块的改动。 */
interface Workbench {
    ws: LogicWorkspaceState;
    module: ModuleEditing | null;
    /** The behavior as this editor opened it. */
    baseline: GraphDocument;
}

function createBus() {
    let value: Workbench | null = null;
    const {subscribe, emit} = createListeners();
    return {
        get: () => value,
        set(next: Workbench | null) {
            value = next;
            emit();
        },
        subscribe
    };
}

/** 页面这一层持有、编辑器各块共用的状态：各块登记的动作。 */
export interface LogicSession {
    key: string;
    signal: AbortSignal;
    bus: ReturnType<typeof createBus>;
    modules: BehaviorModuleDefinition[] | null;
    reloadModules: () => Promise<void>;
    fail: (error: unknown) => void;
    /** 页面的文件动作：新建、打开另一份、导入、从模板新建，与地址里的教程。 */
    files: {
        create: (document?: GraphDocument, tutorialId?: string, signal?: AbortSignal) => void | Promise<void>;
        open: (key: string) => void;
        importFile: () => void;
        template: (id?: string) => void;
        tutorialId?: string;
        exampleTutorialId?: string;
        selectTutorial?: (id: string | null) => void;
    };
    /** 画布那一块登记的「改作品」，导出发布时把模块身份写回用。 */
    edit: {current: ((document: GraphDocument) => void) | null};
    /** 画布那一块登记的快速添加：大纲的「＋」、命令面板与「可以改用」都从这里打开。 */
    add: {current: ((request?: AddRequest) => void) | null};
    /** 画布那一块登记的「缩放回 100%」：命令面板与按键（画布没有焦点时）从这里走。 */
    zoom: {current: (() => void) | null};
}

const SessionContext = createContext<LogicSession | null>(null);
export const LogicSessionProvider = SessionContext.Provider;
function useSession(): LogicSession {
    const value = useContext(SessionContext);
    if (!value) throw new Error('Behavior editor parts must render inside the behavior editor');
    return value;
}
function useWorkbench(): Workbench | null {
    const {bus} = useSession();
    return useSyncExternalStore(bus.subscribe, bus.get, bus.get);
}

/** 会话状态：页面为每份打开的行为建一份。 */
export function useLogicSession(key: string, signal: AbortSignal, files: LogicSession['files']): LogicSession {
    const [bus] = useState(createBus);
    const [modules, setModules] = useState<BehaviorModuleDefinition[] | null>(null);
    const [edit] = useState<LogicSession['edit']>(() => ({current: null})),
        [add] = useState<LogicSession['add']>(() => ({current: null})),
        [zoom] = useState<LogicSession['zoom']>(() => ({current: null}));
    const fail = (error: unknown) => {
        if (!signal.aborted) {
            console.warn('Behavior editor operation failed', error);
            notify(logicErrorMessage(error, bus.get()?.ws.document), {id: 'logic-error'});
        }
    };
    async function reloadModules() {
        try {
            const library = await loadBehaviorModules(signal);
            if (!signal.aborted) setModules(library);
        } catch (error) {
            fail(error);
        }
    }
    useEffect(() => {
        void reloadModules();
    }, [key]);
    return {
        key,
        signal,
        bus,
        modules,
        reloadModules,
        fail,
        files,
        edit,
        add,
        zoom
    };
}

// ---- 中间：画布 ----

function LogicViewport({context}: {context: EditorContext<GraphDocument>}) {
    const session = useSession(),
        internals = useEditorShellInternals();
    const document = context.document;
    const selected = context.selection.at(-1) ?? null;
    const reported = useRef<string | null>(null);
    const [baseline] = useState(document);
    /** 画布交回的新样子经 behavior.replaceDocument 读进作品；读不进来的报原错误，和原来一样的内容由外壳认出、不进撤销历史。 */
    function change(input: GraphDocument, merge?: string) {
        const failed = replaceBehavior(context, input, merge);
        if (failed) {
            session.fail(failed);
            return;
        }
        if (!merge) context.seal();
    }
    useEffect(() => {
        session.edit.current = next => change(next);
        return () => {
            session.edit.current = null;
        };
    });
    const ws = useCanvasPlacement(
        useLogicWorkspace({
            document,
            disabled: false,
            selected,
            onSelect: id => {
                reported.current = id;
                context.select(id);
            },
            onChange: change,
            onError: session.fail,
            signal: session.signal,
            onModulesSaved: () => void session.reloadModules(),
            onInspect: () => context.showPage('settings'),
            onOpenDocument: session.files.open
        })
    );
    const module = useModuleEditing(ws, baseline);
    useLayoutEffect(() => {
        session.bus.set({ws, module, baseline});
    });
    useEffect(() => () => session.bus.set(null), []);
    // 几张卡一起选中时把整组交给外壳：右栏抬头写主选中那张和「+N」，菜单作用于整组。单选由 onSelect 报告。
    const selectionKey = ws.selectedNodes.join('\n');
    useEffect(() => {
        if (ws.selectedNodes.length > 1) {
            reported.current = ws.selectedNodes.at(-1)!;
            context.select([...ws.selectedNodes]);
        }
    }, [selectionKey]);
    // 从别处选中（问题的「定位」、大纲）时把那张卡片移到眼前。
    useEffect(() => {
        if (selected && selected !== reported.current) ws.focusNode(selected);
        reported.current = selected;
    }, [selected]);
    const problems = useBehaviorProblems(document);
    return (
        <div className="flex size-full min-h-0 min-w-0 flex-col" data-page="logic" data-logic-center>
            <div className="logic-editing-area">
                <div className="relative flex min-h-0 min-w-0 flex-1">
                    <LogicCanvas
                        ws={ws}
                        problems={problems}
                        addRef={session.add}
                        zoomRef={session.zoom}
                        onUndo={redo => (redo ? internals.redo() : internals.undo())}
                        onUseTemplate={() => session.files.template()}
                        onOpenDocument={next => session.files.create({...next, id: crypto.randomUUID()})}
                    >
                        {ws.moduleBody && (
                            <div className="pointer-events-none absolute left-3 right-[196px] top-2.5 z-4 flex items-center gap-2 rounded-control border border-accent-line bg-chrome/88 px-2.5 py-1.5 text-ui-sm text-accent-ink max-[640px]:right-3">
                                <Layers className="size-[15px] shrink-0" />
                                <span className="min-w-0 truncate">{shell('moduleBand', {name: behaviorDisplayName(document)})}</span>
                            </div>
                        )}
                    </LogicCanvas>
                </div>
            </div>
            <LogicModuleDialogs ws={ws} />
        </div>
    );
}

/** 画布与右栏抬头的改动作为 behavior.replaceDocument 命令写进作品，和聊天、forge.batch 走同一个注册表。失败时返回原错误。 */
function replaceBehavior(context: EditorContext<GraphDocument>, document: GraphDocument, merge?: string): unknown {
    const env = createBehaviorEnv();
    const run = runPageCommand(behaviorRegistry, context, env, 'behavior.replaceDocument', {document}, merge ? {merge: 'logic:' + merge} : {});
    return run && !run.ok ? (env.raised ?? Error(run.error.message)) : null;
}

/** 顶栏的作品名：就地改名，这是改整份行为名字的唯一入口；没起名时显示按触发起的名字。 */
function BehaviorName({context}: {context: EditorContext<GraphDocument>}) {
    const document = context.document,
        shown = behaviorDisplayName(document);
    const [draft, setDraft] = useState<string | null>(null);
    const value = draft ?? document.name;
    const commit = () => {
        if (draft === null) return;
        const name = draft.trim();
        setDraft(null);
        if (name !== document.name) {
            runPageCommand(behaviorRegistry, context, createBehaviorEnv(), 'behavior.rename', {name}, {merge: 'logic:behavior-name'});
            context.seal();
        }
    };
    // The input is as wide as its text: an invisible copy of the text sizes the cell the input fills.
    return (
        <span className="inline-grid min-w-0 max-w-[32rem] text-ui font-medium">
            <span aria-hidden="true" className="invisible col-start-1 row-start-1 overflow-hidden whitespace-pre px-1.5">
                {value || shown}
            </span>
            <input
                aria-label={text('name')}
                data-logic-name=""
                maxLength={behaviorNameLimit}
                value={value}
                placeholder={shown}
                className="col-start-1 row-start-1 w-full min-w-0 truncate rounded-key border border-transparent bg-transparent px-1 py-0.5 text-fg-1 outline-none placeholder:text-fg-1 hover:border-line focus-visible:border-accent"
                onChange={event => setDraft(event.target.value)}
                onBlur={commit}
                onKeyDown={event => {
                    if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.currentTarget.blur();
                    else if (event.key === 'Escape') {
                        setDraft(null);
                        event.currentTarget.blur();
                    }
                }}
            />
        </span>
    );
}

// ---- 左栏 ----

/** 「搭建」：大纲。 */
function BuildPage({context}: {context: EditorContext<GraphDocument>}) {
    const session = useSession(),
        bench = useWorkbench();
    if (!bench) return null;
    return (
        <OutlinePanel
            ws={bench.ws}
            modules={session.modules}
            onPicked={() => context.reveal('viewport')}
            onAdd={() => {
                context.reveal('viewport');
                requestAnimationFrame(() => session.add.current?.());
            }}
        />
    );
}
/** 「教程」：和「搭建」并列的一页，教程目录或打开着的那一篇；选了哪一篇记在地址里。 */
function GuidePage({context}: {context: EditorContext<GraphDocument>}) {
    const session = useSession(),
        bench = useWorkbench();
    if (!bench) return null;
    const focus = (ids: readonly string[]) => {
        if (!ids.length) return;
        bench.ws.reveal({node: ids[0]!});
        context.reveal('viewport');
    };
    return (
        <Page data-logic-guide="">
            <div className="p-3 text-ui-sm leading-relaxed text-fg-2">
                <LazyTutorialBrowser
                    tutorialId={session.files.tutorialId}
                    onSelectTutorial={id => session.files.selectTutorial?.(id)}
                    onCreate={session.files.create}
                    signal={session.signal}
                    onError={session.fail}
                    exampleTutorialId={session.files.exampleTutorialId}
                    document={bench.ws.document}
                    nodeNames={bench.ws.names}
                    onFocusNodes={focus}
                />
            </div>
        </Page>
    );
}
/** 「问题」：顶栏「检查」打开的就是这一页，和导出确认读同一份检查；点一条定位到那张卡。 */
function ProblemsPage() {
    const bench = useWorkbench();
    if (!bench) return null;
    return <ProblemsList bench={bench} />;
}
function ProblemsList({bench}: {bench: Workbench}) {
    const problems = useBehaviorProblems(bench.ws.document);
    return (
        <Page data-logic-problems-page="">
            <div className="px-3 pt-1 pb-3">
                <BehaviorCheck ws={bench.ws} problems={problems} />
            </div>
        </Page>
    );
}
/** 打开的这份行为交给全站聊天的助手。 */
function AssistantLink({context}: {context: EditorContext<GraphDocument>}) {
    return <BehaviorAssistantLink context={context} session={useSession()} />;
}

// ---- 右栏 ----

function CardPage() {
    const session = useSession(),
        bench = useWorkbench();
    if (!bench) return null;
    return <CardInspector bench={bench} session={session} />;
}
/** The same check the problem page reads: a field waiting for its choice shows there as guidance, not as an error. */
function CardInspector({bench, session}: {bench: Workbench; session: LogicSession}) {
    const problems = useBehaviorProblems(bench.ws.document);
    return (
        <LogicInspector
            ws={bench.ws}
            problems={problems}
            onLocateCapability={id => locateCapability(session, id)}
            onConnect={from => session.add.current?.({from})}
        />
    );
}
/** 什么都没选：作品概览——挂在哪、要填的空、备注；模块还有版本与接口。 */
function OverviewPage() {
    const bench = useWorkbench();
    return bench && <BehaviorWhole ws={bench.ws} module={bench.module} fit />;
}

/** 「可以改用」：在画布上打开快速添加，搜出那张卡。 */
function locateCapability(session: LogicSession, id: string) {
    const capability = session.bus.get()?.ws.registry.getCapability(id);
    session.add.current?.({query: capability ? nodeCopy(capability).name : id});
}
/** 另存副本：新 id、名字后加「行为副本」，作为新的一份打开。 */
function copyDocument(session: LogicSession, document: GraphDocument) {
    const copy = structuredClone(document);
    copy.id = crypto.randomUUID();
    copy.name = behaviorDisplayName(document) + ' · ' + text('savedCopy');
    session.files.create(copy);
}

function describeNode(document: GraphDocument, id: string) {
    const node = document.graph.nodes.find(row => row.id === id);
    if (!node) return null;
    const registry = graphDocumentRegistry(document),
        capability = registry.getCapability(node.capabilityId);
    const name = nodeNames([node], capability => registry.getCapability(capability), document.layout.nodeNames).get(id) ?? id;
    return {type: capability ? kindLabel(capability.kind) : shell('kindModule'), name};
}

/** 行为编辑器的定义。`session` 在页面里建好，定义随打开的那一份行为（key）换。 */
export function useBehaviorDefinition(
    store: DocumentStore<GraphDocument>,
    key: string,
    session: LogicSession,
    onBack: () => void
): EditorDefinition<GraphDocument> {
    const resourcesVersion = useSyncExternalStore(subscribeResourceEntries, resourceEntriesVersion, resourceEntriesVersion);
    const source = useMemo(() => {
        const base = documentStoreSource(store, key);
        // 卡片清单读网站内置的发行清单：旧文件里带的清单不再读。
        return {
            ...base,
            async load(signal: AbortSignal) {
                try {
                    const value = await base.load(signal);
                    return readGraphDocument({...value, manifest: null});
                } catch (error) {
                    if (error instanceof BehaviorDocumentReadError) throw Error(logicErrorMessage(error), {cause: error});
                    throw error;
                }
            }
        };
    }, [store, key]);
    // The shell's Check and export list read the same live owner name as the canvas; selecting only the host keeps viewport updates from looping here.
    const host = useSyncExternalStore(
        session.bus.subscribe,
        () => session.bus.get()?.ws.document.layout.host,
        () => undefined
    );
    const hostName = useBehaviorHostName(host),
        hostKey = host && behaviorHostNameKey(host);
    const [pack] = useState(() => createPackDraft('behavior:' + key)),
        [community] = useState(createCommunityDraft);
    return useMemo<EditorDefinition<GraphDocument>>(
        () => ({
            kind: 'behavior',
            label: shell('homeTitle'),
            back: {label: shell('back'), run: onBack},
            name: document => behaviorDisplayName(document),
            breadcrumb: context => <BehaviorName context={context} />,
            document: source,
            toolbar: context =>
                !isBehaviorModule(context.document) &&
                context.tier !== 'phone' && (
                    <LogicUsedWhere
                        compact={context.tier === 'stack'}
                        target={{kind: 'behavior', documentId: context.document.id}}
                        prepare={async () => {
                            await source.save();
                            const document = await store.get(key);
                            if (!document || source.saveState().status !== 'saved') throw Error(t('useInLevel.missing'));
                            // The dialog names the behaviour as the canvas does: an unnamed one is called after its trigger, never left blank.
                            return savedLevelWork('behavior', key, behaviorDisplayName(document), document);
                        }}
                    />
                ),
            check: document =>
                editorProblems(
                    behaviorProblems(document, null, null, document.layout.host && behaviorHostNameKey(document.layout.host) === hostKey ? hostName : undefined)
                ),
            describe: describeNode,
            library: [
                {id: 'outline', label: shell('panelOutline'), icon: <Blocks />, render: context => <BuildPage context={context} />},
                {
                    id: 'problems',
                    label: shell('panelProblems'),
                    icon: <CircleAlert />,
                    render: () => <ProblemsPage />,
                    badge: context => {
                        const errors = context.problems.filter(row => row.severity === 'blocker').length,
                            warnings = context.problems.filter(row => row.severity === 'warning').length;
                        return errors ? {count: errors, kind: 'problems', tone: 'danger'} : warnings ? {count: warnings, kind: 'problems', tone: 'warn'} : null;
                    }
                },
                {id: 'guide', label: shell('panelGuide'), icon: <BookOpen />, render: context => <GuidePage context={context} />}
            ],
            assistant: context => <AssistantLink context={context} />,
            checkPanel: 'problems',
            header: context =>
                context.selection.length
                    ? logicInspectorHeader({
                          document: context.document,
                          selection: context.selection,
                          ws: () => session.bus.get()?.ws,
                          module: () => session.bus.get()?.module,
                          edit: (change, merge) => {
                              const failed = replaceBehavior(context, change(context.latest()), merge);
                              if (failed) session.fail(failed);
                          },
                          seal: context.seal,
                          onLocateCapability: id => locateCapability(session, id),
                          onCopy: () => copyDocument(session, context.document)
                      })
                    : null,
            inspector: context => [{id: 'settings', render: () => (context.selection.length ? <CardPage /> : <OverviewPage />)}],
            viewport: context => <LogicViewport context={context} />,
            commands: context => behaviorCommands(context, session),
            export: {
                packTest: true,
                steps: () => [],
                keepContentIds: withContentIds,
                destinations: {
                    backup: {
                        run: async document => {
                            await (await import('./logic-assistant.ts')).downloadBehaviorBackup(key, document);
                        }
                    },
                    pack: {
                        identity: document => ({draft: pack, itemName: behaviorDisplayName(document), domain: 'behavior'}),
                        details: document => (
                            <PackFields
                                draft={pack}
                                itemName={behaviorDisplayName(document)}
                                domain="behavior"
                                build={async identity =>
                                    (await import('./behavior-content-pack.ts')).exportBehaviorContentPack({...identity, document, language: getLanguage()})
                                }
                            />
                        ),
                        run: async document =>
                            exportPack(pack, behaviorDisplayName(document), isBehaviorModule(document) ? 'behavior-module' : 'behavior', async identity =>
                                (await import('./behavior-content-pack.ts')).exportBehaviorContentPack({...identity, document, language: getLanguage()})
                            )
                    },
                    community: {
                        details: document => (
                            <CommunityFields
                                draft={community}
                                packDraft={pack}
                                item={() => ({
                                    id: key,
                                    kind: isBehaviorModule(document) ? 'behavior-module' : 'behavior',
                                    name: behaviorDisplayName(document),
                                    project: document,
                                    sourceDocumentId: key
                                })}
                                build={async identity =>
                                    (await import('./behavior-content-pack.ts')).exportBehaviorContentPack({...identity, document, language: getLanguage()})
                                }
                            />
                        ),
                        run: async document => {
                            await publishToCommunity(
                                community,
                                {
                                    id: key,
                                    kind: isBehaviorModule(document) ? 'behavior-module' : 'behavior',
                                    name: behaviorDisplayName(document),
                                    project: structuredClone(document),
                                    sourceDocumentId: key
                                },
                                session.signal
                            );
                        }
                    }
                }
            },
            status: context => <BehaviorStatus context={context} />
        }),
        [source, session, onBack, key, hostName, hostKey, resourcesVersion, session.files.tutorialId]
    );
}

/** 状态栏：几张卡片几条连线、选中几张与缩放。 */
function BehaviorStatus({context}: {context: EditorContext<GraphDocument>}) {
    const bench = useWorkbench(),
        document = context.document;
    const module = bench?.module;
    return (
        <>
            <span>{shell('statusNodes', {nodes: String(document.graph.nodes.length), edges: String(document.graph.edges.length)})}</span>
            {bench && bench.ws.selectedNodes.length > 1 && (
                <span className="max-[760px]:hidden">{shell('selectionCount', {count: String(bench.ws.selectedNodes.length)})}</span>
            )}
            {!!module?.changes.length && <span className="text-warn">{shell('statusUnsaved', {count: String(module.changes.length)})}</span>}
            <LogicZoomStatus />
        </>
    );
}

/** 行为编辑器自己的命令：进 Ctrl+K 与「?」表。按键由画布自己处理，这里只登记名字。 */
function behaviorCommands(context: EditorContext<GraphDocument>, session: LogicSession): EditorCommand[] {
    const ws = () => session.bus.get()?.ws;
    const selected = context.selection.length > 0,
        document = context.document,
        none = shell('nothingSelected');
    const file = shell('groupFile'),
        edit = shell('groupEdit'),
        view = shell('groupView');
    return [
        {
            id: 'logic.add',
            label: shell('addCard'),
            group: edit,
            shortcuts: ['A'],
            run: () => {
                context.reveal('viewport');
                requestAnimationFrame(() => session.add.current?.());
            }
        },
        {id: 'logic.copy', label: text('copy'), group: file, run: () => copyDocument(session, document)},
        {id: 'logic.select-all', label: shell('selectAll'), group: edit, run: () => ws()?.selectAll()},
        {id: 'logic.duplicate', label: text('duplicateNodes'), group: edit, disabledReason: selected ? undefined : none, run: () => ws()?.duplicate()},
        {id: 'logic.group', label: shell('addFrame'), group: edit, disabledReason: selected ? undefined : none, run: () => ws()?.groupSelection()},
        {
            id: 'logic.module',
            label: shell('moduleFromSelection'),
            group: edit,
            disabledReason: selected ? undefined : none,
            run: () => ws()?.setModuleDialog('save')
        },
        {
            id: 'logic.delete',
            label: text('delete'),
            variant: 'danger',
            group: edit,
            disabledReason: selected ? undefined : none,
            run: () => ws()?.removeSelection()
        },
        {id: 'logic.arrange', label: shell('arrange'), group: edit, run: () => ws()?.arrange()},
        {id: 'logic.fit', label: shell('fit'), group: view, run: () => ws()?.fitGraph()},
        // 搜索框只在卡片多时才有；按键先把大纲页带出来再把光标放进去。
        {
            id: 'logic.search',
            label: shell('outlineSearch'),
            group: view,
            shortcuts: ['Ctrl+F', '/'],
            disabledReason: document.graph.nodes.length > OUTLINE_SEARCH_FROM ? undefined : shell('searchAfter', {count: OUTLINE_SEARCH_FROM}),
            run: () => {
                context.showLibrary('outline');
                requestAnimationFrame(() => {
                    const input = window.document.querySelector<HTMLInputElement>('[data-logic-outline] input');
                    input?.focus();
                    input?.select();
                });
            }
        },
        {id: 'logic.zoom100', label: shell('zoom100'), group: view, shortcuts: ['0', 'Ctrl+0'], run: () => session.zoom.current?.()}
    ];
}
