import {Box, DoorOpen, Ellipsis, Flag, LogOut, PlaneLanding, Plus, Replace, Settings2, Workflow} from 'lucide-react';
import {getLanguage, t} from '../../../../shared/i18n/i18n.ts';
import {cn} from '../../../../shared/lib/utils.ts';
import {Button, IconButton} from '../../../../shared/ui/button.tsx';
import {SimpleTooltip} from '../../../../shared/ui/tooltip.tsx';
import {DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger} from '../../../../shared/ui/menu.tsx';
import type {Tone} from '../../../../shared/visual/tone.ts';
import {mapObjectiveIssues, type MapObjectiveIssue} from '../../../../forge/map/map-objective-checks.ts';
import {mapCarryItemIds} from '../../../../forge/map/map-carry-items.ts';
import {freeBulkheadLayer, primaryLayerLayout} from '../../../../forge/map/map-objective-layers.ts';
import {objectiveLayerMissing} from '../../../../forge/map/map-native-objective.ts';
import {objectiveKey, planObjectives, type PlanObjective} from '../../../../forge/map/map-objective-zones.ts';
import type {ObjectiveContext} from '../../../../forge/map/map-native-objective-context.ts';
import {nativeNumber} from '../../../../forge/map/map-native-values.ts';
import {extractionPoint, extractionPointId, extractionSummary, nativeExitRooms} from '../../../../forge/map/map-extraction.ts';
import {ExtractionScanFields} from '../../inspector/map-extraction-fields.tsx';
import type {MapProject, NativeMapProject} from '../../../../forge/map/map-types.ts';
import {zoneTitle} from '../../../../forge/map/map-zone-alias.ts';
import {authoringFields, useMapStore, type MapState} from '../../state/map-state.ts';
import {NativeAuthoring, type NativeEditorController} from '../../inspector/map-native-editor.tsx';
import {objectiveBulkheadEntry, openObjectiveBulkheadEntry} from '../../map-creation-entry-targets.ts';
import {levelDialogs} from '../../map-summary-dialog.ts';
import {roomTitle} from '../../../../forge/map/map-room-title.ts';
import {createObjectiveLayer} from '../../shell/map-layer-creation.tsx';
import {ObjectivesDialogBody} from '../map-level-panes.tsx';
import {ObjectiveTypeIcon, objectiveIssuesOf, objectiveLayerName, objectiveTypeName, openObjectiveTypeDialog} from '../map-objective-layers.tsx';
import {mainObjective} from '../../../../forge/map/map-starting-waves.ts';
import {FactLine, LevelDialogRow, PanelCard, PanelStack} from './map-panel-card.tsx';

type Layer = 0 | 1 | 2;
const ts = (key: string, params?: Record<string, unknown>) => t('mapShell.' + key, params as never);
const ui = (key: string, params?: Record<string, unknown>) => t('mapNativeObjectiveUi.' + key, params);
const layerTone: Record<Layer, Tone> = {0: 'objective-main', 1: 'objective-secondary', 2: 'objective-overload'};
const layerBuilt = (project: MapProject, layer: Layer) =>
    layer === 0 || (project.native?.levelFields[layer === 1 ? 'SecondaryLayerEnabled' : 'ThirdLayerEnabled'] === true && !!primaryLayerLayout(project, layer));

export function MapObjectivesPanel({store}: {store: MapState}) {
    useMapStore(store, s => [...authoringFields(s), s.sel.selection] as const);
    if (!store.doc.project) return null;
    return (
        <PanelStack data-panel="objectives" data-level-section="objectives">
            <NativeAuthoring store={store}>
                {({project, controller}) =>
                    project.native ? <LayerCards store={store} project={project as NativeMapProject} controller={controller} /> : null
                }
            </NativeAuthoring>
            <ExtractionCard store={store} />
            {/* 目标设置的宽弹窗：层卡 ⋯、问题定位与地址都按 `objectives` 这一行打开它；面板上不另占一行。 */}
            <div hidden>
                <LevelDialogRow row="objectives" icon={Flag} tone="objective-main" label={ts('objectives.settings')} value="" size="xl" flush>
                    <ObjectivesDialogBody store={store} />
                </LevelDialogRow>
            </div>
        </PanelStack>
    );
}

function LayerCards({store, project, controller}: {store: MapState; project: NativeMapProject; controller: NativeEditorController}) {
    const issues = mapObjectiveIssues(project, getLanguage(), mapCarryItemIds(store.doc.rundown?.carryItems)).filter(
        issue => issue.code !== 'objective-native-data-loading'
    );
    const rows = planObjectives(project);
    return (
        <>
            {([0, 1, 2] as const).map(layer => (
                <LayerCard
                    key={layer}
                    store={store}
                    project={project}
                    controller={controller}
                    layer={layer}
                    rows={rows.filter(row => row.context.layer === layer)}
                    issues={issues}
                />
            ))}
        </>
    );
}

/** 任务做完以后选中它：检查器显示这项任务，画布对准它。 */
const focusObjective = (store: MapState, target: ObjectiveContext | null) => {
    if (target) void store.focusSelection({type: 'objective', id: objectiveKey(target)});
};

function LayerCard({
    store,
    project,
    controller,
    layer,
    rows,
    issues
}: {
    store: MapState;
    project: NativeMapProject;
    controller: NativeEditorController;
    layer: Layer;
    rows: readonly PlanObjective[];
    issues: readonly MapObjectiveIssue[];
}) {
    const tone = layerTone[layer],
        name = objectiveLayerName(layer),
        built = layerBuilt(project, layer);
    const missing = built && objectiveLayerMissing(project, layer);
    const main = rows.find(row => !row.context.chainId);
    const entrance = layer > 0 && built ? objectiveBulkheadEntry(project, layer) : null;
    const typeDialog = (request: Parameters<typeof openObjectiveTypeDialog>[2]) =>
        void openObjectiveTypeDialog(store, controller, request)
            .then(target => focusObjective(store, target))
            .catch(store.report);
    const settings = () => {
        if (main) controller.focusObjective(main.context);
        void store.openGoal('task');
    };
    const triggers = () => {
        if (!main) return;
        void store.setSelection({type: 'objective', id: main.key}).then(ok => {
            if (ok) store.openInspectorTab('when');
        });
    };
    const menu =
        main && !missing ? (
            <DropdownMenu>
                <DropdownMenuTrigger
                    render={
                        <IconButton size="icon-sm" icon={<Ellipsis />} label={ts('objectives.layerMenu', {layer: name})} data-objective-layer-menu={layer} />
                    }
                />
                <DropdownMenuContent align="end" className="min-w-48">
                    <DropdownMenuItem onClick={settings}>
                        <Settings2 />
                        {ts('objectives.settings')}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => typeDialog({mode: 'replace', target: main.context})}>
                        <Replace />
                        {ts('objectives.replace')}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={triggers}>
                        <Workflow />
                        {ts('objectives.triggers')}
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
        ) : null;
    if (!built) {
        const next = freeBulkheadLayer(project) === layer;
        return (
            <Button
                size="sm"
                variant="ghost"
                className="w-full justify-start"
                data-objective-layer={layer}
                data-objective-empty={layer}
                data-create-objective-layer={layer}
                disabled={!next}
                disabledReason={next ? undefined : ts('objectives.thirdNeedsSecondary')}
                title={next ? ts(layer === 1 ? 'objectives.secondaryHow' : 'objectives.thirdHow') : undefined}
                onClick={() => void createObjectiveLayer(store).catch(store.report)}
            >
                <Plus />
                {ts(layer === 1 ? 'createSecondaryLayer' : 'createThirdLayer')}
            </Button>
        );
    }
    return (
        <PanelCard icon={Flag} tone={tone} edge={tone} title={name} actions={menu} data-objective-layer={layer} data-layer-built="">
            {entrance ? (
                <button
                    type="button"
                    className="flex min-h-row items-center gap-2 rounded-control px-1 text-left text-ui-sm text-fg-3 hover:bg-hover"
                    data-objective-bulkhead-entry={layer}
                    onClick={() => void openObjectiveBulkheadEntry(store, layer)}
                >
                    <DoorOpen className="size-3.5" />
                    {ts('objectives.entrance')}
                </button>
            ) : null}
            {missing ? (
                <div className="grid justify-items-start gap-2 px-1 py-1">
                    <p className="m-0 text-ui-sm text-fg-2">{ui('layerNoTaskHelp')}</p>
                    <Button size="sm" data-objective-create={layer} onClick={() => typeDialog({mode: 'create', layer})}>
                        {ui('chooseTask')}
                    </Button>
                </div>
            ) : (
                <>
                    <ol className="m-0 grid list-none gap-1 p-0" aria-label={ui('taskOrder', {layer: name})}>
                        {rows.map((row, index) => (
                            <StepRow
                                key={row.key}
                                store={store}
                                project={project}
                                row={row}
                                position={index + 1}
                                issues={objectiveIssuesOf(issues, row.context)}
                            />
                        ))}
                    </ol>
                    <button
                        type="button"
                        data-objective-add={layer}
                        onClick={() => typeDialog({mode: 'add', layer})}
                        className="flex min-h-row items-center justify-center gap-1.5 rounded-control border border-dashed border-line-strong bg-transparent text-ui-sm text-fg-2 hover:bg-hover hover:text-fg-1 focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-accent [&_svg]:size-3.5"
                    >
                        <Plus />
                        {ts('objectives.addTask')}
                    </button>
                </>
            )}
        </PanelCard>
    );
}

/** 一步：序号、任务类型、它在哪些区域；缺东西时第二行写第一条缺的。 */
function StepRow({
    store,
    project,
    row,
    position,
    issues
}: {
    store: MapState;
    project: MapProject;
    row: PlanObjective;
    position: number;
    issues: readonly MapObjectiveIssue[];
}) {
    const selected = store.sel.selection?.type === 'objective' && store.sel.selection.id === row.key;
    const zones = [...new Set(row.zones.map(zone => zone.zoneId))].map(id => zoneTitle(project, id));
    const error = issues.find(issue => issue.severity === 'error'),
        warning = issues.find(issue => issue.severity === 'warning');
    return (
        <li className="min-w-0">
            <button
                type="button"
                data-objective-task={row.key}
                aria-current={selected || undefined}
                onClick={() => void store.focusSelection({type: 'objective', id: row.key})}
                className={cn(
                    'grid w-full min-w-0 cursor-pointer grid-cols-[1.5rem_minmax(0,1fr)_auto] items-center gap-2 rounded-control border px-2 py-1.5 text-left outline-none [font:inherit] focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-accent',
                    selected ? 'border-accent bg-accent-soft' : 'border-line bg-panel hover:bg-hover'
                )}
            >
                <span
                    aria-hidden="true"
                    className="flex size-6 items-center justify-center rounded-full bg-raised text-ui-sm font-semibold text-fg-2 tabular-nums"
                >
                    {position}
                </span>
                <span className="grid min-w-0 gap-0.5">
                    <span className="flex min-w-0 items-center gap-1.5 text-ui text-fg-1">
                        <ObjectiveTypeIcon type={row.type} />
                        <span className="truncate">{objectiveTypeName(row.type)}</span>
                    </span>
                    {error || warning ? (
                        <SimpleTooltip label={(error ?? warning)!.message}>
                            <span className={cn('truncate text-ui-sm', error ? 'text-danger-ink' : 'text-warn')}>{(error ?? warning)!.message}</span>
                        </SimpleTooltip>
                    ) : null}
                </span>
                {zones.length ? (
                    <SimpleTooltip label={zones.join('、')}>
                        <span className="max-w-[7rem] truncate rounded-[3px] bg-raised px-1.5 py-0.5 text-ui-sm text-fg-2">{zones.join('、')}</span>
                    </SimpleTooltip>
                ) : (
                    <span />
                )}
            </button>
        </li>
    );
}

/** 撤离卡：撤离只有一个，三选一。回到起始电梯；用一间原版出口房自带的撤离（只列带原版撤离的房间，只有一间时一键）；
 *  或者在任意能定位的房间里放一个撤离点（在 3D 里放）。撤离点的位置在选中后的侧栏里改；房间自带撤离的半径和颜色就在这张卡里改。
 *  撤离扫描本身在主要目标的设置里。 */
function ExtractionCard({store}: {store: MapState}) {
    const project = store.doc.project!,
        extraction = project.extraction,
        point = extractionPoint(project),
        roomExit = extraction?.kind === 'room' ? extraction : null,
        exitRooms = nativeExitRooms(project);
    const summary = extractionSummary(project, undefined, room => roomTitle(project, room, store.doc.nativeTemplates));
    const select = () => void store.focusSelection({type: 'extraction-point', id: extractionPointId, roomId: point?.roomId});
    const useRoom = (roomId: string) => store.command('extraction.useRoom', {room: roomId});
    const roomButton = (
        <Button
            size="sm"
            variant={roomExit ? 'secondary' : 'outline'}
            aria-pressed={!!roomExit}
            disabled={!exitRooms.length}
            title={exitRooms.length ? undefined : t('mapExtraction.useRoomNone')}
            data-extraction-room=""
            onClick={exitRooms.length === 1 ? () => useRoom(exitRooms[0].id) : undefined}
        >
            <DoorOpen />
            {t('mapExtraction.useRoom')}
        </Button>
    );
    return (
        <PanelCard {...levelDialogs.row('exit')} icon={LogOut} tone="ok" title={ts('objectives.extraction')} data-objective-extraction="">
            <div
                {...levelDialogs.dialog('exit')}
                className="grid min-w-0 gap-2"
                data-goal-section="exit"
                data-editor-field="goal-exit"
                data-active-extraction={extraction?.kind ?? ''}
            >
                {extraction?.kind !== 'elevator' && (
                    <FactLine label={ts('levelRow.exit')} value={summary ?? ts('levelRow.exitMissing')} problem={!extraction} data-extraction-summary="" />
                )}
                <div className="grid min-w-0 gap-1 [&_button]:justify-start">
                    <Button
                        size="sm"
                        variant={extraction?.kind === 'elevator' ? 'secondary' : 'ghost'}
                        className="aria-pressed:bg-accent-soft aria-pressed:text-accent-ink"
                        aria-pressed={extraction?.kind === 'elevator'}
                        data-extraction-elevator=""
                        onClick={() => store.command('extraction.useElevator')}
                    >
                        <PlaneLanding />
                        {t('mapExtraction.useElevator')}
                    </Button>
                    {exitRooms.length > 1 ? (
                        <DropdownMenu>
                            <DropdownMenuTrigger render={roomButton} />
                            <DropdownMenuContent align="start">
                                {exitRooms.map(room => (
                                    <DropdownMenuItem key={room.id} data-extraction-room-choice={room.id} onClick={() => useRoom(room.id)}>
                                        {roomTitle(project, room, store.doc.nativeTemplates)}
                                    </DropdownMenuItem>
                                ))}
                            </DropdownMenuContent>
                        </DropdownMenu>
                    ) : (
                        roomButton
                    )}
                    <Button size="sm" variant={point ? 'outline' : 'secondary'} data-extraction-place-3d="" onClick={() => store.beginExtractionPlacement()}>
                        <Box />
                        {t(point ? 'mapExtraction.replace3d' : 'mapExtraction.place3d')}
                    </Button>
                    {point ? (
                        <Button size="sm" variant="ghost" data-extraction-select="" onClick={select}>
                            <Settings2 />
                            {t('mapExtraction.adjust')}
                        </Button>
                    ) : null}
                </div>
                {roomExit ? <ExtractionScanFields store={store} exit={roomExit} /> : null}
            </div>
            <NativeAuthoring store={store}>
                {({game, data, controller}) => {
                    const main = mainObjective(game, data);
                    if (!main) return null;
                    return (
                        <FactLine
                            label={ts('objectives.exitScan')}
                            value={nativeNumber(main.objective.ChainedPuzzleAtExit) ? ts('objectives.exitScanSet') : ts('objectives.exitScanNone')}
                            action={ts('objectives.change')}
                            onAction={() => {
                                controller.focusObjective({layer: 0});
                                void store.openGoal('task');
                            }}
                            data-objective-exit-scan=""
                        />
                    );
                }}
            </NativeAuthoring>
        </PanelCard>
    );
}
