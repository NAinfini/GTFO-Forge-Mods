import {useEffect, useMemo, useRef, useState, type ReactNode} from 'react';
import {ReactFlowProvider, useNodesInitialized, useReactFlow} from '@xyflow/react';
import {useRouter} from '@tanstack/react-router';
import {BookOpen, CircleAlert, CircleCheck, Download, PanelRight, X} from 'lucide-react';
import {readGraphDocument, removeStaleGraphItem, type GraphDocument} from '../../forge/graph-document.ts';
import type {MapProject} from '../../forge/map/map-types.ts';
import type {EditorContext, LayoutTier} from '../../shared/editor/definition.ts';
import {BehaviorAssistantLink} from './logic-assistant-link.tsx';
import {InspectorColumn} from '../../shared/editor/inspector.tsx';
import {useEditorShellInternals} from '../../shared/editor/shell.tsx';
import {useEditorLifetime} from '../../shared/editor/lifetime.ts';
import {getLanguage, t} from '../../shared/i18n/i18n.ts';
import {Button, IconButton} from '../../shared/ui/button.tsx';
import {Empty} from '../../shared/ui/empty.tsx';
import {PanelBody, PanelWarning} from '../../shared/ui/panel-section.tsx';
import {PanelHeader} from '../../shared/ui/panel-header.tsx';
import {ProblemList} from '../../shared/editor/problems.tsx';
import {Dialog, DialogContent, DialogHeader, DialogTitle} from '../../shared/ui/dialog.tsx';
import {notify} from '../../shared/ui/toast.tsx';
import {HostLevelContext} from './logic-address-field.tsx';
import {HostWeaponContext, levelResourceScope} from './resource-data.ts';
import type {WeaponPropertyProfileProject} from '../../forge/weapon/weapon-property-profiles.ts';
import {LogicCanvas, useCanvasPlacement, type AddRequest} from './logic-canvas.tsx';
import {type LogicErrorTarget, logicErrorMessage} from './logic-errors.ts';
import {logicText as text} from './logic-copy.ts';
import {hostLockBroken} from './logic-host.ts';
import {useBehaviorHostName, type BehaviorTarget} from './behavior-fit.ts';
import {LogicInspector, LogicModuleDialogs, logicInspectorHeader} from './logic-inspector.tsx';
import {nodeCopy} from '../../forge/logic-node-copy.ts';
import {behaviorProblems, editorProblems, useBehaviorProblems, type LogicProblem} from './logic-problems.tsx';
import {logicShellText as shell} from './logic-shell-copy.ts';
import {useLogicWorkspace} from './logic-workspace.tsx';
import {ExportStepper, type ExportDefinition} from '../../shared/editor/export-stepper.tsx';
import {PackFields, exportPack} from '../../shared/editor/export-destinations.tsx';
import {createHostedBehaviorPackDraft, exportHostedBehaviorContentPack} from './hosted-behavior-export.ts';
import {behaviorDisplayName} from '../../forge/behavior-name.ts';
import {DialogShell} from '../../shared/editor/dialog-shell.tsx';
import {logicDialogCap} from './logic-structured-fields.tsx';
import {showTemplatePicker} from './template-picker.tsx';
import {parseMapObjectTarget} from '../../forge/map-object-address.ts';
import {documentKeyId} from '../../shared/storage/document-store.ts';
import {LevelVariableBinderContext} from './logic-variable-field.tsx';
import type {LevelVariableChoice} from '../../forge/map/map-variables.ts';
import {LazyTutorialBrowser} from './tutorials/tutorial-browser-lazy.tsx';
import {openGraphDocumentStore} from './logic-store.ts';
import {jsonEqual} from '../../forge/json.ts';

interface OverlayProps {
    behavior: GraphDocument | null;
    level: MapProject | null;
    weapon: WeaponPropertyProfileProject | null;
    tier: LayoutTier;
    initialTarget?: LogicErrorTarget;
    exportOwnerKey?: string;
    /** The host's own buttons for the tool strip. */
    tools?: ReactNode;
    onChange: (behavior: GraphDocument, merge?: string) => void;
    onSeal: () => void;
    /** Registers a level-variable card on a level variable; only a host that keeps level variables (the map) gives it. */
    onBindVariable?: (node: string, choice: LevelVariableChoice) => void;
    /** The behavior as the page commands edits it while the overlay is open (writes go into the host work). */
    assistant?: {key: string; context: EditorContext<GraphDocument>} | null;
}

export function BehaviorOverlayEditor(props: OverlayProps) {
    if (!props.behavior) return <Empty variant="stage" title={shell('overlayMissing')} description={shell('overlayMissingHelp')} />;
    return (
        <ReactFlowProvider>
            <OverlayWorkbench {...props} behavior={props.behavior} />
        </ReactFlowProvider>
    );
}

function OverlayWorkbench({
    behavior,
    level,
    weapon,
    tier,
    initialTarget,
    exportOwnerKey,
    tools,
    onChange,
    onSeal,
    onBindVariable,
    assistant
}: OverlayProps & {behavior: GraphDocument}) {
    const internals = useEditorShellInternals();
    const hostName = useBehaviorHostName(behavior.layout.host);
    const lifetime = useEditorLifetime();
    const [selected, setSelected] = useState<string | null>(null),
        [checking, setChecking] = useState(false),
        [exportOpen, setExportOpen] = useState(false);
    const [guide, setGuide] = useState(false);
    const [drawer, setDrawer] = useState(false);
    const revealInspector = () => {
        if (tier === 'stack' || tier === 'phone') setDrawer(true);
    };
    const router = useRouter(),
        add = useRef<((request?: AddRequest) => void) | null>(null);
    const latest = useRef(behavior);
    latest.current = behavior;
    const fail = (error: unknown) => {
        if (!lifetime.signal.aborted) notify(logicErrorMessage(error, latest.current), {id: 'logic-error'});
    };
    useEffect(() => {
        if (!(tier === 'stack' || tier === 'phone')) setDrawer(false);
    }, [tier]);
    /** 一笔改动：挂载的那张触发卡不能被删或换宿主；读不进来的样子不落到宿主作品里。 */
    function change(input: GraphDocument, merge?: string) {
        const before = latest.current,
            host = before.layout.host;
        if (host && hostLockBroken(before, input)) {
            notify(shell('hostLocked', {name: hostName}), {id: 'logic-host'});
            return;
        }
        let next: GraphDocument;
        try {
            next = readGraphDocument(input);
        } catch (error) {
            fail(error);
            return;
        }
        if (jsonEqual(next, before)) return;
        onChange(next, merge);
        if (!merge) onSeal();
    }
    const ws = useCanvasPlacement(
        useLogicWorkspace({
            document: behavior,
            disabled: false,
            selected,
            onSelect: id => {
                setSelected(id);
                if (id) revealInspector();
            },
            onChange: change,
            onError: fail,
            signal: lifetime.signal,
            onInspect: revealInspector,
            onOpenDocument: key => void router.navigate({to: '/logic', search: {document: documentKeyId(key)} as never})
        })
    );
    const problems = useBehaviorProblems(behavior, level);
    async function useTemplate() {
        try {
            const before = latest.current,
                host = before.layout.host,
                category = host?.kind === 'map' ? parseMapObjectTarget(host.ref)?.category : undefined;
            const target: BehaviorTarget = {
                host: host?.kind === 'map' && category ? {kind: 'map', category} : host && host.kind !== 'map' ? {kind: host.kind} : {kind: 'level'},
                name: hostName,
                lock: host ? {...host, event: {capabilityId: before.graph.nodes.find(node => node.id === host.trigger)!.capabilityId, port: host.port}} : null
            };
            const next = await showTemplatePicker({signal: lifetime.signal, target, project: level ?? undefined});
            if (next && !lifetime.signal.aborted && latest.current === before) change({...next, id: before.id});
        } catch (error) {
            fail(error);
        }
    }
    /** A lesson's editable example is its own work in the behavior library, so it opens in the behavior editor beside this level. */
    async function openTutorialExample(example: GraphDocument, tutorialId: string) {
        const store = await openGraphDocumentStore();
        try {
            const created = await store.create(example);
            await store.flush(created);
            await router.navigate({to: '/logic', search: {document: documentKeyId(created), tutorial: tutorialId, tutorialExample: tutorialId}} as never);
        } finally {
            store.close();
        }
    }
    const nodesInitialized = useNodesInitialized(),
        flow = useReactFlow(),
        revealed = useRef(false);
    useEffect(() => {
        if (!initialTarget || revealed.current || !nodesInitialized || !flow.viewportInitialized) return;
        revealed.current = true;
        ws.reveal(initialTarget);
    }, [initialTarget, nodesInitialized, flow.viewportInitialized, ws.reveal]);
    const checkedHost = useRef(false);
    useEffect(() => {
        if (checkedHost.current || initialTarget) return;
        checkedHost.current = true;
        const problem = problems.find(row => row.id.startsWith('host-event:'));
        if (problem?.target) {
            setSelected(problem.target.node);
            revealInspector();
        }
    }, [problems, tier]);
    const hostProblem = problems.find(row => row.id.startsWith('host-event:') && row.target?.node === selected);
    // 「可以改用」：在画布上打开快速添加，搜出那张卡。
    const locate = (id: string) => {
        const capability = ws.registry.getCapability(id);
        setDrawer(false);
        requestAnimationFrame(() => add.current?.({query: capability ? nodeCopy(capability).name : id}));
    };
    // 右栏和行为编辑器同一套：抬头（改名、「⋯」对象动作）加「设置」页；宿主相关的两条警告排在页的最上面。
    const header = logicInspectorHeader({
        document: behavior,
        selection: ws.selectedNodes,
        ws: () => ws,
        edit: (edit, merge) => change(edit(latest.current), 'name:' + merge),
        seal: onSeal,
        onLocateCapability: locate
    });
    const inspector = (
        <InspectorColumn
            header={header}
            more={Math.max(0, ws.selectedNodes.length - 1)}
            page="settings"
            onPage={() => {}}
            pages={[
                {
                    id: 'settings',
                    render: () => (
                        <div className="grid gap-[18px]">
                            {hostProblem && (
                                <div className="grid gap-1">
                                    {hostProblem && (
                                        <PanelWarning tone="danger" role="alert" data-host-event-problem={selected ?? ''}>
                                            {hostProblem.message}
                                        </PanelWarning>
                                    )}
                                </div>
                            )}
                            <LogicInspector
                                ws={ws}
                                onLocateCapability={locate}
                                onConnect={from => {
                                    setDrawer(false);
                                    requestAnimationFrame(() => add.current?.({from}));
                                }}
                                problems={problems}
                            />
                        </div>
                    )
                }
            ]}
        />
    );
    const blockers = problems.filter(problem => problem.severity === 'error').length;
    const checkPanel = (
        <div className="flex min-h-0 flex-1 flex-col" data-behavior-check>
            <PanelHeader
                title={t('common.check')}
                count={blockers}
                actions={<IconButton size="icon-sm" label={t('editorShell.closeCheck')} icon={<X />} onClick={() => setChecking(false)} />}
            />
            <PanelBody>
                <ProblemList
                    problems={editorProblems(problems, issue => ws.update(next => removeStaleGraphItem(next, issue)))}
                    onLocate={problem => {
                        const target = problems.find(row => row.id === problem.id)?.target;
                        if (target) {
                            setChecking(false);
                            ws.reveal(target);
                        }
                    }}
                />
            </PanelBody>
        </div>
    );
    const shownInspector = checking ? checkPanel : inspector;
    // The library and canvas share the available editor space beside the inspector.
    const showInspector = !(tier === 'stack' || tier === 'phone');
    const checkVisible = checking && (tier === 'stack' || tier === 'phone' ? drawer : showInspector);
    const binder = useMemo(
        () =>
            level && onBindVariable
                ? {project: level, bind: (_document: GraphDocument, node: string, choice: LevelVariableChoice) => onBindVariable(node, choice)}
                : null,
        [level, onBindVariable]
    );
    return (
        <HostLevelContext.Provider value={level}>
            <LevelVariableBinderContext.Provider value={binder}>
                <HostWeaponContext.Provider value={weapon}>
                    <div data-behavior-overlay-editor data-tier={tier} className="flex size-full min-h-0 min-w-0">
                        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                            <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-line bg-chrome px-2 py-1.5" data-behavior-tools>
                                <span className="min-w-0 flex-1" />
                                {tools}
                                <Button variant="secondary" size="sm" data-behavior-guide-open onClick={() => setGuide(true)}>
                                    <BookOpen />
                                    {shell('panelGuide')}
                                </Button>
                                {exportOwnerKey &&
                                    (tier === 'stack' || tier === 'phone' ? (
                                        <IconButton
                                            variant="secondary"
                                            size="icon-sm"
                                            data-behavior-export-open
                                            label={t('common.action.export')}
                                            icon={<Download />}
                                            onClick={() => setExportOpen(true)}
                                        />
                                    ) : (
                                        <Button variant="secondary" size="sm" data-behavior-export-open onClick={() => setExportOpen(true)}>
                                            <Download />
                                            {t('common.action.export')}
                                        </Button>
                                    ))}
                                <Button
                                    variant="secondary"
                                    size="sm"
                                    data-behavior-check-open
                                    aria-expanded={checkVisible}
                                    onClick={() => {
                                        setChecking(!checkVisible);
                                        revealInspector();
                                    }}
                                >
                                    {blockers ? <CircleAlert className="text-danger-ink" /> : <CircleCheck className="text-ok" />}
                                    {t(blockers ? 'logic.cardcheck.checkFailed' : 'logic.cardcheck.checkPassed', {count: blockers})}
                                </Button>
                                {(tier === 'stack' || tier === 'phone') && (
                                    <IconButton
                                        variant="secondary"
                                        size="icon-sm"
                                        label={text('inspect')}
                                        icon={<PanelRight />}
                                        aria-expanded={drawer}
                                        onClick={() => setDrawer(true)}
                                    />
                                )}
                            </div>
                            <div className="logic-editing-area">
                                <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
                                    <LogicCanvas
                                        ws={ws}
                                        problems={problems}
                                        addRef={add}
                                        onUndo={redo => (redo ? internals.redo() : internals.undo())}
                                        onUseTemplate={() => void useTemplate()}
                                    />
                                </div>
                            </div>
                        </div>
                        {showInspector && (
                            <aside aria-label={text('inspect')} className="flex min-h-0 w-inspector shrink-0 flex-col border-l border-line bg-panel">
                                {shownInspector}
                            </aside>
                        )}
                    </div>
                    {(tier === 'stack' || tier === 'phone') && (
                        <Dialog open={drawer} onOpenChange={setDrawer}>
                            <DialogContent size="md" closeLabel={t('common.action.close')}>
                                <DialogHeader>
                                    <DialogTitle>{text('inspect')}</DialogTitle>
                                </DialogHeader>
                                <div data-slot="dialog-body" className="flex min-h-0 flex-col p-0">
                                    {shownInspector}
                                </div>
                            </DialogContent>
                        </Dialog>
                    )}
                    {exportOwnerKey && exportOpen && (
                        <HostedBehaviorExport
                            key={JSON.stringify([exportOwnerKey, behavior.id])}
                            ownerKey={exportOwnerKey}
                            behavior={behavior}
                            level={level}
                            hostName={hostName}
                            problems={problems}
                            signal={lifetime.signal}
                            onClose={() => setExportOpen(false)}
                            onLocate={problem => {
                                const target = problem.field;
                                if (target?.object) {
                                    setChecking(false);
                                    setSelected(target.object);
                                    revealInspector();
                                    ws.reveal({
                                        node: target.object,
                                        ...(target.field.startsWith('parameter:')
                                            ? {parameter: target.field.slice('parameter:'.length)}
                                            : target.field.startsWith('port:inputs:')
                                              ? {port: {side: 'inputs', id: target.field.slice('port:inputs:'.length)}}
                                              : target.field.startsWith('port:outputs:')
                                                ? {port: {side: 'outputs', id: target.field.slice('port:outputs:'.length)}}
                                                : {})
                                    });
                                }
                            }}
                        />
                    )}
                    <LogicModuleDialogs ws={ws} />
                    {assistant && (
                        <BehaviorAssistantLink
                            context={{...assistant.context, selection: ws.selectedNodes}}
                            session={{key: assistant.key, signal: lifetime.signal, bus: {get: () => ({ws, level})}}}
                        />
                    )}
                    <DialogShell open={guide} onOpenChange={setGuide} size="lg" className={logicDialogCap} title={shell('panelGuide')}>
                        <LazyTutorialBrowser signal={lifetime.signal} onError={fail} onCreate={openTutorialExample} />
                    </DialogShell>
                </HostWeaponContext.Provider>
            </LevelVariableBinderContext.Provider>
        </HostLevelContext.Provider>
    );
}

/** The hosted editor uses the shared export dialog and the existing behavior-pack writer.
 * Keep the level in the checked input identity so edits or undo invalidate a pending check. */
function HostedBehaviorExport({
    ownerKey,
    behavior,
    level,
    hostName,
    problems,
    signal,
    onClose,
    onLocate
}: {
    ownerKey: string;
    behavior: GraphDocument;
    level: MapProject | null;
    hostName: string;
    problems: readonly LogicProblem[];
    signal: AbortSignal;
    onClose: () => void;
    onLocate: Parameters<typeof ExportStepper>[0]['onLocate'];
}) {
    const [draft] = useState(() => createHostedBehaviorPackDraft(ownerKey, behavior.id));
    const input = useMemo(() => ({behavior, level, resources: level ? levelResourceScope(level) : null}), [behavior, level, problems]);
    const definition = useMemo<ExportDefinition<typeof input>>(() => {
        const inspect = async (value: typeof input, checkSignal: AbortSignal) => {
            checkSignal.throwIfAborted();
            return {problems: editorProblems(behaviorProblems(value.behavior, value.level, value.resources, hostName))};
        };
        return {
            steps: () => [],
            destinations: {
                pack: {
                    details: value => <PackFields draft={draft} itemName={behaviorDisplayName(value.behavior)} domain="behavior" />,
                    check: async (value, _scope, checkSignal) => (await inspect(value, checkSignal)).problems,
                    run: async value => {
                        const snapshot = structuredClone(value),
                            checked = await inspect(snapshot, signal);
                        const blockers = checked.problems.filter(row => row.severity === 'blocker');
                        if (blockers.length) throw Error(blockers.map(row => row.message).join('\n'));
                        await exportPack(draft, behaviorDisplayName(snapshot.behavior), 'behavior', identity =>
                            exportHostedBehaviorContentPack(
                                {
                                    ...identity,
                                    document: snapshot.behavior,
                                    language: getLanguage()
                                },
                                signal
                            )
                        );
                    }
                }
            }
        };
    }, [draft, hostName, signal]);
    return (
        <ExportStepper
            open
            onOpenChange={open => {
                if (!open) onClose();
            }}
            definition={definition}
            document={input}
            check={() => editorProblems(problems)}
            onLocate={onLocate}
        />
    );
}
