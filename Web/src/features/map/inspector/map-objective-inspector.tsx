import {mapGroupProps, mapControlsIn, mapControlText} from '../../../forge/map/map-fields.ts';

import {CheckField, ChoiceField, MapField, PickedSummary} from './map-fields.tsx';
/** 目标作为一个被选中的对象：反应堆、HSU、中央发电机组、电池分发、任务终端、上行……这些任务的 Inspector。
 *
 *  任务设备不是房间里的一件东西，游戏按目标块在候选区域里生成它，所以它的身份是“哪一层的第几项任务”
 *  （`objectiveKey`），不是坐标。左侧「目标与撤离」列出三层的任务并标出还缺什么；选中一项以后，
 *  它的类型、完成方式、还缺什么、自己的设置、各阶段的事件和它的关联都在这里。
 *  写入全部走原生编辑器的同一个 `mutate`，数据模型与导出不变。 */
import {createContext, useContext, useState, type ReactNode} from 'react';
import {ArrowRight, Flag, Layers3, MapPin, Plus, TextCursorInput, Trash2} from 'lucide-react';
import {getLanguage, t} from '../../../shared/i18n/i18n.ts';
import {cn} from '../../../shared/lib/utils.ts';
import {Button, IconButton} from '../../../shared/ui/button.tsx';
import {ListRow} from '../../../shared/ui/list-row.tsx';
import {PanelBody, PanelSection} from '../../../shared/ui/panel-section.tsx';
import {Tabs, TabsContent, TabsList, TabsTrigger} from '../../../shared/ui/tabs.tsx';
import {focusEditorField} from '../../../shared/editor/inspector.tsx';
import {closeSummaryDialogs} from '../map-summary-dialog.ts';
import {DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger} from '../../../shared/ui/menu.tsx';
import {nativeTextResource} from '../../../forge/map/map-native-text.ts';
import {TextResourceField} from './text-resource-field.tsx';
import {editNativeBlock} from '../../../forge/map/map-native-document.ts';
import {nativeEnum} from '../../../forge/map/native-schema.ts';
import {nativeOptionLabel} from './map-native-option-label.ts';
import {nativeNumber, nativeObject, nativeString} from '../../../forge/map/map-native-values.ts';
import {editChainedObjective} from '../../../forge/map/map-native-objective.ts';
import {objectiveRepair, objectiveRepairField, objectiveDeviceAddContext} from '../map-objective-repair.ts';
import {openAdd} from '../place/map-add-context.ts';
import {mapObjectiveIssues, type MapObjectiveIssue} from '../../../forge/map/map-objective-checks.ts';
import {mapCarryItemIds} from '../../../forge/map/map-carry-items.ts';
import {
    objectiveLayerOf,
    objectiveReference,
    resolveObjectiveContext,
    type ObjectiveContext,
    type ResolvedObjectiveContext
} from '../../../forge/map/map-native-objective-context.ts';
import {zoneTitle} from '../../../forge/map/map-zone-alias.ts';
import type {MapProject, NativeBlock, NativeMapProject} from '../../../forge/map/map-types.ts';
import type {MapState} from '../state/map-state.ts';
import {MapPanelSection} from '../map-info.tsx';
import {inspectNativeEvent} from './map-authoring-panels.tsx';
import {NativeAuthoring, NativeEditorController, openObjective, type NativeAuthoringView} from './map-native-editor.tsx';
import {ObjectiveSettingsEditor, hasObjectiveSettings, hasObjectivePlacement, objectiveItemListField} from '../level/map-native-objectives.tsx';
import {useEditor} from '../../../shared/editor/shell.tsx';
import {encodeSelection} from '../state/map-selection.ts';
import {watchMapDraftScope} from '../state/map-drafts.ts';
import {
    objectiveIssuesOf,
    objectiveLayerName,
    objectivePlace,
    objectiveTypeName,
    ObjectiveTypeIcon,
    openObjectiveTypeDialog
} from '../level/map-objective-layers.tsx';
import {ObjectiveActivationSettings, ObjectiveHostEvents, ReactorOptions, ReactorWaveSettings} from './map-objective-events.tsx';
import {objectiveTypeLabelKey} from '../../../forge/map/map-objective-zones.ts';
import {objectiveKey, parseObjectiveKey, planObjectives, type PlanObjective} from '../../../forge/map/map-objective-zones.ts';
import type {InspectorSettingsPageId} from '../state/map-selection.ts';
import {MapResourceBehaviors} from './map-resource-behaviors.tsx';
import {MapTaskNeeds} from '../map-task-flow.tsx';
import {extractionRoomId} from '../../../forge/map/map-extraction.ts';
import {sameEdition} from '../state/edition.ts';

const ui = (key: string, params?: Record<string, unknown>) => t('mapNativeObjectiveUi.' + key, params);

/** 这份详情画在哪一个目标上、画在哪里：右栏检查器（跟着画布选中的目标），或「目标与任务物」弹窗（跟着弹窗自己的当前项）。
 *  弹窗里的详情不碰画布与检查器的选中，要去画布上的地方（区域、问题）先关弹窗。 */
interface ObjectiveScope {
    id: string;
    dialog: boolean;
}
const ObjectiveScopeContext = createContext<ObjectiveScope | null>(null);
function useObjectiveScope(): ObjectiveScope {
    const scope = useContext(ObjectiveScopeContext);
    if (!scope) throw Error('objective detail outside an ObjectiveScope');
    return scope;
}
const inScope = (scope: ObjectiveScope, content: ReactNode) => <ObjectiveScopeContext value={scope}>{content}</ObjectiveScopeContext>;

/** 按目标键找工程里的目标（目标已经不在工程里是 null）。 */
function findObjective(store: MapState, id: string): PlanObjective | null {
    const project = store.doc.project;
    if (!project) return null;
    return planObjectives(project).find(row => row.key === id) ?? null;
}
/** 当前选中的目标（选中的不是目标，或目标已经不在工程里，都是 null）。 */
function selectedObjective(store: MapState): PlanObjective | null {
    const selection = store.sel.selection;
    return selection?.type === 'objective' ? findObjective(store, selection.id) : null;
}

/** 标题一行：任务类型名；上下文是它在哪一层的第几项（和左栏的序号一致）。 */
function objectiveHeadingOf(store: MapState, objective: PlanObjective | null): {title: string; context: string} | null {
    const project = store.doc.project;
    if (!project || !objective) return null;
    const typeKey = objectiveTypeLabelKey(objective.type);
    return {title: typeKey ? t(typeKey) : t('mapGameUi.objectiveTypeMissing'), context: objectivePlace(project, objective.context)};
}
export const objectiveHeading = (store: MapState) => objectiveHeadingOf(store, selectedObjective(store));

/** 「目标与任务物」弹窗右边：选中那一项任务的详情——设置与概览、关联放在「设置」，开始 / 完成时的事件放在「触发」。
 *  和检查器里是同一套组件，只是画在这一项自己的位置，不碰画布与检查器的选中。 */
export function ObjectiveDetail({store, id}: {store: MapState; id: string}) {
    const [page, setPage] = useState<'settings' | 'triggers'>('settings');
    const objective = findObjective(store, id),
        heading = objectiveHeadingOf(store, objective);
    if (!objective || !heading)
        return (
            <section className="map-list-detail-body map-list-detail-empty" data-objective-detail="">
                <p className="map-help">{t('mapInspector.noObjectivePlacement')}</p>
            </section>
        );
    const pages = objectiveSettingsPages(store, id, true);
    return (
        <section className="map-list-detail-body" data-objective-detail={id} aria-label={heading.title}>
            <header className="map-list-detail-head">
                <div>
                    <h3 className="flex items-center gap-2">
                        <ObjectiveTypeIcon type={objective.type} />
                        {heading.title}
                    </h3>
                    <p>{heading.context}</p>
                </div>
            </header>
            <Tabs size="sm" value={page} onValueChange={value => setPage(value as typeof page)} className="min-w-0 gap-3">
                <TabsList aria-label={t('editorShell.inspectorPages')}>
                    <TabsTrigger value="settings">{t('editorShell.page.settings')}</TabsTrigger>
                    <TabsTrigger value="triggers">{t('editorShell.page.triggers')}</TabsTrigger>
                </TabsList>
                <TabsContent value="settings">
                    <PanelBody>
                        {pages.length > 1
                            ? pages.map(group => (
                                  <PanelSection key={group.id} title={t('mapShell.settingsTabs.' + group.id)} data-settings-group={group.id}>
                                      {group.content}
                                  </PanelSection>
                              ))
                            : (pages[0]?.content ?? null)}
                        <ObjectiveRelations store={store} id={id} dialog />
                    </PanelBody>
                </TabsContent>
                <TabsContent value="triggers">
                    <PanelBody>
                        <ObjectiveWhen store={store} id={id} dialog />
                    </PanelBody>
                </TabsContent>
            </Tabs>
        </section>
    );
}

/** 一个目标的原生视图：目标数据块与它所在布局解析好了才渲染内容。 */
function ObjectiveView({
    store,
    children
}: {
    store: MapState;
    children: (
        view: NativeAuthoringView,
        resolved: ResolvedObjectiveContext & {objective: NonNullable<ResolvedObjectiveContext['objective']>},
        zoneName: (index: number) => string
    ) => ReactNode;
}) {
    const context = parseObjectiveKey(useObjectiveScope().id);
    if (!context) return null;
    return (
        <NativeAuthoring store={store}>
            {view => {
                let resolved: ResolvedObjectiveContext;
                try {
                    resolved = resolveObjectiveContext(view.game, view.data, context);
                } catch {
                    return <p className="map-help">{t('mapShell.startupObjectiveUnavailable')}</p>;
                }
                const objective = resolved.objective;
                if (!objective) return <p className="map-help">{t('mapShell.startupObjectiveUnavailable')}</p>;
                return children(view, {...resolved, objective}, index => view.controller.zoneNameIn(resolved.layoutId, index));
            }}
        </NativeAuthoring>
    );
}
function ObjectiveSettingsFields({
    store,
    view,
    type,
    target,
    zoneName
}: {
    store: MapState;
    view: NativeAuthoringView;
    type: number;
    target: ObjectiveContext;
    zoneName: (index: number) => string;
}) {
    const editor = useEditor(),
        documentId = store.doc.documentId,
        expeditionId = store.doc.expeditionId,
        {dialog} = useObjectiveScope();
    const scope = {documentId, expeditionId, target};
    return (
        <ObjectiveSettingsEditor
            type={type}
            game={view.game}
            data={view.data}
            mutate={view.mutate}
            run={view.controller.run}
            target={target}
            zoneName={zoneName}
            draftSource={view.project}
            draftScope={JSON.stringify([documentId, expeditionId, target.layer, target.chainId ?? null])}
            onDraftFocus={
                dialog
                    ? () => {
                          focusEditorField(document.querySelector<HTMLElement>('[data-objective-detail]'), objectiveItemListField);
                      }
                    : objectiveItemDraftFocus(store, editor, scope)
            }
            watchDraftDeparture={retire => watchObjectiveItemDraftDeparture(store, {documentId, expeditionId, target, source: view.project}, retire)}
        />
    );
}
/** Use the shared reveal and locate paths, including a collapsed or mobile inspector. */
function objectiveItemDraftFocus(
    store: MapState,
    editor: Pick<ReturnType<typeof useEditor>, 'reveal' | 'locate'>,
    scope: {documentId: string | null; expeditionId: string | null; target: ObjectiveContext}
): () => void {
    return () => {
        if (!store.closed && store.doc.documentId === scope.documentId && store.doc.expeditionId === scope.expeditionId) {
            editor.reveal('inspector');
            editor.locate({object: encodeSelection({type: 'objective', id: objectiveKey(scope.target)}), page: 'settings', field: objectiveItemListField});
        }
    };
}
/** UI-only unmount is not departure. Observe the existing owner's actual document/level transition. */
function watchObjectiveItemDraftDeparture(
    store: MapState,
    scope: {documentId: string | null; expeditionId: string | null; target?: ObjectiveContext; source?: MapProject},
    retire: () => void
): () => void {
    const original = scope.target && scope.source ? objectiveDraftTarget(scope.source, scope.target) : undefined;
    const isCurrent = () => {
        if (store.doc.documentId !== scope.documentId || store.doc.expeditionId !== scope.expeditionId) return false;
        if (!scope.target || !original) return true;
        const current = objectiveDraftTarget(store.doc.project, scope.target);
        // Missing read context is not proof that the target was removed.
        return (
            current === undefined ||
            (current !== null &&
                current.reference === original.reference &&
                (current.type === undefined || original.type === undefined || current.type === original.type))
        );
    };
    return watchMapDraftScope({isCurrent, subscribe: store.doc.subscribe, signal: store.signal}, retire);
}
function objectiveDraftTarget(project: MapProject | null, target: ObjectiveContext): {reference: string; type: number | undefined} | null | undefined {
    if (!project?.native) return undefined;
    try {
        const layer = objectiveLayerOf(project.native.levelFields, target);
        if (!layer) return undefined;
        if (target.chainId !== undefined) {
            const entries = layer.ChainedObjectiveData;
            if (!Array.isArray(entries) || entries.some(entry => typeof nativeObject(entry)?.authorId !== 'string')) return undefined;
            if (!entries.some(entry => nativeObject(entry)?.authorId === target.chainId)) return null;
        }
        const row = objectiveReference(project.native.levelFields, target);
        if (!row) return null;
        const reference = row.DataBlockId;
        if (typeof reference === 'number') return {reference: 'vanilla:' + reference, type: undefined};
        const pointer = nativeObject(reference);
        if (pointer?.$ref !== 'block' || typeof pointer.id !== 'string') return undefined;
        const block = project.native.blocks.find(block => block.id === pointer.id && block.type === 'WardenObjective');
        return {reference: 'block:' + pointer.id, type: nativeNumber(block?.fields.Type)};
    } catch {
        return undefined;
    }
}

/** 目标的设置页。每一页最上面是这项任务的概览（类型、完成方式、还缺什么）；反应堆拆成“基本 / 波次”两页，
 *  其余任务只有一张“设置”页；普通 HSU 与“探索并撤离”除了放在哪没有自己的设置，这一页说清去哪里摆放。 */
export function objectiveSettingsPages(store: MapState, id: string, dialog = false): {id: InspectorSettingsPageId; content: ReactNode}[] {
    const objective = findObjective(store, id);
    if (!objective) return [];
    const scope: ObjectiveScope = {id, dialog};
    const context = objective.context,
        type = objective.type;
    const page = (content: ReactNode, overview = true) =>
        inScope(
            scope,
            <div className="map-native-sidebar map-objective-sidebar grid min-w-0 gap-2">
                {overview ? <ObjectiveOverview store={store} /> : null}
                {content}
                {overview ? <ObjectiveItemOptions store={store} /> : null}
            </div>
        );
    const text = {id: 'text' as const, content: page(<ObjectiveText store={store} />, false)};
    if (type === 1 || type === 2)
        return [
            {
                id: 'basic',
                content: page(
                    <ObjectiveView store={store}>
                        {(view, resolved) => <ReactorOptions data={view.data} objective={resolved.objective} resolved={resolved} mutate={view.mutate} />}
                    </ObjectiveView>
                )
            },
            {
                id: 'waves',
                content: page(
                    <ObjectiveView store={store}>
                        {(view, resolved, zoneName) => (
                            <ReactorWaveSettings
                                store={store}
                                project={view.project}
                                game={view.game}
                                data={view.data}
                                objective={resolved.objective}
                                resolved={resolved}
                                mutate={view.mutate}
                                signal={store.signal}
                                zoneName={zoneName}
                            />
                        )}
                    </ObjectiveView>,
                    false
                )
            },
            text
        ];
    if (type !== null && hasObjectiveSettings(type))
        return [
            {
                id: 'settings',
                content: page(
                    <ObjectiveView store={store}>
                        {(view, resolved, zoneName) => (
                            <div className="grid min-w-0 gap-3" data-editor-field="objective-settings">
                                <ObjectiveSettingsFields store={store} view={view} type={type} target={context} zoneName={zoneName} />
                                {type !== 4 ? (
                                    <ObjectiveActivationSettings
                                        store={store}
                                        project={view.project}
                                        game={view.game}
                                        data={view.data}
                                        objective={resolved.objective}
                                        resolved={resolved}
                                        mutate={view.mutate}
                                    />
                                ) : null}
                            </div>
                        )}
                    </ObjectiveView>
                )
            },
            text
        ];
    return [
        {
            id: 'settings',
            content: page(
                <div className="grid gap-3" data-objective-placement-only="">
                    {type === 4 ? (
                        !dialog && (
                            <Button size="sm" variant="secondary" onClick={() => void store.openGoal('exit')}>
                                {t('mapShell.levelRow.exit')}
                                <ArrowRight />
                            </Button>
                        )
                    ) : (
                        <>
                            <ObjectiveView store={store}>
                                {(view, resolved) => (
                                    <ObjectiveActivationSettings
                                        store={store}
                                        project={view.project}
                                        game={view.game}
                                        data={view.data}
                                        objective={resolved.objective}
                                        resolved={resolved}
                                        mutate={view.mutate}
                                    />
                                )}
                            </ObjectiveView>
                            <Button size="sm" variant="secondary" className="justify-self-start" onClick={() => void openObjectivePlacement(store, context)}>
                                {t('mapInspector.objectiveOpenPlacement')}
                            </Button>
                        </>
                    )}
                </div>
            )
        },
        text
    ];
}

/** Common objective item options use the same native write as the task-specific fields. */
function ObjectiveItemOptions({store}: {store: MapState}) {
    return (
        <ObjectiveView store={store}>
            {({game, data, mutate}, resolved) => {
                const objective = resolved.objective,
                    id = objective.persistentID;
                const edit = (key: string, value: NativeBlock[string]) =>
                    mutate(draft =>
                        editNativeBlock(draft, data, 'WardenObjective', id, row => {
                            row[key] = value;
                        })
                    );
                const policy = nativeNumber(objective.WardenObjectiveSpecialUpdateType) ?? 0,
                    item = nativeNumber(objective.GenericItemFromStart) ?? 0;
                const policies = (nativeEnum('eWardenObjectiveSpecialUpdateType')?.members ?? []).map(
                    member => [String(member.value), ui('items.update.' + member.value)] as const
                );
                const ids = [...new Set([...(data.Item?.Blocks ?? []), ...(game.blocks.Item ?? [])].map(row => row.persistentID))];
                if (item && !ids.includes(item)) ids.unshift(item);
                return (
                    <details key={id} open={!!item || policy !== 0 || objective.DoNotMarkPickupItemsAsWardenObjectives === true} data-objective-item-options="">
                        <summary className="cursor-pointer py-1 text-ui font-semibold text-fg-2 hover:text-fg-1">{ui('items.title')}</summary>
                        <div className="grid gap-1">
                            <ChoiceField
                                label={ui('items.update')}
                                value={String(policy)}
                                choices={
                                    policies.some(row => row[0] === String(policy)) ? policies : [[String(policy), ui('items.currentUpdate')], ...policies]
                                }
                                onCommit={value => edit('WardenObjectiveSpecialUpdateType', Number(value))}
                            />
                            <ChoiceField
                                searchable
                                label={ui('items.start')}
                                value={String(item)}
                                choices={[
                                    [String(0), ui('items.none')],
                                    ...ids
                                        .filter(id => id > 0)
                                        .map(id => [String(id), nativeOptionLabel('Item', id, game, data) ?? ui('items.missing')] as const)
                                ]}
                                onCommit={value => edit('GenericItemFromStart', Number(value))}
                            />
                            <CheckField
                                label={ui('items.mark')}
                                checked={objective.DoNotMarkPickupItemsAsWardenObjectives !== true}
                                onCommit={value => edit('DoNotMarkPickupItemsAsWardenObjectives', !value)}
                            />
                        </div>
                    </details>
                );
            }}
        </ObjectiveView>
    );
}

/** 任务概览：类型（换类型走和左栏同一个弹窗）、连续任务的完成方式、检查面板里这一项还缺的东西。 */
function ObjectiveOverview({store}: {store: MapState}) {
    const {id, dialog} = useObjectiveScope(),
        objective = findObjective(store, id);
    if (!objective) return null;
    return (
        <NativeAuthoring store={store}>
            {({controller, project, data}) => {
                const context = objective.context,
                    issues = objectiveIssuesOf(mapObjectiveIssues(project, getLanguage(), mapCarryItemIds(store.doc.rundown?.carryItems)), context);
                const native = project.native ? (project as NativeMapProject) : null;
                const win = context.chainId && native ? (nativeNumber(objectiveReference(native.native.levelFields, context)?.WinCondition) ?? 0) : null;
                return (
                    <div className="grid gap-2" data-objective-overview="">
                        <PickedSummary
                            label={t('mapInspector.objectiveType')}
                            value={objectiveTypeName(objective.type)}
                            action={
                                <IconButton
                                    size="icon-sm"
                                    icon={<ObjectiveTypeIcon type={objective.type} />}
                                    label={ui('changeTask', {name: objectiveTypeName(objective.type)})}
                                    data-objective-type-change=""
                                    onClick={() =>
                                        void openObjectiveTypeDialog(store, controller, {mode: 'replace', target: context}).then(
                                            target => target && showObjective(store, target, dialog)
                                        )
                                    }
                                />
                            }
                        />
                        {win !== null && native ? (
                            <MapField
                                control="map-native-objectives.winCondition"
                                value={String(win)}
                                onCommit={value =>
                                    controller.mutateAuthoring(native, draft => editChainedObjective(draft, data, context, {winCondition: Number(value)}))
                                }
                            />
                        ) : null}
                        {issues.length > 0 && (
                            <section className="grid gap-1" data-editor-field="objective-requirements" aria-label={ui('requirements')}>
                                <h4 className="m-0 text-ui-sm font-semibold text-fg-2">{ui('requirements')}</h4>
                                <ul className="m-0 grid list-none gap-0.5 p-0">
                                    {issues.map((issue, index) => (
                                        <li key={issue.code + index}>
                                            <button
                                                type="button"
                                                disabled={!issue.objectId}
                                                onClick={() => {
                                                    if (issue.objectId) {
                                                        if (dialog) closeSummaryDialogs();
                                                        void store.focusSelection({type: 'zone', id: issue.objectId});
                                                    }
                                                }}
                                                className={cn(
                                                    'flex w-full items-start gap-1.5 rounded-key px-1 py-0.5 text-left text-ui-sm enabled:hover:bg-hover',
                                                    issue.severity === 'error' ? 'text-danger-ink' : 'text-warn'
                                                )}
                                            >
                                                <span
                                                    aria-hidden="true"
                                                    className={cn(
                                                        'mt-1.5 size-1.5 shrink-0 rounded-full',
                                                        issue.severity === 'error' ? 'bg-danger' : 'bg-warn'
                                                    )}
                                                />
                                                <span className="min-w-0 flex-1">{issue.message}</span>
                                                {issue.objectId ? <MapPin aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" /> : null}
                                            </button>
                                            <div data-editor-field={objectiveRepairField(issue)}>
                                                <ObjectiveRepairAction store={store} project={project} issue={issue} type={objective.type} context={context} />
                                            </div>
                                        </li>
                                    ))}
                                </ul>
                            </section>
                        )}
                        <MapTaskNeeds store={store} target={context} />
                    </div>
                );
            }}
        </NativeAuthoring>
    );
}

/** 做完一步后看这一项：弹窗里只换弹窗自己的当前项，检查器里选中它。 */
async function showObjective(store: MapState, target: ObjectiveContext, dialog: boolean): Promise<void> {
    if (dialog && store.doc.native instanceof NativeEditorController) {
        store.doc.native.focusObjective(target);
        return;
    }
    await openObjective(store, target);
}

/** These are the existing authoring routes, not a second task setup or automatic mutation. */
function ObjectiveRepairAction({
    store,
    project,
    issue,
    type,
    context
}: {
    store: MapState;
    project: MapProject;
    issue: MapObjectiveIssue;
    type: number | null;
    context: ObjectiveContext;
}) {
    const editor = useEditor(),
        {dialog} = useObjectiveScope(),
        repair = objectiveRepair(issue, getLanguage());
    if (!repair) return null;
    if (repair.kind === 'allocation') {
        const zone = project.zones.find(row => row.id === issue.objectId);
        if (!zone) return null;
        return (
            <MapField
                control="native.map.LevelLayout.Zones.AllowSmallPickupsAllocation"
                value={zone.nativeFields.AllowSmallPickupsAllocation === true}
                onCommit={value => {
                    if (sameEdition(store.doc.project, project))
                        store.change(next => {
                            const target = next.zones.find(row => row.id === zone.id);
                            if (target) target.nativeFields.AllowSmallPickupsAllocation = value;
                        });
                }}
            />
        );
    }
    const act = async () => {
        if (!sameEdition(store.doc.project, project)) return;
        if (repair.kind === 'task' && store.doc.native instanceof NativeEditorController) {
            const target = await openObjectiveTypeDialog(store, store.doc.native, {mode: 'replace', target: context});
            if (target) await showObjective(store, target, dialog);
            return;
        }
        if (repair.kind === 'timing') {
            const {layer, chainId} = context;
            await store.commandBatch([{command: 'objective.repairEvents', args: {layer, ...(chainId ? {chain: chainId} : {})}}]);
            return;
        }
        // 这几条会改画布上的选中或打开检查器，先收起弹窗。
        if (repair.kind === 'room') {
            if (dialog) closeSummaryDialogs();
            await store.addRoomFromLibrary({zoneId: issue.objectId, role: repair.room});
            return;
        }
        if (repair.kind === 'device') {
            if (dialog) closeSummaryDialogs();
            if (issue.objectId && !(await store.setSelection({type: 'zone', id: issue.objectId}))) return;
            openAdd(store, objectiveDeviceAddContext(project, issue, type, repair.device));
            return;
        }
        if (repair.kind === 'placement' && type !== null && hasObjectivePlacement(type)) {
            await openObjectivePlacement(store, context);
            return;
        }
        if (repair.kind === 'waves') {
            if (dialog) closeSummaryDialogs();
            store.openInspectorTab('waves');
            return;
        }
        const code = issue.code.replace(/^objective-/, ''),
            native = typeof issue.path?.[0] === 'string' ? issue.path[0] : code.startsWith('count-') ? code.slice(6) : undefined;
        const field =
            repair.field ?? (native ? mapControlsIn(`objective.type.${type}`).find(row => row.path === native)?.key : undefined) ?? 'objective-settings';
        if (dialog) {
            focusEditorField(document.querySelector<HTMLElement>('[data-objective-detail]'), field);
            return;
        }
        editor.locate({object: encodeSelection({type: 'objective', id: objectiveKey(context)}), page: 'settings', field});
    };
    return (
        <Button size="sm" variant="outline" className="my-1" onClick={() => void act().catch(store.report)}>
            {repair.label}
        </Button>
    );
}

/** 原版目标文字里的占位符：游戏显示时换成实际内容。只列原版目标数据里大量出现、意思明确的几个。 */
const tokens = ['EXTRACTION_ZONE', 'ITEM_SERIAL', 'ALL_ITEMS', 'ITEM_ZONE', 'COUNT_REQUIRED', 'COUNT_CURRENT', 'SPECIAL_COMMAND', 'UPLINK_ADDRESS'] as const;
const tokenPattern = /\[([A-Z][A-Z0-9_]*)\]/g,
    hasToken = /\[[A-Z][A-Z0-9_]*\]/;
/** 文字的可读预览：知道的值直接代入（撤离区域、需要的数量、任务指令、ZONE 编号），其余写成〔占位符的意思〕。 */
function previewText(text: string, known: Record<string, string>): string {
    return text.replace(tokenPattern, (match, name: string) => {
        if (known[name]) return known[name];
        const zone = /^ZONE_(\d+)$/.exec(name);
        if (zone) return 'ZONE ' + zone[1];
        return (tokens as readonly string[]).includes(name) ? '〔' + ui('token.' + name) + '〕' : match;
    });
}

/** 文本页：标题与任务说明一直在；各阶段的提示（找位置、前往区域、找物品、撤离……）只列写了内容的，
 *  其余从「＋」里加。含原版占位符的文字下面给一行游戏里的样子。 */
function ObjectiveText({store}: {store: MapState}) {
    const [added, setAdded] = useState<string[]>([]);
    return (
        <ObjectiveView store={store}>
            {({game, data, mutate, project}, resolved) => {
                const id = nativeNumber(resolved.reference?.DataBlockId);
                if (id === undefined) return null;
                const objective = resolved.objective;
                const read = (field: string) => nativeTextResource(game, data, objective[field]);
                const hasText = (field: string) => Object.values(read(field)?.texts ?? {}).some(text => !!text);
                const edit = (key: string, value: NativeBlock[string]) =>
                    mutate(draft =>
                        editNativeBlock(draft, data, 'WardenObjective', id, row => {
                            row[key] = value;
                        })
                    );
                const controls = mapControlsIn('objective.text'),
                    fixed = controls.slice(0, 2);
                // 其余字段两两一组：阶段文字和它的提示。
                const stages = controls
                    .slice(2)
                    .filter(control => !control.path!.includes('Help'))
                    .map(control => ({text: control, help: controls.find(row => row.path === helpPath(control.path!))}));
                const shown = stages.filter(
                    stage => hasText(stage.text.path!) || (stage.help && hasText(stage.help.path!)) || added.includes(stage.text.path!)
                );
                const hidden = stages.filter(stage => !shown.includes(stage));
                const known = knownTokens(project, objective);
                const field = (control: (typeof controls)[number], trailing?: ReactNode) => (
                    <section key={control.key} className="grid min-w-0 gap-1">
                        <div className="flex items-center gap-1">
                            <span className="min-w-0 flex-1 text-ui-sm text-fg-2">{mapControlText(control.key)}</span>
                            {trailing}
                        </div>
                        <TextResourceField
                            colors
                            value={read(control.path!)}
                            label={mapControlText(control.key)}
                            onChange={next => edit(control.path!, next)}
                            renderAfterText={(value, commit) => (
                                <>
                                    <DropdownMenu>
                                        <DropdownMenuTrigger
                                            render={
                                                <Button size="sm" variant="secondary" className="self-start" data-objective-token={control.path}>
                                                    <TextCursorInput />
                                                    {ui('token.insert')}
                                                </Button>
                                            }
                                        />
                                        <DropdownMenuContent align="start">
                                            {tokens.map(token => (
                                                <DropdownMenuItem key={token} onClick={() => commit(value + '[' + token + ']')}>
                                                    <span className="min-w-0 flex-1">{ui('token.' + token)}</span>
                                                    <code className="text-ui-sm text-fg-3">[{token}]</code>
                                                </DropdownMenuItem>
                                            ))}
                                        </DropdownMenuContent>
                                    </DropdownMenu>
                                    {hasToken.test(value) ? (
                                        <p className="m-0 text-ui-sm text-fg-3" data-objective-text-preview="">
                                            {ui('token.preview', {text: previewText(value, known)})}
                                        </p>
                                    ) : null}
                                </>
                            )}
                        />
                    </section>
                );
                const remove = (stage: (typeof stages)[number]) => (
                    <IconButton
                        variant="destructive-ghost"
                        size="icon-xs"
                        className="mb-1"
                        icon={<Trash2 />}
                        label={t('editorShell.kit.removeItem', {name: mapControlText(stage.text.key)})}
                        onClick={() => {
                            setAdded(rows => rows.filter(row => row !== stage.text.path));
                            mutate(draft =>
                                editNativeBlock(draft, data, 'WardenObjective', id, row => {
                                    row[stage.text.path!] = 0;
                                    if (stage.help) row[stage.help.path!] = 0;
                                })
                            );
                        }}
                    />
                );
                return (
                    <div className="grid gap-2" data-objective-text>
                        {fixed.map(control => field(control))}
                        {shown.map(stage => (
                            <section key={stage.text.key} className="grid gap-2 border-t border-line pt-2" data-objective-stage={stage.text.path}>
                                {field(stage.text, remove(stage))}
                                {stage.help ? field(stage.help) : null}
                            </section>
                        ))}
                        {hidden.length ? (
                            <DropdownMenu>
                                <DropdownMenuTrigger
                                    render={
                                        <Button size="sm" variant="secondary" className="justify-self-start">
                                            <Plus />
                                            {ui('stage.add')}
                                        </Button>
                                    }
                                />
                                <DropdownMenuContent align="start">
                                    {hidden.map(stage => (
                                        <DropdownMenuItem key={stage.text.key} onClick={() => setAdded(rows => [...rows, stage.text.path!])}>
                                            {mapControlText(stage.text.key)}
                                        </DropdownMenuItem>
                                    ))}
                                </DropdownMenuContent>
                            </DropdownMenu>
                        ) : null}
                        <MapField
                            control="map-objective-inspector.environmentFields.helpDelay"
                            value={nativeNumber(objective.ShowHelpDelay) ?? 0}
                            onCommit={value => edit('ShowHelpDelay', value)}
                        />
                    </div>
                );
            }}
        </ObjectiveView>
    );
}
/** 阶段文字对应的提示字段：`GoToZone` → `GoToZoneHelp`，`GoToWinCondition_Elevator` → `GoToWinConditionHelp_Elevator`。 */
const helpPath = (path: string) => (path.includes('_') ? path.replace('_', 'Help_') : path + 'Help');
/** 预览里能直接代入的占位符：撤离点所在区域、需要的数量、任务指令。 */
function knownTokens(project: MapProject, objective: NativeBlock): Record<string, string> {
    const exit = project.rooms.find(room => room.id === extractionRoomId(project));
    const count = nativeNumber(objective.Gather_RequiredCount) || nativeNumber(objective.GatherTerminal_RequiredCount);
    const command = nativeString(objective.SpecialTerminalCommand);
    return {
        ...(exit ? {EXTRACTION_ZONE: zoneTitle(project, exit.zoneId)} : {}),
        ...(count ? {COUNT_REQUIRED: String(count)} : {}),
        ...(command ? {SPECIAL_COMMAND: command} : {})
    };
}

/** 目标的“当……时”：开始时、完成后，以及这种任务自己的事件表。 */
export function ObjectiveWhen({store, id, dialog = false}: {store: MapState; id: string; dialog?: boolean}) {
    return inScope(
        {id, dialog},
        <ObjectiveView store={store}>
            {(view, resolved) => {
                const objectiveId = nativeNumber(resolved.reference?.DataBlockId);
                // 弹窗里不跳到检查器看事件：每条事件在这里就能改。
                return (
                    <>
                        <MapResourceBehaviors
                            store={store}
                            kind="objective"
                            id={'layer:' + (['main', 'secondary', 'third'] as const)[resolved.layer]}
                            name={objectiveTypeName(resolved.objective.Type as number)}
                            unavailable={resolved.context.chainId !== undefined ? t('mapInspector.resourceBehaviorChainUnavailable') : undefined}
                        />
                        <ObjectiveHostEvents
                            store={store}
                            project={view.project}
                            game={view.game}
                            data={view.data}
                            objective={resolved.objective}
                            resolved={resolved}
                            mutate={view.mutate}
                            signal={store.signal}
                            inspect={objectiveId === undefined || dialog ? undefined : path => inspectNativeEvent(store, 'WardenObjective', objectiveId, path)}
                        />
                    </>
                );
            }}
        </ObjectiveView>
    );
}

/** 目标的关联：它在哪一层、它的设备与任务物落在哪些区域（点一下选中区域），以及去左侧改摆放。 */
export function ObjectiveRelations({store, id, dialog = false}: {store: MapState; id: string; dialog?: boolean}) {
    const project = store.doc.project,
        objective = findObjective(store, id);
    if (!project || !objective) return null;
    return (
        <>
            <MapPanelSection {...mapGroupProps('mapInspector.objectiveLayerRelation')} icon={<Flag />}>
                <ListRow
                    data-relation="objective-layer"
                    icon={<Flag />}
                    title={objectiveLayerName(objective.context.layer)}
                    secondary={t('mapInspector.objectiveOpenPlacement')}
                    trailing={<ArrowRight />}
                    onClick={() => void openObjectivePlacement(store, objective.context)}
                />
            </MapPanelSection>
            <MapPanelSection {...mapGroupProps('mapInspector.objectiveZones')} icon={<MapPin />} count={objective.zoneIds.length}>
                {objective.zoneIds.length ? (
                    <div className="grid gap-1">
                        {objective.zoneIds.map(zoneId => (
                            <ListRow
                                key={zoneId}
                                data-relation="objective-zone"
                                icon={<Layers3 />}
                                title={zoneTitle(project, zoneId)}
                                trailing={<ArrowRight />}
                                onClick={() => {
                                    if (dialog) closeSummaryDialogs();
                                    void store.setSelection({id: zoneId, type: 'zone'});
                                }}
                            />
                        ))}
                    </div>
                ) : (
                    <p className="map-help">{t('mapInspector.objectiveZonesNone')}</p>
                )}
            </MapPanelSection>
        </>
    );
}

/** 去左侧「目标与撤离 → 放置」改这个目标的摆放：侧栏换到同一个目标上。 */
async function openObjectivePlacement(store: MapState, context: ObjectiveContext): Promise<void> {
    if (store.doc.native instanceof NativeEditorController) store.doc.native.focusObjective(context);
    await store.openGoal('placement');
}
