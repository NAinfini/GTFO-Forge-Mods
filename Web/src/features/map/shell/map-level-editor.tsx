import {isMapEquipmentField} from '../review/map-equipment-problems.ts';
import {mapConnectorProblems} from '../review/map-connector-problems.ts';
import {useCallback, useEffect, useLayoutEffect, useMemo, useSyncExternalStore, type ReactNode} from 'react';
import {Box, Check, ChevronDown, Download, FolderOpen, Plus, Skull} from 'lucide-react';
import {getLanguage, onLanguageChange, t} from '../../../shared/i18n/i18n.ts';
import {Button} from '../../../shared/ui/button.tsx';
import {DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger} from '../../../shared/ui/menu.tsx';
import {EditorShell, useEditor} from '../../../shared/editor/shell.tsx';
import type {EditorContext, EditorDefinition} from '../../../shared/editor/definition.ts';
import {mapBottomPanel} from '../level/map-level-drawer.tsx';
import {useEditorDocumentSource} from '../../../shared/editor/document.ts';
import type {EditorCommand} from '../../../shared/editor/commands.ts';
import type {MapRundown} from '../../../forge/map/map-document.ts';
import type {MapProject} from '../../../forge/map/map-types.ts';
import {useMapStore, type MapState} from '../state/map-state.ts';
import {decodeSelection, encodeSelection} from '../state/map-selection.ts';
import {copiedSelection, copySelection} from '../../../shared/editor/selection.ts';
import {useMapNativeWaveProblems} from '../review/use-map-native-wave-problems.ts';
import {useMapRoomDecorationProblems} from '../review/use-map-room-decoration-problems.ts';
import {takeRundownProblem} from '../review/map-problem-navigation.ts';
import {useMapSentryToolLibrary} from '../review/map-sentry-tools.ts';
import {placementGroundRevision, subscribePlacementGround} from '../../../forge/map/map-placement-ground.ts';
import {useMapExportDefinition} from '../export/map-export.tsx';
import {useEnemyMapLibrary} from '../../enemy-editor/enemy-map-library.ts';
import {mapLevelRowDialogs, mapLevelRowPanel} from '../state/map-view.ts';
import {MapDraftContext} from '../inspector/map-fields.tsx';
import {MapModelIcons} from '../map-object-icons.tsx';
import {PlanStage, ViewStage} from '../viewport/map-view-stage.tsx';
import {MapAddDialog} from '../place/map-add-dialog.tsx';
import {MechanismDialogs} from '../mechanism/mechanism-panel.tsx';
import {OverlayConnections} from '../level/map-overlay-connections.tsx';
import {MapSlotPickBar} from '../mechanism/mechanism-pick.tsx';
import {openAdd} from '../place/map-add-context.ts';
import {exitPlacement} from '../place/map-place-actions.tsx';
import {mapInspectorPages} from '../inspector/map-properties.tsx';
import {duplicateSelection} from '../inspector/map-inspector.tsx';
import {deleteTerminalSelection} from '../inspector/map-authoring-panels.tsx';
import {mapInspectorHeader} from '../inspector/map-inspector-header.tsx';
import {behaviorOverlayHost} from '../../logic/behavior-overlay-editor.tsx';
import {behaviorOverlayTarget, mapBehaviorOverlaySource, readMapBehaviorIssueField, readMapBehaviorLedgerField} from '../map-behavior-host.ts';
import {MapShellSync} from './map-shell-sync.tsx';
import {levelFieldRow, mapLibraryPages} from './map-level-panels.tsx';
import {MapAssistantLink} from '../assistant/map-assistant-link.tsx';
import {MapLevelOverview} from '../level/panels/map-level-overview.tsx';
import {MapProblemsPage} from '../level/panels/map-check-panel.tsx';
import {SimpleTooltip} from '../../../shared/ui/tooltip.tsx';
import {enemyRange, levelEnemyTotals} from '../review/map-balance.ts';
import {useMapSpawnData} from '../state/map-panel-data.ts';

/** 「单关」编辑器定义：作品是整份 Rundown（撤销历史只有一条），编辑的是其中一关。左边是 68px 的图标栏加一次一页的
 *  面板（房间与区域、简报、开局与补给、目标与撤离、敌人与波次、灯光与环境、触发与变量、检查；顶栏「检查」打开最后
 *  一页）；中间是平面图与 3D，下面是按需打开的波次清单与刷怪表抽屉。右栏只编辑选中的东西；不选中时是关卡概览。
 *  面包屑回到 Rundown 或换一关。 */

const tr = (key: string, params?: Record<string, unknown>) => t('map.' + key, params as never);
const shell = (key: string, params?: Record<string, unknown>) => t('mapShell.' + key, params as never);

const levelOf = (rundown: MapRundown, id: string): MapProject | null => rundown.expeditions.find(entry => entry.id === id)?.project ?? null;

/** 面包屑：Rundown 名回到 Rundown 页；关卡名是下拉——换一关、新增一关、打开别的作品，以及备份整份 Rundown。
 *  顶栏其余位置只留检查与导出；维度在「房间与区域」的树上切换。 */
function Breadcrumb({state, context, expeditionId}: {state: MapState; context: EditorContext<MapRundown>; expeditionId: string}) {
    const rundown = context.document,
        project = levelOf(rundown, expeditionId);
    return (
        <>
            <Button
                id="rundown-title"
                variant="ghost"
                size="sm"
                className="min-w-0 shrink text-fg-2 in-data-[tier=narrow]:hidden"
                onClick={() => state.openRundown(state.doc.documentId!)}
            >
                <span className="truncate">{rundown.name}</span>
            </Button>
            <span aria-hidden="true" className="shrink-0 text-fg-4 in-data-[tier=narrow]:hidden">
                /
            </span>
            <DropdownMenu>
                <DropdownMenuTrigger
                    render={<Button id="expedition-title" variant="ghost" size="sm" aria-current="page" className="min-w-0 font-medium text-fg-1" />}
                >
                    <span className="truncate">{project?.name || t('editorShell.untitled')}</span>
                    <ChevronDown />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-72">
                    {rundown.expeditions.map(entry => (
                        <DropdownMenuItem
                            key={entry.id}
                            data-expedition-switch={entry.id}
                            onClick={() => {
                                if (entry.id !== expeditionId) state.openExpedition(entry.id);
                            }}
                        >
                            {entry.id === expeditionId ? <Check /> : <span className="size-4" />}
                            <span className="min-w-0 [overflow-wrap:anywhere]">{entry.project.name}</span>
                        </DropdownMenuItem>
                    ))}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onClick={state.addExpedition}>
                        <Plus />
                        {tr('addExpedition')}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={state.openProjects}>
                        <FolderOpen />
                        {t('common.work.open')}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem id="rundown-backup-menu" onClick={() => void state.backupRundown()}>
                        <Download />
                        {tr('backupRundownJson')}
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
        </>
    );
}
/** 状态栏：房间与敌人的规模。敌人只数读区域平衡账本（与画布区卡片、关卡概览同一来源）；有警报波次时另有增援，写「+」。 */
function LevelStatus({store, project}: {store: MapState; project: MapProject}) {
    const {data} = useMapSpawnData(store);
    const ledger = useMemo(() => (data ? levelEnemyTotals(project, data) : null), [project, data]);
    const range = (value: {min: number; max: number} | undefined) => (ledger ? enemyRange(value ?? {min: 0, max: 0}) : '—');
    const fixed = range(ledger?.sources.fixed),
        random = range(ledger?.sources.random),
        total = range(ledger?.total);
    const waves = !!project.waves?.length;
    const rooms = shell('statusRooms', {count: project.rooms.length});
    const enemies = shell('statusEnemyTotal', {total, more: waves ? '+' : ''});
    return (
        <SimpleTooltip label={rooms + ' · ' + shell(waves ? 'statusEnemiesWaves' : 'statusEnemies', {fixed, random, total})}>
            <span id="map-stats" tabIndex={0} aria-label={rooms + ' · ' + enemies} className="flex items-center gap-3 tabular-nums">
                <span className="flex items-center gap-1">
                    <Box aria-hidden className="size-3.5 text-fg-3 @min-[640px]/dock:hidden" />
                    <span className="@min-[640px]/dock:hidden">{project.rooms.length}</span>
                    <span className="@max-[640px]/dock:hidden">{rooms}</span>
                </span>
                <span data-enemy-range className="flex items-center gap-1">
                    <Skull aria-hidden className="size-3.5 text-fg-3 @min-[640px]/dock:hidden" />
                    <span className="@min-[640px]/dock:hidden">
                        {total}
                        {waves && '+'}
                    </span>
                    <span className="@max-[640px]/dock:hidden">{enemies}</span>
                </span>
            </span>
        </SimpleTooltip>
    );
}

function SettleBlankOnClose({state, children}: {state: MapState; children: ReactNode}) {
    useEffect(() => () => state.settleBlankBehavior(), [state]);
    return children;
}

export function MapLevelEditor({state, documentKey, expeditionId}: {state: MapState; documentKey: string; expeditionId: string}) {
    const language = useSyncExternalStore(onLanguageChange, getLanguage, getLanguage);
    // 画布关掉（覆盖层卸下）时，「从空白开始」那份没加卡的行为整份撤掉。
    const mapBehaviorHost = useMemo(() => {
        const host = behaviorOverlayHost(mapBehaviorOverlaySource, JSON.stringify([documentKey, expeditionId]), context => (
            <OverlayConnections state={state} context={context} />
        ));
        return {
            ...host,
            render: (target: string, context: Parameters<typeof host.render>[1]) => (
                <SettleBlankOnClose key={target} state={state}>
                    {host.render(target, context)}
                </SettleBlankOnClose>
            )
        };
    }, [documentKey, expeditionId, state]);
    const floorRevision = useSyncExternalStore(subscribePlacementGround, placementGroundRevision, placementGroundRevision);
    // 抽屉的展开、页签和刷怪表的作用域只在视图里：它们一变就重画外壳，外壳再取一次 bottomPanel。
    const [roomTool, pointPlacement] = useMapStore(
        state,
        s =>
            [
                s.view.roomTool,
                s.sel.pointPlacement,
                s.doc.nativeTemplates,
                s.doc.catalog,
                s.view.connectorIssues,
                s.view.drawerOpen,
                s.view.drawerTab,
                s.sel.scope
            ] as const
    );
    const connectorReport = state.view.connectorIssues;
    const source = useEditorDocumentSource(() => state.editorSource(documentKey, expeditionId), [state, documentKey, expeditionId]);
    const templates = state.doc.nativeTemplates;
    const enemyLibrary = useEnemyMapLibrary(),
        sentryTools = useMapSentryToolLibrary(state.doc.rundown);
    const nativeWaveProblems = useMapNativeWaveProblems(state, documentKey, language, expeditionId, enemyLibrary, sentryTools);
    const exportDefinition = useMapExportDefinition(state, documentKey, enemyLibrary, expeditionId, nativeWaveProblems);
    const decorationProblems = useMapRoomDecorationProblems(state, expeditionId);
    const problemsPage = useCallback(
        (context: EditorContext<MapRundown>) => (
            <MapProblemsPage state={state} context={context} enemyLibrary={enemyLibrary} nativeWaveProblems={nativeWaveProblems} />
        ),
        [state, enemyLibrary, nativeWaveProblems]
    );
    const definition = useMemo<EditorDefinition<MapRundown>>(
        () => ({
            kind: 'rundown',
            // 面包屑读作「Rundown / 作品名 / 关卡名」：首段与 Rundown 页同名，关卡名自己在最后一段。
            label: t('common.kind.rundown'),
            back: {label: tr('backParent'), run: () => state.openRundown(documentKey)},
            name: rundown => levelOf(rundown, expeditionId)?.name ?? '',
            document: source,
            check: rundown =>
                [
                    ...exportDefinition.blockers(rundown),
                    ...nativeWaveProblems(rundown, expeditionId),
                    // 整份作品的装备问题和读取核对（正在检查 / 读不回来）每一关都要看见。
                    ...nativeWaveProblems.all(rundown).filter(row => row.id.startsWith('equipment:') || row.id.startsWith('document:')),
                    ...decorationProblems,
                    ...(connectorReport && connectorReport.project === state.doc.project && rundown === state.doc.authoringRundown
                        ? mapConnectorProblems(connectorReport.project, connectorReport.issues, language, templates)
                        : [])
                ].filter(row => !('exportOnly' in row && row.exportOnly)),
            describe: (rundown, id) => {
                const project = levelOf(rundown, expeditionId),
                    value = decodeSelection(id);
                return project && value ? state.describeSelection(project, value) : null;
            },
            header: context => {
                const project = levelOf(context.document, expeditionId),
                    primary = context.selection.at(-1),
                    value = primary ? decodeSelection(primary) : null;
                return mapInspectorHeader(
                    state,
                    project && value ? state.describeSelection(project, value) : project ? {type: t('common.kind.level'), name: project.name} : null,
                    context.selection
                );
            },
            leftDefault: 'closed',
            library: mapLibraryPages({state, project: context => levelOf(context.document, expeditionId), problems: problemsPage}),
            canvasTool: roomTool,
            assistant: () => <MapAssistantLink store={state} />,
            checkPanel: 'check',
            problemsPage,
            placing: !!pointPlacement,
            fieldPanel: (field, context) => {
                if (field.startsWith('map-connector:')) {
                    const selection = decodeSelection(field.slice('map-connector:'.length));
                    if (selection) void state.focusSelection(selection);
                    return null;
                }
                if (isMapEquipmentField(field)) {
                    state.openRundownPage('equipment');
                    return null;
                }
                // 波次清单在画布下方的抽屉里：翻到波次页，那一行自己滚到眼前（对象已由外壳选中）。
                if (field.startsWith('wave-list:')) {
                    state.view.setDrawer(true, 'waves');
                    return 'enemies';
                }
                const ledgerBehavior = readMapBehaviorLedgerField(field);
                if (ledgerBehavior) {
                    void state.openLibrary('triggers').then(() => state.view.focusLedgerBehavior(ledgerBehavior));
                    return null;
                }
                const behavior = readMapBehaviorIssueField(field);
                if (behavior) {
                    context.openBehavior(
                        behaviorOverlayTarget(
                            expeditionId,
                            behavior.id,
                            behavior.node ? {node: behavior.node, port: behavior.port, parameter: behavior.parameter} : undefined
                        )
                    );
                    return null;
                }
                // 整关设置在左栏的某一页：直接摆在页上的由外壳找到并聚焦；在一行弹窗里的，先打开那一行再聚焦字段。
                const row = levelFieldRow(field);
                if (!row) return null;
                // 地图生成在没有选中时的关卡概览里：先取消选中再打开那一行。
                if (row === 'generation') {
                    void state.clearSelection().then(ok => {
                        if (ok) void state.openLevelRow(row, field);
                    });
                    return null;
                }
                if (mapLevelRowDialogs.has(row) || row === 'globals') void state.openLevelRow(row, field);
                return mapLevelRowPanel[row];
            },
            // 不选中时右栏是关卡概览；选中以后是检查器自己的页（面板头、页签与多选归检查器）。
            inspector: context =>
                state.sel.selection ? mapInspectorPages(state, context.selection) : [{id: 'settings', render: () => <MapLevelOverview store={state} />}],
            viewport: () => (
                <>
                    <MapShellSync state={state} selection />
                    <RundownProblemLocation state={state} documentKey={documentKey} expeditionId={expeditionId} />
                    <MapAddDialog store={state} />
                    <MechanismDialogs store={state} />
                    <MapSlotPickBar store={state} />
                    <MapNarrowSync state={state} />
                    <section id="map-workbench-stage" className="map-workbench-stage" aria-label={tr('viewport')}>
                        <div className="map-workbench-canvases">
                            <PlanStage store={state} />
                            <ViewStage store={state} />
                        </div>
                    </section>
                </>
            ),
            commands: context => levelCommands(state, context),
            breadcrumb: context => <Breadcrumb state={state} context={context} expeditionId={expeditionId} />,
            // 对象上的行为在覆盖层里改：读写的都是这一关行为库里的那一份。
            behaviorHost: mapBehaviorHost,
            export: exportDefinition,
            status: ({document}) => {
                const project = levelOf(document, expeditionId);
                return project ? <LevelStatus store={state} project={project} /> : null;
            },
            // 波次表与刷怪表只在「敌人与波次」页出现；连接页每个模式都有。
            bottomPanel: ({document, mode}) => {
                const project = levelOf(document, expeditionId);
                return project ? mapBottomPanel(state, project, mode === 'enemies') : null;
            }
        }),
        [
            state,
            source,
            documentKey,
            expeditionId,
            templates,
            language,
            floorRevision,
            enemyLibrary.library,
            enemyLibrary.loading,
            enemyLibrary.error,
            enemyLibrary.refresh,
            sentryTools.library,
            sentryTools.loading,
            sentryTools.error,
            nativeWaveProblems,
            decorationProblems,
            exportDefinition,
            mapBehaviorHost,
            connectorReport,
            roomTool,
            pointPlacement
        ]
    );
    return (
        <MapDraftContext.Provider value={state.doc.drafts}>
            <MapModelIcons catalog={state.doc.catalog} carryItems={state.doc.rundown?.carryItems}>
                <EditorShell definition={definition} className="map-level-editor" />
            </MapModelIcons>
        </MapDraftContext.Provider>
    );
}

/** 选中的是一条终端（只选了它一项）：Delete 键走检查器头部「删除」同一个函数。 */
const selectedTerminal = (state: MapState) => {
    const selection = state.sel.selection;
    return selection?.type === 'terminal' && !state.multiSelected() ? selection : null;
};

/** 这一关自己的命令：对象、视图、左栏 8 页与 Esc。撤销、重做、保存、检查与导出由外壳给。 */
function levelCommands(state: MapState, context: EditorContext<MapRundown>): EditorCommand[] {
    const edit = shell('groupEdit'),
        create = shell('groupCreate'),
        view = shell('groupView');
    const menuOpen = () => !!document.querySelector('[role="menu"]');
    /** 多选就各复制一份并选上副本；单选走检查器「复制」同一个函数。 */
    const duplicateKeys = (keys: readonly string[]) => {
        if (keys.length > 1) {
            const copies = state.duplicateSelections(keys);
            if (copies.length) context.select(copies);
            else state.report(Error(t('mapShell.place.noDuplicate')));
        } else duplicateSelection(state);
    };
    return [
        {
            id: 'map.delete',
            label: tr('delete'),
            group: edit,
            shortcuts: ['Delete', 'Backspace'],
            disabledReason: state.canDeleteSelected() || selectedTerminal(state) ? undefined : shell('nothingToDelete'),
            run: () => {
                const terminal = selectedTerminal(state);
                if (terminal) deleteTerminalSelection(state, terminal);
                else void state.deleteSelected();
            }
        },
        {id: 'map.duplicate', label: t('editorShell.viewportRow.duplicate'), group: edit, shortcuts: ['Ctrl+D'], run: () => duplicateKeys(context.selection)},
        {
            id: 'map.selectAll',
            label: t('editorShell.viewportRow.selectAll'),
            group: edit,
            shortcuts: ['Ctrl+A'],
            run: () => context.select(state.doc.project?.rooms.map(room => encodeSelection({type: 'room', id: room.id})) ?? [])
        },
        {
            id: 'map.copy',
            label: t('editorShell.viewportRow.copy'),
            group: edit,
            shortcuts: ['Ctrl+C'],
            run: () => copySelection('map', context.selection)
        },
        {
            id: 'map.paste',
            label: t('editorShell.viewportRow.paste'),
            group: edit,
            shortcuts: ['Ctrl+V'],
            run: () => {
                const keys = copiedSelection('map');
                if (keys.length === 1) state.adoptShellSelection(keys[0]);
                if (keys.length) duplicateKeys(keys);
            }
        },
        {id: 'map.teleport', label: t('map.teleportHere'), group: edit, shortcuts: ['T'], run: state.teleportSelected},
        {id: 'map.add', label: t('mapAdd.title'), group: create, shortcuts: ['Shift+A'], run: () => openAdd(state)},
        {id: 'map.addExpedition', label: tr('addExpedition'), group: create, shortcuts: ['Alt+N'], run: state.addExpedition},
        {
            id: 'map.frameView',
            label: shell('cmdFrameView'),
            group: view,
            shortcuts: ['F'],
            run: () => {
                if (state.view.shown !== '2d' && !state.view.previewRequested) state.view.requestPreview();
                else state.view.frameView();
            }
        },
        {id: 'map.plan2d', label: shell('plan2d'), group: view, run: () => state.setLayout('2d')},
        {id: 'map.view3d', label: shell('view3d'), group: view, run: () => state.setLayout('3d')},
        {id: 'map.viewSplit', label: shell('viewSplit'), group: view, run: () => state.setLayout('split')},
        // Esc 一次只处理一层：菜单自己先消费；定点摆放中就取消摆放；否则清掉选中（右栏随之收起）。
        {
            id: 'map.levelRoot',
            label: shell('cmdLevelRoot'),
            group: view,
            shortcuts: ['Escape'],
            run: () => {
                if (menuOpen()) return;
                if (state.sel.pointPlacement) {
                    exitPlacement(state);
                    return;
                }
                void state.clearSelection();
            }
        }
    ];
}

/** 画布区放不下两块各 320 px 的窗格并排（堆叠与手机宽度，或侧栏占去了中间）：把这件事告诉 store，
 *  已选的并排就只显示结构图，切换条只给 2D 和 3D。 */
function MapNarrowSync({state}: {state: MapState}) {
    const {tier} = useEditor<MapRundown>();
    useLayoutEffect(() => {
        const stage = document.getElementById('map-workbench-stage');
        const apply = () => state.view.setNarrow(tier === 'stack' || tier === 'phone' || (stage?.clientWidth ?? Infinity) < 640);
        apply();
        const observer = new ResizeObserver(apply);
        if (stage) observer.observe(stage);
        return () => observer.disconnect();
    }, [state, tier]);
    return null;
}

/** Navigate first, then hand the original address to the destination shell's existing locator. */
function RundownProblemLocation({state, documentKey, expeditionId}: {state: MapState; documentKey: string; expeditionId: string}) {
    const context = useEditor<MapRundown>();
    useLayoutEffect(() => {
        const field = takeRundownProblem(state, documentKey, expeditionId);
        if (!field) return;
        state.adoptShellSelection(field.object);
        context.locate(field);
    }, [state, documentKey, expeditionId, context.locate]);
    return null;
}
