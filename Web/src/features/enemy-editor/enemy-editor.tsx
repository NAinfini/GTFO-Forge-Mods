/**
 * /enemy-editor?project=…：一件敌人作品在统一编辑器外壳里。右边是三个模式（数值、攻击、外观）；
 * 中间是 3D 模型，左上角的对象条选整只、部位与附加物；右边的检查器不分页签，内容随「模式 × 选中」变；
 * 底部栏是问题、当前模式的表和改动。换一只敌人回作品首页。
 */
import {withContentIds} from '../../forge/content-ids.ts';
import * as React from 'react';
import {UseInLevelButton} from '../../shared/editor/use-in-level.tsx';
import {savedLevelWork} from '../../shared/editor/use-in-level-intent.ts';
import {useRouter} from '@tanstack/react-router';
import {
    Camera,
    CircleAlert,
    Crosshair,
    Ellipsis,
    Gauge,
    Grid3x3,
    History,
    MousePointer2,
    Move,
    Palette,
    Pause,
    Play,
    Plus,
    RotateCcw,
    RotateCw,
    Scaling,
    Swords,
    Undo2
} from 'lucide-react';
import type {EnemyModelHost, ModelAttachmentSource} from '../../forge/model-assembly.ts';
import type {ModelPartAppearance} from '../../forge/composed-model.ts';
import {Kbd} from '../../shared/ui/kbd.tsx';
import {Toolbar, ToolbarButton, ToolbarGroup} from '../../shared/ui/toolbar.tsx';
import {EditorShell, useEditor} from '../../shared/editor/shell.tsx';
import {useAssistantLink} from '../../shared/editor/assistant/assistant-host.ts';
import {useEditorShellInternals} from '../../shared/editor/use-editor.ts';
import type {EditorProblem} from '../../shared/editor/problems.tsx';
import {useEditorViewport} from '../../shared/editor/viewport.tsx';
import type {EditorContext, EditorDefinition} from '../../shared/editor/definition.ts';
import type {EditorCommand} from '../../shared/editor/commands.ts';
import {copiedSelection, copySelection} from '../../shared/editor/selection.ts';
import type {EditorMode, LibraryPage} from '../../shared/editor/library.tsx';
import {Button, IconButton} from '../../shared/ui/button.tsx';
import {LoadingCard} from '../../shared/ui/loading-state.tsx';
import {GameSupportMark} from '../../shared/ui/game-support-mark.tsx';
import {DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuActionItems} from '../../shared/ui/menu.tsx';
import {SelectField} from '../../shared/ui/select.tsx';
import {notify} from '../../shared/ui/toast.tsx';
import {useSession} from '../../shared/api/queries.ts';
import {getLanguage, onLanguageChange, t} from '../../shared/i18n/i18n.ts';
import {documentKeyId} from '../../shared/storage/document-store.ts';
import type {LibraryProject} from '../../shared/storage/project-library.ts';
import {reportWorkCaptureFailure, workCaptures} from '../../forge/storage/work-captures.ts';
import {draftValue, editedCount, enemyPartForRegion, prototypeById, resetAll, type EnemyDraft, type EnemyPartId} from '../../forge/enemy/enemy-editor-model.ts';
import {sourceEnemyId} from '../../forge/enemy/enemy-authoring-fields.ts';
import {useModelPartNames} from '../../shared/render/model-attachment/model-part-copy.ts';
import {attackForm} from '../../forge/enemy/enemy-attack-forms.ts';
import {vanillaEnemyField} from '../../forge/vanilla-values.ts';
import {WhereUsed} from '../where-used/where-used-button.tsx';
import {CommunityFields, PackFields, exportPack, publishToCommunity} from '../../shared/editor/export-destinations.tsx';
import {createCommunityDraft} from '../../shared/editor/community-draft.ts';
import {createPackDraft} from '../../shared/editor/content-pack-draft.ts';
import {hostedBehaviorOverlay, type TriggerHost} from '../workshop/hosted-triggers.tsx';
import {ChangeSummary} from '../workshop/change-summary.tsx';
import {enemyHoverPaintPart, type EnemyPreviewRegion} from './enemy-editor-hover.ts';
import {
    ENEMY_ATTACHMENT_HIT,
    mountEnemyPreview,
    type EnemyPreviewAnimationState,
    type EnemyPreviewPick,
    type EnemyPreviewRing,
    type EnemyPreviewTool
} from './enemy-editor-preview.ts';
import {enemyPreviewSize} from './enemy-preview-size.ts';
import {EnemyBehaviorMounts} from './enemy-behavior-mounts.tsx';
import {AbilitiesSection, AbilityAddDialog, draftAbilities} from './enemy-abilities.tsx';
import {describeEnemyObject, EnemyInspector, enemyHeader} from './enemy-editor-inspector.tsx';
import {WorkshopInspector} from '../../shared/editor/workshop-inspector.tsx';
import {numberText, partName} from './enemy-field-rows.tsx';
import {differenceRows, enemyProblems} from './enemy-difference.tsx';
import {checkEnemyModels, enemyModelProblems, hostPlacementHints, removedHostProblems} from './enemy-model-check.ts';
import {checkModelAttachments, type ModelAttachmentIssue} from '../../shared/editor/model-attachment-check.ts';
import {useEnemyBirthLevels} from './enemy-birth-levels.ts';
import {attachmentSelection, enemyBehaviorLock, ENEMY_DIALOGS, ENEMY_PAGE, EnemyEdit, limbSelection, type EnemyDialog, type EnemyUi} from './enemy-editing.ts';
import {CHANGES_TAB, ChangesButton, ProblemsPage, resetAllWithUndo, TABLE_TAB} from './enemy-library-pages.tsx';
import {ChangesBody, enemyChangeCount} from './enemy-panels.tsx';
import {CompositionDialogs, CompositionPointMenu, attachBlocker, compositionActions, type CompositionMenuRequest} from './enemy-composition.tsx';
import {PartsTable, partFacts, PartTypeIcon} from './enemy-parts.tsx';
import {PulsesTable} from './enemy-appearance-panel.tsx';
import {AttachmentIcon, attachmentName} from './enemy-model-attachments.tsx';
import {RebaseDialog} from './enemy-rebase.tsx';
import {enemyMode, type EnemyMode} from './enemy-modes.ts';
import {RING_FIELDS} from './enemy-stage-rings.ts';
import {createEnemyAssistant} from './enemy-assistant.ts';
import type {EnemyWorkspace} from './enemy-workspace.ts';
import {errorMessage, isRecord, isFiniteNumber} from '../../forge/json.ts';

type EnemyContext = EditorContext<EnemyDraft>;

const EnemyUiContext = React.createContext<EnemyUi | null>(null);
/** 舞台上的 3D 预览：视口画布挂上它，工具条与命令（居中、线框）通过它操作。 */
const EnemyPreviewContext = React.createContext<{previewRef: React.RefObject<ReturnType<typeof mountEnemyPreview> | null>} | null>(null);
function useEnemyEdit(context: EnemyContext): EnemyEdit {
    const ui = React.useContext(EnemyUiContext);
    if (!ui) throw Error('useEnemyEdit outside EnemyEditor');
    return new EnemyEdit(context, ui);
}

/** 地址里的作品：用本机库里的 id（和装备工坊计算器里的敌人预设同一个 id）。 */
export const enemyProjectParam = (key: string) => documentKeyId(key);

const MODE_ICONS: Record<EnemyMode, React.ReactNode> = {stats: <Gauge />, attack: <Swords />, appearance: <Palette />};

// ---- 编辑器 ----

interface EnemyEditorProps {
    workspace: EnemyWorkspace;
    documentKey: string;
    /** 打开另一件作品（「复制为新敌人」「换底座」之后打开新作品）。 */
    onOpen: (key: string) => void;
    onBack: () => void;
}

export function EnemyEditor({workspace, documentKey, onOpen, onBack}: EnemyEditorProps) {
    const router = useRouter();
    const language = React.useSyncExternalStore(onLanguageChange, getLanguage, getLanguage);
    useSyncWorkspace(workspace);
    const {sources, store} = workspace;
    const [birthRevision, refreshBirthLevels] = React.useReducer((value: number) => value + 1, 0);
    // The storage key and the work's own id are distinct; MAP stores the latter in its enemy blocks.
    const birthLevels = useEnemyBirthLevels(workspace.rows.find(row => row.key === documentKey)?.draft.id ?? '', birthRevision);
    const [lifetime] = React.useState(() => new AbortController());
    React.useEffect(() => () => lifetime.abort(), [lifetime]);
    const signedIn = !!useSession().data;
    const report = React.useCallback(
        (error: unknown) => {
            if (!lifetime.signal.aborted) notify(errorMessage(error), {id: 'enemy-editor-error'});
        },
        [lifetime]
    );

    // ---- 界面状态（不进作品）----
    const [dialog, setDialog] = React.useState<EnemyDialog | null>(null);
    const [dock, setDock] = React.useState<EnemyUi['dock']>({open: false, tab: TABLE_TAB});
    const [focusField, setFocusField] = React.useState<string | null>(null);
    const [glowState, setGlowState] = React.useState<string | null>(null);
    const [showOriginal, setShowOriginal] = React.useState(false);
    const [stageTransform, setStageTransform] = React.useState<EnemyUi['stageTransform']>(null);
    const openDialog = React.useCallback((id: string | null, field?: string, targets?: readonly string[]) => setDialog(id ? {id, field, targets} : null), []);
    const undoRef = React.useRef<() => void>(() => {});
    const undo = React.useCallback(() => undoRef.current(), []);
    const [hover, setHover] = React.useState<EnemyPartId | null>(null);
    const [invalid, setInvalidState] = React.useState<ReadonlySet<string>>(() => new Set());
    const setInvalid = React.useCallback(
        (key: string, value: boolean) =>
            setInvalidState(current => {
                if (key === '*') return current.size ? new Set() : current;
                if (current.has(key) === value) return current;
                const next = new Set(current);
                if (value) next.add(key);
                else next.delete(key);
                return next;
            }),
        []
    );
    const [wire, setWire] = React.useState(false);
    const [crack, setCrack] = React.useState<{id: string; stage: number} | null>(null);
    const previewRef = React.useRef<ReturnType<typeof mountEnemyPreview> | null>(null);
    const frame = React.useCallback(() => previewRef.current?.frame(), []);
    const attachHost = React.useCallback((region: EnemyPreviewRegion): EnemyModelHost | null => previewRef.current?.hostFor(region) ?? null, []);
    const boneChoices = React.useCallback((host: EnemyModelHost) => previewRef.current?.boneChoices(host) ?? [], []);
    const attachBone = React.useCallback((name: string): EnemyModelHost | null => previewRef.current?.boneHost(name) ?? null, []);
    const [previewBuild, setPreviewBuild] = React.useState(0);
    const previewBuilt = React.useCallback(() => setPreviewBuild(count => count + 1), []);
    const initialAttachmentFit = React.useCallback((source: ModelAttachmentSource) => {
        const view = previewRef.current;
        if (!view) return Promise.reject(Error(t('enemy.previewUnavailable')));
        return view.initialAttachmentFit(source);
    }, []);
    const currentPreview = React.useCallback(() => previewRef.current, []);
    const flyTo = React.useCallback((id: string) => {
        previewRef.current?.frameAttachment(id);
    }, []);
    const navigate = React.useCallback((href: string) => void router.navigate({href}), [router]);
    const ui: EnemyUi = {
        sources,
        workspace,
        refreshBirthLevels,
        documentKey,
        signal: lifetime.signal,
        signedIn,
        dialog,
        openDialog,
        dock,
        setDock,
        focusField,
        setFocusField,
        glowState,
        setGlowState,
        showOriginal,
        setShowOriginal,
        stageTransform,
        setStageTransform,
        attachHost,
        attachBone,
        boneChoices,
        previewBuild,
        previewBuilt,
        initialAttachmentFit,
        preview: currentPreview,
        flyTo,
        undo,
        hover,
        setHover,
        invalid,
        setInvalid,
        wire,
        setWire,
        crack,
        setCrack,
        frame,
        navigate,
        report
    };
    const previewContext = React.useMemo(() => ({previewRef}), []);
    const uiRef = React.useRef(ui);
    uiRef.current = ui;

    const session = React.useMemo(() => ({active: true, openingCopy: false}), [store, documentKey]);
    const [openingCopy, setOpeningCopy] = React.useState(false);
    React.useLayoutEffect(() => {
        session.active = true;
        setOpeningCopy(false);
        const blockKey = (event: KeyboardEvent) => {
            if (session.openingCopy) {
                event.preventDefault();
                event.stopImmediatePropagation();
            }
        };
        window.addEventListener('keydown', blockKey, {capture: true});
        return () => {
            session.active = false;
            window.removeEventListener('keydown', blockKey, {capture: true});
        };
    }, [session]);
    const source = React.useMemo(() => {
        const document = store.source(documentKey);
        let draftId: string | undefined;
        return {
            ...document,
            async load(signal: AbortSignal) {
                const draft = await document.load(signal);
                draftId = draft.id;
                return draft;
            },
            write(draft: EnemyDraft) {
                // Old fields and delayed callbacks cannot write during copying or after this work closes.
                if (!session.active || session.openingCopy) return;
                if (draft.id !== draftId) throw Error(t('projects.invalid'));
                document.write(draft);
            }
        };
    }, [store, documentKey, session]);
    const openCopy = React.useCallback(async () => {
        if (!session.active || session.openingCopy) return;
        // Close the write gate synchronously, before flush or copy can yield to another input.
        session.openingCopy = true;
        setOpeningCopy(true);
        try {
            const row = workspace.byKey(documentKey);
            if (!row) throw Error(t('enemy.storeUnavailable'));
            await store.flush(documentKey);
            if (!session.active) return;
            const saved = store.status(documentKey);
            if (saved.status !== 'saved' || !saved.valid) throw saved.error ?? Error(t('enemy.storeUnavailable'));
            const draft = await store.load(documentKey);
            if (!draft || draft.id !== row.draft.id) throw Error(t('projects.invalid'));
            if (!session.active) return;
            const key = await workspace.copy({...row, draft: structuredClone(draft)}, t('site.worksCopyName', {name: draft.name}));
            // Keep the original locked until navigation replaces it with the copy's own session.
            if (session.active) onOpen(key);
        } catch (error) {
            if (session.active) {
                session.openingCopy = false;
                setOpeningCopy(false);
                report(error);
            }
        }
    }, [session, workspace, documentKey, store, onOpen, report]);
    const behaviorHost = React.useMemo(() => hostedBehaviorOverlay<EnemyDraft>(), []);
    const triggerHost = React.useMemo<TriggerHost<EnemyDraft>>(
        () => ({
            domain: () => 'enemy',
            request: draft => enemyBehaviorLock(draft, documentKey),
            missing: t('enemy.storeUnavailable')
        }),
        [documentKey, language]
    );
    const [packDraft] = React.useState(() => createPackDraft('enemy:' + documentKey));
    const [communityDraft] = React.useState(createCommunityDraft);
    const [modelCheck, setModelCheck] = React.useState<{attachments: EnemyDraft['appearance']; issues: ModelAttachmentIssue[]} | null>(null);
    const onModelCheck = React.useCallback((attachments: EnemyDraft['appearance'], issues: ModelAttachmentIssue[]) => setModelCheck({attachments, issues}), []);

    const libraryItem = React.useCallback(
        (draft: EnemyDraft): LibraryProject => ({id: draft.id, sourceDocumentId: draft.id, kind: 'enemy', name: draft.name, project: structuredClone(draft)}),
        []
    );

    const definition = React.useMemo<EditorDefinition<EnemyDraft>>(
        () => ({
            kind: 'enemy',
            label: t('site.enemy-editor'),
            back: {label: t('enemy.editor.back'), run: onBack},
            name: draft => draft.name,
            document: source,
            check: draft => {
                return [
                    ...withAttackReachFix(
                        enemyProblems(
                            sources,
                            draft,
                            birthLevels,
                            workspace.rows.map(row => row.draft)
                        ),
                        uiRef.current
                    ),
                    ...enemyModelProblems(
                        draft.appearance?.attachments ?? [],
                        modelCheck && modelCheck.attachments === draft.appearance ? modelCheck.issues : null
                    ),
                    ...removedHostProblems(EnemyEdit.reading(draft, uiRef.current)),
                    ...hostPlacementHints(EnemyEdit.reading(draft, uiRef.current))
                ];
            },
            describe: (draft, id) => {
                if (!prototypeById(sources.profile, draft.prototypeId)) return null;
                const work = EnemyEdit.reading(draft, uiRef.current),
                    object = work.objectOf(id);
                return object ? describeEnemyObject(work, object) : null;
            },
            checkPanel: 'problems',
            // 三种模式只切检查器（和视口里的对象条），模式栏在最右、紧贴检查器；敌人没有左侧栏。
            modes: [
                {id: 'stats', label: t('enemy.mode.stats'), icon: MODE_ICONS.stats},
                {id: 'attack', label: t('enemy.mode.attack'), icon: MODE_ICONS.attack},
                {id: 'appearance', label: t('enemy.mode.appearance'), icon: MODE_ICONS.appearance}
            ] satisfies EditorMode<EnemyContext>[],
            assistant: context => <EnemyAssistantLink context={context} uiRef={uiRef} documentKey={documentKey} signal={lifetime.signal} />,
            library: [
                {
                    id: 'problems',
                    label: t('enemy.library.problems'),
                    icon: <CircleAlert />,
                    render: context => <ProblemsPage work={new EnemyEdit(context, uiRef.current)} problems={context.problems} />
                }
            ] satisfies LibraryPage<EnemyContext>[],
            header: context => {
                const work = new EnemyEdit(context, uiRef.current);
                return enemyHeader(
                    work,
                    () => void openCopy(),
                    () => resetAllWithUndo(work)
                );
            },
            // 手机只读：改动、引用与放进关卡都是电脑上的动作，标题栏只留作品名。
            toolbar: context => (context.tier === 'phone' ? null : <EnemyToolbar context={context} />),
            // 检查器只有一页：内容随模式与选中变。聚焦到带距离的字段时视口画出对应的环。
            inspector: context => {
                const behaviors = () => <EnemyBehaviorMounts work={new EnemyEdit(context, uiRef.current)} host={triggerHost} signal={lifetime.signal} />;
                return [
                    {
                        id: ENEMY_PAGE,
                        render: () => (
                            <FocusWatch ui={uiRef.current}>
                                <WorkshopInspector
                                    key={(context.mode ?? '') + '|' + (context.selection.at(-1) ?? 'body')}
                                    page="settings"
                                    render={() => <EnemyInspector work={new EnemyEdit(context, uiRef.current)} behaviors={behaviors} />}
                                />
                            </FocusWatch>
                        )
                    }
                ];
            },
            viewport: context => (
                <>
                    <EnemyModelCheck appearance={context.document.appearance} onCheck={onModelCheck} />
                    <UndoBridge target={undoRef} />
                    <EnemyViewport context={context} />
                    <EnemyDialogs context={context} onOpen={onOpen} />
                </>
            ),
            bottomPanel: context => enemyDock(new EnemyEdit(context, uiRef.current)),
            // 敌人一次只编辑一个对象，对象名已在检查器标题里；状态栏不显示「已选 N 个」。
            status: () => null,
            commands: context => enemyCommands(uiRef.current, context),
            behaviorHost,
            export: {
                packTest: true,
                steps: () => [{id: 'changes', title: t('enemy.whole.changes'), render: () => <ExportSummary />}],
                keepContentIds: withContentIds,
                destinations: {
                    pack: {
                        identity: draft => ({draft: packDraft, itemName: draft.name, domain: 'enemy'}),
                        details: draft => (
                            <PackFields
                                draft={packDraft}
                                itemName={draft.name}
                                domain="enemy"
                                build={(identity, signal) =>
                                    import('./enemy-content-pack.ts').then(({exportEnemyContentPack}) =>
                                        exportEnemyContentPack({...identity, draft: structuredClone(draft), language: getLanguage(), signal})
                                    )
                                }
                            />
                        ),
                        check: async draft => {
                            const snapshot = structuredClone(draft);
                            return [
                                ...withAttackReachFix(
                                    enemyProblems(
                                        sources,
                                        snapshot,
                                        birthLevels,
                                        workspace.rows.map(row => row.draft)
                                    ),
                                    uiRef.current
                                ),
                                ...(await checkEnemyModels(snapshot.appearance?.attachments ?? [])),
                                ...removedHostProblems(EnemyEdit.reading(snapshot, uiRef.current))
                            ];
                        },
                        run: async draft => {
                            await exportPack(packDraft, draft.name, 'enemy', async identity =>
                                (await import('./enemy-content-pack.ts')).exportEnemyContentPack({
                                    ...identity,
                                    draft: structuredClone(draft),
                                    language: getLanguage()
                                })
                            );
                        }
                    },
                    backup: {
                        run: async draft => {
                            await (await import('./enemy-assistant.ts')).downloadEnemyBackup(documentKey, draft);
                        }
                    },
                    community: {
                        unavailable: signedIn ? undefined : t('enemy.publish.signIn'),
                        details: draft => (
                            <CommunityFields
                                draft={communityDraft}
                                packDraft={packDraft}
                                item={() => libraryItem(draft)}
                                build={(identity, signal) =>
                                    import('./enemy-content-pack.ts').then(({exportEnemyContentPack}) =>
                                        exportEnemyContentPack({...identity, draft: structuredClone(draft), language: getLanguage(), signal})
                                    )
                                }
                            />
                        ),
                        run: async draft => {
                            await publishToCommunity(communityDraft, libraryItem(draft), lifetime.signal);
                        }
                    }
                }
            }
            // language：文字随语言换。dock：底部栏页随它开合。
        }),
        [
            source,
            sources,
            workspace,
            documentKey,
            openCopy,
            onOpen,
            onBack,
            triggerHost,
            behaviorHost,
            packDraft,
            communityDraft,
            signedIn,
            libraryItem,
            lifetime,
            language,
            birthLevels,
            modelCheck,
            onModelCheck,
            dock
        ]
    );

    return (
        <EnemyUiContext.Provider value={ui}>
            <EnemyPreviewContext.Provider value={previewContext}>
                <div className="relative flex min-h-0 min-w-0 flex-1 flex-col" aria-busy={openingCopy} data-enemy-copy={openingCopy ? 'opening' : 'idle'}>
                    <fieldset disabled={openingCopy} inert={openingCopy} className="m-0 flex min-h-0 min-w-0 flex-1 flex-col border-0 p-0">
                        <EditorShell key={documentKey} definition={definition} className="enemy-editor-shell" />
                    </fieldset>
                    {openingCopy && (
                        <div className="absolute inset-0 z-50 grid place-items-center bg-page/80">
                            <LoadingCard label={t('enemy.openingCopy')} />
                        </div>
                    )}
                </div>
            </EnemyPreviewContext.Provider>
        </EnemyUiContext.Provider>
    );
}

/** 把这只敌人交给全站的助手：说一句话，它按检查器同一批命令一步步改。 */
function EnemyAssistantLink({
    context,
    uiRef,
    documentKey,
    signal
}: {
    context: EnemyContext;
    uiRef: React.RefObject<EnemyUi>;
    documentKey: string;
    signal: AbortSignal;
}) {
    const contextRef = React.useRef(context);
    contextRef.current = context;
    const workshop = React.useMemo(
        () => createEnemyAssistant({context: () => contextRef.current, ui: () => uiRef.current, documentKey, signal}),
        [uiRef, documentKey, signal]
    );
    useAssistantLink(workshop);
    return null;
}

/** 检查器里聚焦的字段（定位 id）记进界面状态：带距离的字段聚焦时视口画环，失焦时收掉。 */
function FocusWatch({ui, children}: {ui: EnemyUi; children: React.ReactNode}) {
    const fieldOf = (target: EventTarget | null) =>
        (target instanceof Element ? target.closest('[data-editor-field]')?.getAttribute('data-editor-field') : null) ?? null;
    return (
        <div
            className="contents"
            onFocusCapture={event => ui.setFocusField(fieldOf(event.target))}
            onBlurCapture={event => {
                if (!fieldOf(event.relatedTarget)) ui.setFocusField(null);
            }}
        >
            {children}
        </div>
    );
}

function EnemyModelCheck({
    appearance,
    onCheck
}: {
    appearance: EnemyDraft['appearance'];
    onCheck: (appearance: EnemyDraft['appearance'], issues: ModelAttachmentIssue[]) => void;
}) {
    React.useEffect(() => {
        let active = true;
        void checkModelAttachments(appearance?.attachments ?? [], 'enemy').then(issues => {
            if (active) onCheck(appearance, issues);
        });
        return () => {
            active = false;
        };
    }, [appearance, onCheck]);
    return null;
}

/** 「攻击距离是 0」这条问题的一键修法：填上来源敌人的原版距离，与命令同一个函数。 */
function AttackReachFix({index, ui}: {index: number; ui: EnemyUi}) {
    const context = useEditor<EnemyDraft>();
    return (
        <Button
            size="sm"
            variant="outline"
            className="justify-self-start"
            data-attack-reach-fix={index}
            onClick={() => new EnemyEdit(context, ui).fillAttackReach(index)}
        >
            {t('enemy.attackReach.fix')}
        </Button>
    );
}
const withAttackReachFix = (problems: EditorProblem[], ui: EnemyUi): EditorProblem[] =>
    problems.map(problem =>
        problem.id.startsWith('attack-reach:')
            ? {...problem, fixAction: {kind: 'content', content: <AttackReachFix index={Number(problem.id.slice('attack-reach:'.length))} ui={ui} />}}
            : problem
    );

/** 外壳的撤销只在外壳内部拿得到：把它交给编辑器，「全部还原」后的提示条才能撤销。 */
function UndoBridge({target}: {target: React.RefObject<() => void>}) {
    const {undo} = useEditorShellInternals();
    React.useEffect(() => {
        target.current = undo;
    }, [undo, target]);
    return null;
}

/** 作品库变了（新建、导入、删除）时重画编辑器。 */
function useSyncWorkspace(workspace: EnemyWorkspace) {
    React.useSyncExternalStore(workspace.subscribe, workspace.snapshot, workspace.snapshot);
}

/** 选中键里的附加物 id（`attachmentSelection` 的逆写法）。 */
const attachmentIds = (keys: readonly string[]) => keys.filter(key => key.startsWith('attachment:')).map(key => key.slice('attachment:'.length));

function enemyCommands(ui: EnemyUi, context: EnemyContext): EditorCommand[] {
    const edit = t('editorShell.groupEdit'),
        view = t('editorShell.groupView'),
        changed = editedCount(context.document);
    // Delete 做的就是选中对象右键菜单里的「删除」（部位、附加物、攻击、行为），菜单和快捷键共用 compositionActions 这一份。
    const target = context.selection.at(-1) ?? null,
        removal = target === null ? undefined : compositionActions(new EnemyEdit(context, ui), target).find(action => /^remove/.test(action.id));
    return [
        {
            id: 'enemy.remove',
            label: removal?.label ?? t('enemy.removedParts.remove'),
            variant: 'danger',
            group: edit,
            shortcuts: ['Delete', 'Backspace'],
            disabledReason: removal ? (removal.disabled ? removal.reasonDetail : undefined) : t('editorShell.nothingSelected'),
            run: () => removal?.run()
        },
        {
            id: 'enemy.duplicate',
            label: t('editorShell.viewportRow.duplicate'),
            group: edit,
            shortcuts: ['Ctrl+D'],
            disabledReason: attachmentIds(context.selection).length ? undefined : t('editorShell.nothingSelected'),
            run: () => new EnemyEdit(context, ui).duplicateAttachments(attachmentIds(context.selection))
        },
        {
            id: 'enemy.selectAll',
            label: t('editorShell.viewportRow.selectAll'),
            group: edit,
            shortcuts: ['Ctrl+A'],
            run: () => context.select(new EnemyEdit(context, ui).attachments().map(row => attachmentSelection(row.id)))
        },
        {id: 'enemy.copy', label: t('editorShell.viewportRow.copy'), group: edit, shortcuts: ['Ctrl+C'], run: () => copySelection('enemy', context.selection)},
        {
            id: 'enemy.paste',
            label: t('editorShell.viewportRow.paste'),
            group: edit,
            shortcuts: ['Ctrl+V'],
            disabledReason: attachmentIds(copiedSelection('enemy')).length ? undefined : t('editorShell.nothingSelected'),
            run: () => {
                const work = new EnemyEdit(context, ui),
                    existing = new Set(work.attachments().map(row => row.id));
                work.duplicateAttachments(attachmentIds(copiedSelection('enemy')).filter(id => existing.has(id)));
            }
        },
        {
            id: 'enemy.resetAll',
            label: t('enemy.resetAll'),
            variant: 'danger',
            group: edit,
            disabledReason: changed ? undefined : t('enemy.noChanges'),
            run: () => resetAllWithUndo(new EnemyEdit(context, ui))
        },
        {id: 'enemy.changes', label: t('enemy.commands.changes'), group: view, run: () => ui.setDock({open: true, tab: CHANGES_TAB})},
        {id: 'enemy.frame', label: t('enemy.frameModel'), group: view, shortcuts: ['F'], run: () => ui.frame()},
        {id: 'enemy.wire', label: t('enemy.wireModel'), group: view, run: () => ui.setWire(value => !value)},
        {id: 'enemy.addAttack', label: t('enemy.composition.addAttack'), group: edit, run: () => ui.openDialog(ENEMY_DIALOGS.addAttack)},
        {id: 'enemy.rebase', label: t('enemy.rebase.title'), group: edit, run: () => ui.openDialog(ENEMY_DIALOGS.rebase)}
    ];
}

/** 编辑器里常驻的弹窗：加攻击、挂附加物、替换模型、换底座。 */
function EnemyDialogs({context, onOpen}: {context: EnemyContext; onOpen: (key: string) => void}) {
    const work = useEnemyEdit(context);
    return (
        <>
            <AbilityAddDialog work={work} />
            <CompositionDialogs work={work} />
            <RebaseDialog work={work} onCreated={onOpen} />
        </>
    );
}

// ---- 底部栏 ----

const TABLE_LABELS: Record<EnemyMode, string> = {stats: 'enemy.dock.parts', attack: 'enemy.dock.attacks', appearance: 'enemy.dock.pulses'};
/** 底部栏：第一页是外壳的「问题」，后面是当前模式的表（部位 / 攻击 / 脉冲）和「改动」。 */
function enemyDock(work: EnemyEdit) {
    // 手机上只读：底部的表和改动只看不改。
    const mode = enemyMode(work.context.mode),
        ui = work.ui,
        changes = enemyChangeCount(work),
        phone = work.context.tier === 'phone';
    const count =
        mode === 'stats'
            ? work.limbs().length || work.partIds().length
            : mode === 'attack'
              ? draftAbilities(work.draft, work.currentPrototype()).length
              : (work.draft.appearance?.pulses?.length ?? 0);
    const table = mode === 'stats' ? <PartsTable work={work} /> : mode === 'attack' ? <AbilitiesSection work={work} /> : <PulsesTable work={work} />;
    return {
        title: t('enemy.dock.title'),
        tab: ui.dock.tab,
        open: ui.dock.open,
        onTabChange: (tab: string) => ui.setDock(current => ({...current, tab})),
        onOpenChange: (open: boolean) => ui.setDock(current => ({...current, open})),
        tabs: [
            {
                id: TABLE_TAB,
                label: t(TABLE_LABELS[mode]),
                count,
                render: () => (
                    <fieldset disabled={phone} className="m-0 min-w-0 border-0 p-3" data-enemy-dock={mode}>
                        {table}
                    </fieldset>
                )
            },
            {
                id: CHANGES_TAB,
                label: t('enemy.dock.changes'),
                count: changes || undefined,
                render: () => (
                    <div className="min-w-0 p-3">
                        <ChangesBody work={work} disabled={phone} />
                    </div>
                )
            }
        ],
        actions:
            ui.dock.tab === CHANGES_TAB && changes && !phone ? (
                <Button variant="destructive-ghost" size="xs" data-action="reset-all" onClick={() => resetAllWithUndo(work)}>
                    <RotateCcw />
                    {t('enemy.resetAll')}
                </Button>
            ) : undefined
    };
}

// ---- 顶栏 ----

/** 顶栏：已改 N（打开底部「改动」）、用在哪 N、放进关卡。 */
function EnemyToolbar({context}: {context: EnemyContext}) {
    const work = useEnemyEdit(context);
    return (
        <>
            <ChangesButton work={work} />
            <WhereUsed target={{kind: 'enemy', draftId: context.document.id}} />
            <PlaceInLevelButton context={context} />
        </>
    );
}

function PlaceInLevelButton({context}: {context: EnemyContext}) {
    const ui = React.useContext(EnemyUiContext)!;
    return (
        <UseInLevelButton
            prepare={async () => {
                const store = ui.workspace.store;
                await store.flush(ui.documentKey);
                const status = store.status(ui.documentKey);
                if (status.status !== 'saved' || !status.valid) throw status.error ?? Error(t('enemy.storeUnavailable'));
                const draft = await store.load(ui.documentKey);
                if (!draft) throw Error(t('projects.invalid'));
                return savedLevelWork('enemy', ui.documentKey, context.document.name, draft);
            }}
        />
    );
}

/** 导出确认里「检查」之前的一步：和原版的区别。 */
function ExportSummary() {
    const context = useEditor<EnemyDraft>(),
        work = useEnemyEdit(context);
    const rows = differenceRows(work).map(row => ({id: row.id, label: row.label, value: row.changed, original: row.original}));
    return (
        <div className="grid gap-3">
            <p className="m-0 text-ui-sm text-fg-3" data-enemy-independent="">
                {t('enemy.independent')}
            </p>
            <ChangeSummary rows={rows} />
        </div>
    );
}

// ---- 视口 ----

function EnemyViewport({context}: {context: EnemyContext}) {
    return <ModelPane work={useEnemyEdit(context)} />;
}

/** 对象条：整只、各部位（弱点、护甲带小标）、附加物，最后是「＋附加物」（挂到选中的部位上）。 */
function ObjectBar({work}: {work: EnemyEdit}) {
    const selected = work.context.selection.at(-1) ?? null,
        limbs = work.limbs(),
        active = work.activeHost();
    // 附加物的名字来自模型库的命名表：有附加物就把它载进来，载好后重渲，不先露出资源路径。
    useModelPartNames(work.attachments().length > 0);
    const blocker = attachBlocker(work, active);
    const chip = (id: string | null, label: React.ReactNode, icon?: React.ReactNode, extra?: Record<string, string>) => (
        <button
            key={id ?? 'body'}
            type="button"
            aria-pressed={selected === id}
            data-stage-hovered={id !== null && work.ui.hover === id ? '' : undefined}
            onClick={() => work.selectObject(id)}
            {...extra}
            className="inline-flex h-7 shrink-0 items-center gap-1 rounded-control border border-transparent px-2 text-ui-sm text-fg-2 outline-none hover:bg-hover hover:text-fg-1 data-stage-hovered:border-line-strong data-stage-hovered:bg-hover data-stage-hovered:text-fg-1 focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-accent aria-pressed:border-accent-line aria-pressed:bg-accent-soft aria-pressed:text-accent-soft-ink"
        >
            {icon}
            {label}
        </button>
    );
    return (
        <div
            role="toolbar"
            aria-label={t('enemy.objectBar')}
            data-enemy-object-bar=""
            className="pointer-events-auto flex max-w-full min-w-0 flex-wrap items-center gap-0.5 rounded-control border border-line bg-chrome/90 p-0.5 shadow-sm backdrop-blur max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:[scrollbar-width:none]"
        >
            {chip(null, t('enemy.composition.wholeEnemy'))}
            {limbs.length
                ? limbs.map(limb => chip(limbSelection(limb.id), t('enemy.nativeLimb.name', {number: limb.id})))
                : work.partIds().map(part => {
                      if (work.isRemoved(part))
                          return chip(
                              part,
                              <span className="line-through opacity-60">{partName(part)}</span>,
                              <Undo2 aria-hidden="true" className="size-3.5" />,
                              {'data-object-part': part, 'data-part-removed': ''}
                          );
                      const facts = partFacts(work, part);
                      return chip(part, partName(part), facts.typeKnown && facts.type !== 'normal' ? <PartTypeIcon type={facts.type} /> : undefined, {
                          'data-object-part': part
                      });
                  })}
            {work.attachments().map(row => chip(attachmentSelection(row.id), attachmentName(row), <AttachmentIcon row={row} />))}
            {work.context.tier !== 'phone' && (
                <button
                    type="button"
                    disabled={!!blocker}
                    title={blocker?.detail}
                    data-action="object-bar-attach"
                    onClick={() => work.ui.openDialog(ENEMY_DIALOGS.attach, undefined, [active ?? ''])}
                    className="inline-flex h-7 shrink-0 items-center gap-1 rounded-control px-2 text-ui-sm text-fg-3 outline-none hover:bg-hover hover:text-fg-1 focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-accent disabled:opacity-50"
                >
                    <Plus aria-hidden="true" className="size-3.5" />
                    {t('enemy.objectBar.attach')}
                </button>
            )}
        </div>
    );
}

/** 「原版」：按住时预览画原版的样子，松开回到改后。 */
function HoldOriginal({work}: {work: EnemyEdit}) {
    const set = work.ui.setShowOriginal,
        changed = editedCount(work.draft) > 0 || !!work.draft.appearance;
    return (
        <Button
            variant="outline"
            size="sm"
            className="pointer-events-auto bg-chrome/90 select-none"
            disabled={!changed}
            aria-pressed={work.ui.showOriginal}
            data-action="hold-original"
            onPointerDown={event => {
                event.currentTarget.setPointerCapture(event.pointerId);
                set(true);
            }}
            onPointerUp={() => set(false)}
            onPointerCancel={() => set(false)}
            onLostPointerCapture={() => set(false)}
            onKeyDown={event => {
                if (event.key === ' ' || event.key === 'Enter') {
                    event.preventDefault();
                    set(true);
                }
            }}
            onKeyUp={() => set(false)}
            onBlur={() => set(false)}
        >
            <History />
            {t('enemy.holdOriginal')}
        </Button>
    );
}

const ORIGINAL_VALUE_ROWS = 6;
/** 按住「原版」时列出改过的项在原版里是多少：只改了数值时模型看不出差别，这张卡就是按住的反馈。 */
function OriginalValues({work}: {work: EnemyEdit}) {
    const rows = differenceRows(work),
        shown = rows.slice(0, ORIGINAL_VALUE_ROWS);
    if (!rows.length) return null;
    return (
        <div
            role="status"
            data-original-values={rows.length}
            className="w-72 max-w-full rounded-control border border-accent-line bg-chrome/95 px-2.5 py-2 text-ui-sm shadow-md backdrop-blur"
        >
            <ul className="m-0 grid list-none gap-0.5 p-0">
                {shown.map(row => (
                    <li key={row.id} className="flex min-w-0 items-baseline gap-3">
                        <span className="min-w-0 flex-1 truncate text-fg-2" title={row.label}>
                            {row.label}
                        </span>
                        <span className="max-w-[55%] shrink-0 truncate text-right font-medium text-accent-ink tabular-nums">{row.original}</span>
                    </li>
                ))}
            </ul>
            {rows.length > shown.length && <p className="m-0 mt-1 text-fg-3">{t('enemy.originalValuesMore', {count: rows.length - shown.length})}</p>}
        </div>
    );
}

/** 模型：点部位或附加物选中它，指着时亮起，右键开对象菜单。左上是对象条，右上是工具条（外观模式里有可移动的对象时）和「⋯」，
 *  左下按住看原版，外观模式右下角一枚「以游戏为准」。 */
function ModelPane({work}: {work: EnemyEdit}) {
    const preview = React.useContext(EnemyPreviewContext)!.previewRef;
    const [tool, setTool] = React.useState<EnemyPreviewTool>('select');
    const [animation, setAnimation] = React.useState<EnemyPreviewAnimationState>({options: [], selected: null, playing: false});
    const [menu, setMenu] = React.useState<CompositionMenuRequest | null>(null);
    const mode = enemyMode(work.context.mode);
    // 手机上只读：不给摆放工具、不挂附加物、不更新作品截图；查看用的页签、视角按钮和按住看原版保留。
    const readOnly = work.context.tier === 'phone';
    const target = mode === 'appearance' && !readOnly ? work.stageTarget() : null,
        selected = work.selected();
    React.useEffect(() => {
        if (!target && tool !== 'select') setTool('select');
    }, [target, tool]);
    // 刚挂上一个新附加物：外观模式里直接带着移动手柄，拖一下就能摆到位。
    const attachmentCount = work.attachments().length,
        previousCount = React.useRef(attachmentCount),
        addedSelected = selected.kind === 'attachment';
    React.useEffect(() => {
        if (attachmentCount > previousCount.current && selected.kind === 'attachment' && mode === 'appearance') setTool('translate');
        previousCount.current = attachmentCount;
    }, [attachmentCount, addedSelected]); // eslint-disable-line react-hooks/exhaustive-deps
    const toolButtons = [
        ['select', 'enemy.transformSelect', MousePointer2, 'Q'],
        ['translate', 'enemy.transformMove', Move, 'W'],
        ['rotate', 'enemy.transformRotate', RotateCw, 'E'],
        ['scale', 'enemy.transformScale', Scaling, 'R']
    ] as const;
    const animationItems = animation.options.map((option, index) => ({
        value: option.id,
        label: t(option.default ? 'enemy.previewAnimationDefault' : 'enemy.previewAnimationNumbered', {
            number: index + 1,
            duration: numberText(option.duration)
        })
    }));
    const viewMenu = [
        {id: 'wire', label: t(work.ui.wire ? 'enemy.wireOff' : 'enemy.wireModel'), icon: <Grid3x3 />, run: () => work.ui.setWire(value => !value)},
        ...(readOnly
            ? []
            : [
                  {
                      id: 'shot',
                      label: t('enemy.updatePreviewShot'),
                      icon: <Camera />,
                      data: {'data-enemy-preview-shot': ''} as Record<`data-${string}`, string>,
                      run: () => {
                          void work
                              .savePreviewShot(() => preview.current?.capture() ?? Promise.resolve(null))
                              .then(
                                  saved =>
                                      notify(t(saved ? 'enemy.previewShotSaved' : 'enemy.previewShotEmpty'), {
                                          type: saved ? 'success' : 'error',
                                          id: 'enemy-preview-shot'
                                      }),
                                  error => work.ui.report(error)
                              );
                      }
                  }
              ])
    ];
    return (
        <section className="flex size-full min-h-0 min-w-0 flex-col bg-stage-3d" aria-label={t('enemy.modelCanvas')} data-enemy-viewport-mode={mode}>
            <div className="relative min-h-0 flex-1 overflow-hidden">
                <PreviewCanvas work={work} tool={tool} onTool={setTool} onAnimations={setAnimation} onMenu={setMenu} />
                <CompositionPointMenu work={work} request={menu} onClose={() => setMenu(null)} />
                <div
                    className="pointer-events-none absolute top-3 right-28 left-3 z-20 flex min-w-0"
                    data-stage-selection={work.context.selection.at(-1) ?? 'full'}
                >
                    <ObjectBar work={work} />
                </div>
                <div className="absolute top-3 right-3 z-20 flex items-start gap-1.5">
                    {target && (
                        <Toolbar label={t('enemy.viewTools')}>
                            <ToolbarGroup label={t('enemy.viewTools')}>
                                {toolButtons.map(([value, key, Icon, shortcut]) => (
                                    <ToolbarButton
                                        key={value}
                                        render={
                                            <IconButton
                                                size="icon-sm"
                                                label={t(key)}
                                                shortcut={<Kbd>{shortcut}</Kbd>}
                                                icon={<Icon />}
                                                aria-pressed={tool === value}
                                                onClick={() => setTool(value)}
                                            />
                                        }
                                    />
                                ))}
                            </ToolbarGroup>
                        </Toolbar>
                    )}
                    <span className="flex items-center gap-0.5 rounded-control border border-line bg-chrome/90 p-0.5 shadow-sm">
                        <IconButton size="icon-sm" label={t('enemy.frameModel')} shortcut={<Kbd>F</Kbd>} icon={<Crosshair />} onClick={work.ui.frame} />
                        <DropdownMenu>
                            <DropdownMenuTrigger render={<IconButton size="icon-sm" label={t('enemy.viewMore')} icon={<Ellipsis />} />} />
                            <DropdownMenuContent align="end">
                                <MenuActionItems actions={viewMenu} />
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </span>
                </div>
                <StageReadout work={work} />
                <div className="pointer-events-none absolute right-3 bottom-3 left-3 z-20 flex items-end justify-between gap-2">
                    <div className="flex min-w-0 flex-col items-start gap-2">
                        {work.ui.showOriginal && <OriginalValues work={work} />}
                        <HoldOriginal work={work} />
                    </div>
                    {mode === 'appearance' && (
                        <span className="mr-10 rounded-control border border-line bg-chrome/90 px-2 py-0.5 shadow-sm" data-enemy-approximate="">
                            <GameSupportMark level="approximate" />
                        </span>
                    )}
                </div>
            </div>
            <div
                className="flex shrink-0 min-w-0 flex-wrap items-center gap-2 border-t border-line bg-chrome px-3 py-1.5 text-label text-fg-3"
                data-preview-strip=""
            >
                {animationItems.length > 0 ? (
                    <div className="flex min-w-0 flex-1 items-center gap-2" data-preview-animation="">
                        <SelectField
                            label={t('enemy.previewAnimation')}
                            value={animation.selected ?? animationItems[0].value}
                            items={animationItems}
                            className="min-w-44 flex-1 sm:max-w-72"
                            onValueChange={value => preview.current?.setAnimation(value)}
                        />
                        <IconButton
                            size="icon-sm"
                            label={t(animation.playing ? 'enemy.previewAnimationPause' : 'enemy.previewAnimationPlay')}
                            icon={animation.playing ? <Pause /> : <Play />}
                            aria-pressed={animation.playing}
                            onClick={() => preview.current?.setAnimationPlaying(!animation.playing)}
                        />
                    </div>
                ) : (
                    <span data-preview-animation-empty="">{t('enemy.previewAnimationUnavailableShort')}</span>
                )}
            </div>
        </section>
    );
}

// ---- 视口叠加层：体型、距离环、发光 ----

const SIZE_ID = 'enemyData.ModelDatas[0].SizeRange';
const MELEE_RINGS = ['balancing.MeleeAttackDamageCheckRadius', 'behavior.MeleeAttackDistance'],
    RANGED_RINGS = ['behavior.RangedAttackDistance'];

function numberOf(work: EnemyEdit, id: string): number | null {
    const parameter = work.parameter(id),
        raw = parameter ? draftValue(work.draft, parameter) : undefined;
    // 距离区间（{Min,Max}）画外沿。
    const value = isRecord(raw) ? ((raw as Record<string, unknown>).Max ?? (raw as Record<string, unknown>).max) : raw;
    return isFiniteNumber(value) ? value : null;
}
function ringIds(work: EnemyEdit): string[] {
    const field = work.ui.focusField,
        focused = field ? Object.keys(RING_FIELDS).filter(id => field === 'parameter:' + id || field.includes(id)) : [];
    if (focused.length) return focused;
    const selected = work.selected();
    if (enemyMode(work.context.mode) === 'attack' && selected.kind === 'attack') {
        const form = attackForm(selected.ability.AbilityPrefab);
        if (form === 'melee') return MELEE_RINGS;
        if (form === 'tentacle' || form === 'projectile') return RANGED_RINGS;
    }
    return [];
}
function rings(work: EnemyEdit): {rings: EnemyPreviewRing[]; text: string | null} {
    const rows = ringIds(work).flatMap(id => {
        const radius = numberOf(work, id);
        return radius && radius > 0 ? [{id, radius, color: RING_FIELDS[id]!}] : [];
    });
    return {rings: rows.map(({radius, color}) => ({radius, color})), text: rows.length ? rows.map(row => numberText(row.radius) + ' m').join(' · ') : null};
}
/** 体型倍数：改后的「每只缩放」均值比原版均值。 */
function sizeFactor(work: EnemyEdit): number {
    const parameter = work.parameter(SIZE_ID);
    if (!parameter) return 1;
    const now = enemyPreviewSize(draftValue(work.draft, parameter)),
        base = enemyPreviewSize(Object.hasOwn(work.draft.baseValues, SIZE_ID) ? work.draft.baseValues[SIZE_ID] : parameter.value);
    if (!now || !base) return 1;
    const mean = (range: {min: number; max: number}) => (range.min + range.max) / 2,
        ratio = mean(now) / Math.max(mean(base), 1e-4);
    return Number.isFinite(ratio) && ratio > 0 ? ratio : 1;
}
/** 外观模式的发光近似：正在看的状态色，否则默认色；第四个数是亮度。 */
function glowLook(work: EnemyEdit): NonNullable<ModelPartAppearance['glow']> | null {
    const state = work.ui.glowState,
        sourceId = sourceEnemyId(work.currentPrototype(), work.draft.sourceVariant);
    const pick = (value: unknown) => (Array.isArray(value) && value.length >= 3 && value.every(item => typeof item === 'number') ? (value as number[]) : null);
    const stateValue = state
        ? (pick(work.draft.forgeFields?.['forge.eec.Model.Glow']?.[state]) ?? pick(vanillaEnemyField(sourceId, 'enemy.forge.eec.Model.Glow.' + state)?.value))
        : null;
    const color = stateValue ?? pick(work.draft.appearance?.glowColor) ?? pick(vanillaEnemyField(sourceId, 'enemy.forge.eec.Model.Glow.DefaultColor')?.value);
    if (!color) return null;
    const peak = Math.max(color[0]!, color[1]!, color[2]!, 1);
    return {color: [color[0]! / peak, color[1]! / peak, color[2]! / peak], brightness: Math.max(0.2, (color[3] ?? 1) * peak)};
}

/** 视口里环的读数：画了环时写出半径，环超出画面也看得到数。 */
function StageReadout({work}: {work: EnemyEdit}) {
    const {text} = rings(work);
    if (!text) return null;
    return (
        <span
            className="pointer-events-none absolute top-14 left-3 z-10 rounded-control border border-line bg-chrome/90 px-2 py-0.5 text-ui-sm tabular-nums text-fg-2 shadow-sm"
            data-enemy-rings=""
        >
            {text}
        </span>
    );
}

/** 右键至多挪这么几像素仍算点了一下（再多就是转视角）。 */
const MENU_SLOP = 4;
const NO_ATTACHMENTS: NonNullable<NonNullable<EnemyDraft['appearance']>['attachments']> = [];

/** 3D 预览：一次只加载一套模型；点部位或附加物就是选中它，右键（触屏长按）开它的菜单，点在空处开整只的菜单。
 *  每次保存被确认后截一张卡片图，从没截过的作品打开时补一张。按住「原版」时外形、颜色、比例与体型都按原版画。 */
function PreviewCanvas({
    work,
    tool,
    onTool,
    onAnimations,
    onMenu
}: {
    work: EnemyEdit;
    tool: EnemyPreviewTool;
    onTool: (tool: EnemyPreviewTool) => void;
    onAnimations: (state: EnemyPreviewAnimationState) => void;
    onMenu: (request: CompositionMenuRequest) => void;
}) {
    const host = React.useRef<HTMLDivElement>(null),
        preview = React.useContext(EnemyPreviewContext)!.previewRef;
    const latest = React.useRef(work);
    latest.current = work;
    const menuRef = React.useRef(onMenu);
    menuRef.current = onMenu;
    // 手机上只读：外壳只管检查器，视口里能改作品的手势（右键菜单、拖附加物、换工具）在这里拦下；选中、转视角照常。
    const phone = () => latest.current.context.tier === 'phone';
    const openMenu = React.useCallback((pick: EnemyPreviewPick | null, point: {x: number; y: number}) => {
        const current = latest.current;
        if (current.context.tier === 'phone') return;
        const target = pick?.kind === 'attachment' ? attachmentSelection(pick.id) : pick ? enemyPartForRegion(pick.region, current.partIds()) : null;
        if (target !== null && !current.context.selection.includes(target)) current.selectObject(target);
        menuRef.current({target, point});
    }, []);
    // 共享视口输入在 3D 里把右键交给转视角，只有触屏长按会报「菜单」；鼠标右键在这里按下抬起没怎么挪时当一次点。
    React.useEffect(() => {
        const element = host.current;
        if (!element) return;
        let press: {x: number; y: number} | null = null;
        const down = (event: PointerEvent) => {
            press = event.button === 2 && event.pointerType !== 'touch' ? {x: event.clientX, y: event.clientY} : null;
        };
        const up = (event: PointerEvent) => {
            const start = press;
            press = null;
            if (!start || event.button !== 2 || Math.hypot(event.clientX - start.x, event.clientY - start.y) > MENU_SLOP) return;
            const point = {x: event.clientX, y: event.clientY};
            openMenu(preview.current?.pickClient(point) ?? null, point);
        };
        element.addEventListener('pointerdown', down, {capture: true});
        element.addEventListener('pointerup', up, {capture: true});
        return () => {
            element.removeEventListener('pointerdown', down, {capture: true});
            element.removeEventListener('pointerup', up, {capture: true});
        };
    }, [openMenu, preview]);
    const input = useEditorViewport<never>({
        mode: '3d',
        camera: 'model',
        boxSelect: false,
        hitTest: point => preview.current?.hitTest(point) ?? {kind: 'empty'},
        hasSelection: () => !!latest.current.stageTarget(),
        onAction: action => {
            if (action.type === 'select') {
                const current = latest.current;
                const target = action.id?.startsWith(ENEMY_ATTACHMENT_HIT)
                    ? action.id
                    : action.id
                      ? enemyPartForRegion(action.id as EnemyPreviewRegion, current.partIds())
                      : null;
                current.context.select(target, action.mode);
                current.setHover(null);
                return;
            }
            if (phone() && (action.type === 'tool' || (action.type === 'move' && action.handle === null && action.id.startsWith(ENEMY_ATTACHMENT_HIT)))) return;
            if (action.type !== 'menu') {
                preview.current?.handleInput(action);
                return;
            }
            const view = preview.current;
            if (!view) return;
            const hit = action.hit,
                pick: EnemyPreviewPick | null =
                    hit.kind !== 'object'
                        ? null
                        : hit.id.startsWith(ENEMY_ATTACHMENT_HIT)
                          ? {kind: 'attachment', id: hit.id.slice(ENEMY_ATTACHMENT_HIT.length)}
                          : {kind: 'region', region: hit.id as EnemyPreviewRegion};
            openMenu(pick, view.toClient(action.at));
        }
    });
    const {store} = work.ui.workspace,
        key = work.ui.documentKey;
    React.useEffect(() => {
        let backfilled = false;
        const view = mountEnemyPreview(host.current!, {
            onViewport: input.viewportRef,
            onTool,
            onSelect: region => {
                const current = latest.current;
                current.togglePart(region ? enemyPartForRegion(region, current.partIds()) : null);
            },
            onSelectAttachment: id => latest.current.selectObject(attachmentSelection(id)),
            onHover: region => {
                const current = latest.current;
                current.setHover(region ? enemyPartForRegion(region, current.partIds()) : null);
            },
            onTransform: (target, value) => {
                const current = latest.current;
                if (current.context.tier === 'phone') return;
                try {
                    current.applyStageTransform(target, value);
                    current.context.seal();
                } catch (error) {
                    current.ui.report(error);
                }
            },
            onTransformPreview: (target, value) => latest.current.ui.setStageTransform(value ? {target, value} : null),
            onAnimations,
            onLoaded: () => {
                view.select(latest.current.highlightRegion());
                latest.current.ui.previewBuilt();
                if (backfilled) return;
                backfilled = true;
                const id = documentKeyId(key);
                void (async () => {
                    try {
                        if ((await workCaptures.list('enemy')).has(id)) return;
                        const image = await view.capture();
                        if (image) await workCaptures.put('enemy', id, image);
                    } catch (error) {
                        reportWorkCaptureFailure('enemy', id, error);
                    }
                })();
            }
        });
        preview.current = view;
        store.setCapture(key, () => view.capture());
        return () => {
            store.setCapture(key, null);
            preview.current = null;
            view.dispose();
        };
    }, [store, key, input.viewportRef, onTool, onAnimations, preview]);
    // 按住「原版」时画原版：同一个界面状态，作品换成全部还原后的那一份。
    // 预览来源与它们的键只随作品、来源库和隔离的部位变：按引用缓存，别的界面状态重渲时不重算。
    const original = work.ui.showOriginal,
        {draft, ui} = work,
        reset = React.useMemo(() => resetAll(draft, draft.updatedAt), [draft]),
        shown = original ? EnemyEdit.reading(reset, ui) : work;
    const mode = enemyMode(work.context.mode);
    const target = mode === 'appearance' ? work.stageTarget() : null,
        library = work.sources.visualLibrary,
        isolate = tool === 'select' || work.selected().kind === 'attachment' ? null : work.placementTarget(),
        shownDraft = shown.draft;
    // 界面状态每次渲染都是新对象；预览来源只读其中的来源库（ui.sources）。
    const sources = React.useMemo(() => EnemyEdit.reading(shownDraft, ui).previewSources(isolate), [shownDraft, ui.sources, isolate]); // eslint-disable-line react-hooks/exhaustive-deps
    const attachments = shownDraft.appearance?.attachments ?? NO_ATTACHMENTS;
    const {sourceKey, identity} = React.useMemo(
        () =>
            sources
                ? {
                      sourceKey: JSON.stringify([
                          sources.whole,
                          sources.ghost,
                          sources.sources.map(source => [
                              source.key,
                              source.entry.assetId,
                              source.regions,
                              source.tumor,
                              source.omitTumors,
                              Object.entries(source.materials).map(([region, entry]) => [region, entry!.assetId]),
                              source.local
                          ]),
                          attachments
                      ]),
                      identity: JSON.stringify(
                          sources.sources.map(source => [source.key, source.entry.assetId, source.regions, source.tumor, source.omitTumors])
                      )
                  }
                : {sourceKey: '', identity: ''},
        [sources, attachments]
    );
    React.useEffect(() => {
        const view = preview.current;
        if (!view) return;
        if (!sources) {
            view.clear();
            return;
        }
        void view.show(sources, library.catalog, attachments);
    }, [sourceKey, library]); // eslint-disable-line react-hooks/exhaustive-deps
    // 另一面（没按住时是原版，按住时是改后）的模型预先载进缓存：按下、松开都只在同一场景里换，不出加载提示。
    const otherDraft = original ? draft : reset,
        other = React.useMemo(() => EnemyEdit.reading(otherDraft, ui).previewSources(null), [otherDraft, ui.sources]), // eslint-disable-line react-hooks/exhaustive-deps
        otherKey = React.useMemo(
            () =>
                other ? JSON.stringify(other.sources.map(source => [source.entry.assetId, Object.values(source.materials).map(entry => entry!.assetId)])) : '',
            [other]
        );
    React.useEffect(() => {
        preview.current?.preload(other, library.catalog);
    }, [otherKey, library, preview]); // eslint-disable-line react-hooks/exhaustive-deps
    React.useEffect(() => {
        preview.current?.setTransform(target, tool);
    }, [target, tool, identity, preview]);
    // 颜色与发光按预览区域画：部位自己的值盖在整只的颜色上（单项合并），没有自己值的部位用整只的颜色。
    const looks = shown.draft.appearance?.looks,
        lookKey = JSON.stringify(looks ?? null) + '|' + identity;
    const shownRef = React.useRef(shown);
    shownRef.current = shown;
    React.useEffect(() => {
        const current = shownRef.current,
            whole = current.partLook('full'),
            regions = new Map<EnemyPreviewRegion, ModelPartAppearance>();
        if (whole) regions.set('shell', whole);
        for (const part of current.partIds()) {
            const region = current.previewRegion(part),
                own = current.drawnLook(part),
                merged = own || whole ? {...whole, ...own} : undefined;
            if (region && merged) regions.set(region, {...regions.get(region), ...merged});
        }
        preview.current?.setPartLooks(regions);
    }, [lookKey, preview]);
    const glow = mode === 'appearance' ? glowLook(shown) : null,
        glowKey = JSON.stringify(glow);
    React.useEffect(() => {
        preview.current?.setEnemyGlow(glow);
    }, [glowKey, identity, preview]); // eslint-disable-line react-hooks/exhaustive-deps
    const size = sizeFactor(shown);
    React.useEffect(() => {
        preview.current?.setSize(size);
    }, [size, identity, preview]);
    const ringSpec = rings(work).rings,
        ringKey = JSON.stringify(ringSpec);
    React.useEffect(() => {
        preview.current?.setRings(ringSpec);
    }, [ringKey, identity, preview]); // eslint-disable-line react-hooks/exhaustive-deps
    const crack = work.ui.crack;
    React.useEffect(() => {
        preview.current?.setCrack(crack);
    }, [crack?.id, crack?.stage, identity, preview]); // eslint-disable-line react-hooks/exhaustive-deps
    const proportions = shown.proportions(),
        proportionKey = JSON.stringify(proportions);
    React.useEffect(() => {
        preview.current?.setProportions(proportions);
    }, [proportionKey, identity, preview]); // eslint-disable-line react-hooks/exhaustive-deps
    const selected = work.highlightRegion(),
        picked = work.selected(),
        attachment = picked.kind === 'attachment' ? picked.row.id : null;
    React.useEffect(() => {
        preview.current?.select(selected);
    }, [selected, identity, preview]);
    React.useEffect(() => {
        preview.current?.selectAttachment(attachment);
    }, [attachment, identity, preview]);
    const paint = enemyHoverPaintPart(work.ui.hover, work.activePart());
    const hover = paint ? work.previewRegion(paint) : null;
    React.useEffect(() => {
        preview.current?.setHover(hover);
    }, [hover, identity, preview]);
    const wire = work.ui.wire;
    React.useEffect(() => {
        preview.current?.setWire(wire);
    }, [wire, preview]);
    return <div ref={host} className="e1-preview" data-preview-host="" data-hover-part={work.ui.hover || ''} data-show-original={original ? '' : undefined} />;
}
