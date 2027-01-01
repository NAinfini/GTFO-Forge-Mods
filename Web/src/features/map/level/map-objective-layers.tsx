/** 「目标与撤离」里的任务一节：主要 / 次要 / 附加三层各要做哪些任务、按什么顺序做、还缺什么。
 *
 *  三层一张一张排下来，每层是一列按游戏执行顺序排的任务：第一项是这一层的主任务，之后的连续任务拖动排序。
 *  点一项任务就把它设为弹窗的当前项（`controller.objectiveTarget`），弹窗右边打开它的设置与「当……时」，「放置」页也跟到同一项上；
 *  不动画布与检查器的选中，编辑只在弹窗里。
 *  新增和更换任务类型都在同一个选择弹窗里（左边按玩法分组，右边一句话说明玩家要做什么）。
 *  还缺什么读的是检查面板的同一份目标检查（`mapObjectiveIssues`），这里不另写规则。 */
import {useState, type ReactNode} from 'react';
import {
    Atom,
    BatteryCharging,
    CircleCheck,
    DoorOpen,
    Download,
    FlaskConical,
    Hourglass,
    Layers,
    LogOut,
    Package,
    PackageOpen,
    Plus,
    Replace,
    SquareTerminal,
    Timer,
    Upload,
    Workflow,
    Zap
} from 'lucide-react';
import {getLanguage, t} from '../../../shared/i18n/i18n.ts';
import {cn} from '../../../shared/lib/utils.ts';
import {openDialog} from '../../../shared/ui/dialog-host.tsx';
import {Badge} from '../../../shared/ui/badge.tsx';
import {Button, IconButton} from '../../../shared/ui/button.tsx';
import {SimpleTooltip} from '../../../shared/ui/tooltip.tsx';
import {FieldHelp} from '../../../shared/ui/field-help.tsx';
import {ListRow} from '../../../shared/ui/list-row.tsx';
import {SortableList} from '../../../shared/ui/sortable-list.tsx';
import {mapControl, mapControlChoices} from '../../../forge/map/map-fields.ts';
import {createObjective} from '../../../forge/map/map-native-authoring.ts';
import {mapObjectiveIssues, type MapObjectiveIssue} from '../../../forge/map/map-objective-checks.ts';
import {mapCarryItemIds} from '../../../forge/map/map-carry-items.ts';
import {primaryLayerLayout} from '../../../forge/map/map-objective-layers.ts';
import {appendChainedObjective, moveChainedObjective, objectiveLayerMissing, removeChainedObjective} from '../../../forge/map/map-native-objective.ts';
import {objectiveReference, type ObjectiveContext} from '../../../forge/map/map-native-objective-context.ts';
import {nativeNumber} from '../../../forge/map/map-native-values.ts';
import {replaceObjectiveStartingWaves} from '../../../forge/map/map-starting-waves.ts';
import type {MapProject, NativeMapProject} from '../../../forge/map/map-types.ts';
import {isRecord} from '../../../forge/json.ts';
import {objectiveTypeLabelKey} from '../../../forge/map/map-objective-zones.ts';
import {objectiveKey, planObjectives, type ChainedObjectiveType, type PlanObjective} from '../../../forge/map/map-objective-zones.ts';
import {ListDetail, ListDetailDialog, ListDetailEmpty, ListDetailPane, listDetailDialogClass, type ListDetailGroup} from '../inspector/map-list-detail.tsx';
import {NativeAuthoring, type NativeAuthoringView, type NativeEditorController} from '../inspector/map-native-editor.tsx';
import {ObjectiveStartingWavesChange} from './map-reinforcements.tsx';
import type {MapState} from '../state/map-state.ts';
import {objectiveBulkheadEntry, openObjectiveBulkheadEntry} from '../map-creation-entry-targets.ts';
import {sameEdition} from '../state/edition.ts';

type Layer = 0 | 1 | 2;
const ui = (key: string, params?: Record<string, unknown>) => t('mapNativeObjectiveUi.' + key, params);
const layers: readonly Layer[] = [0, 1, 2];

/** 三层的名字与颜色：主要用强调色，次要与附加各用一种分类色，左边框和层图标同色。 */
export const objectiveLayerName = (layer: Layer): string =>
    t((['mapOutline.objectiveLayerMain', 'mapOutline.objectiveLayerSecondary', 'mapOutline.objectiveLayerOverload'] as const)[layer]);
const layerTone: Record<Layer, {border: string; icon: string}> = {
    0: {border: 'border-l-accent', icon: 'text-accent-ink'},
    1: {border: 'border-l-hue-room', icon: 'text-hue-room'},
    2: {border: 'border-l-hue-behavior', icon: 'text-hue-behavior'}
};

/** 任务类型的图标与分类色：分类和类型选择弹窗的分组是同一份（HSU、反应堆、物品、终端、其他）。 */
const typeIcons: Record<ChainedObjectiveType, ReactNode> = {
    0: <FlaskConical />,
    10: <FlaskConical />,
    1: <Atom />,
    2: <Atom />,
    3: <Package />,
    6: <PackageOpen />,
    7: <BatteryCharging />,
    9: <Zap />,
    5: <SquareTerminal />,
    8: <Upload />,
    13: <Upload />,
    12: <Download />,
    15: <Timer />,
    4: <LogOut />,
    11: <Hourglass />,
    14: <Workflow />
};
const groupTone: Record<string, string> = {
    hsu: 'text-hue-model',
    reactor: 'text-hue-weapon',
    items: 'text-hue-mechanism',
    terminals: 'text-hue-map',
    other: 'text-hue-guide'
};
const typeOptions = mapControl('map-native-editor.objectiveType').options ?? [];
const typeGroups: readonly (readonly [string, ChainedObjectiveType[]])[] = [...new Set(typeOptions.map(row => row.group!))].map(group => [
    group,
    typeOptions.filter(row => row.group === group).map(row => Number(row.value) as ChainedObjectiveType)
]);
const typeGroupOf = (type: number | null): string => typeOptions.find(row => Number(row.value) === type)?.group ?? 'other';
export const objectiveTypeName = (type: number | null | undefined): string => {
    const key = objectiveTypeLabelKey(type ?? null);
    return key ? t(key) : t('mapGameUi.objectiveTypeMissing');
};
/** 任务类型的图标，按分类着色。 */
export function ObjectiveTypeIcon({type, className}: {type: number | null; className?: string}) {
    return (
        <span aria-hidden="true" className={cn('flex size-4 items-center justify-center [&_svg]:size-4', groupTone[typeGroupOf(type)], className)}>
            {type !== null && type in typeIcons ? typeIcons[type as ChainedObjectiveType] : <Workflow />}
        </span>
    );
}

/** 检查面板里与这一项任务有关的问题（按层与链上位置归属）。 */
export function objectiveIssuesOf(issues: readonly MapObjectiveIssue[], context: ObjectiveContext): MapObjectiveIssue[] {
    return issues.filter(issue => issue.code !== 'objective-native-data-loading' && objectiveKey(issue.context) === objectiveKey(context));
}
/** 目标在这一层里的位置：主任务是第 1 项，连续任务依次往后。 */
function objectivePosition(project: MapProject, context: ObjectiveContext): number {
    return (
        planObjectives(project)
            .filter(row => row.context.layer === context.layer)
            .findIndex(row => objectiveKey(row.context) === objectiveKey(context)) + 1
    );
}
/** 「主要目标层 · 第 2 项」：标题、旅程选项与检查条目都用这一种说法。 */
export function objectivePlace(project: MapProject, context: ObjectiveContext): string {
    return ui('taskPlace', {layer: objectiveLayerName(context.layer), n: Math.max(1, objectivePosition(project, context))});
}

const layerBuilt = (project: MapProject, layer: Layer) =>
    layer === 0 || (project.native?.levelFields[layer === 1 ? 'SecondaryLayerEnabled' : 'ThirdLayerEnabled'] === true && !!primaryLayerLayout(project, layer));
const hasNative = (project: MapProject): project is NativeMapProject => project.native !== undefined;

/** 左栏任务一节。 */
export function ObjectiveLayersPanel({store}: {store: MapState}) {
    return <NativeAuthoring store={store}>{view => <LayerList store={store} view={view} />}</NativeAuthoring>;
}

function LayerList({store, view}: {store: MapState; view: NativeAuthoringView}) {
    const project = view.project;
    if (!hasNative(project)) return null;
    const issues = mapObjectiveIssues(project, getLanguage(), mapCarryItemIds(store.doc.rundown?.carryItems));
    return (
        <div className="grid min-w-0 gap-2" data-objective-layers="">
            {layers.map(layer => (
                <LayerCard key={layer} store={store} controller={view.controller} project={project} layer={layer} issues={issues} />
            ))}
        </div>
    );
}

function LayerCard({
    store,
    controller,
    project,
    layer,
    issues
}: {
    store: MapState;
    controller: NativeEditorController;
    project: NativeMapProject;
    layer: Layer;
    issues: readonly MapObjectiveIssue[];
}) {
    const name = objectiveLayerName(layer),
        tone = layerTone[layer],
        built = layerBuilt(project, layer);
    const entrance = objectiveBulkheadEntry(project, layer);
    const missing = built && objectiveLayerMissing(project, layer);
    const rows = built && !missing ? planObjectives(project).filter(row => row.context.layer === layer) : [];
    const main = rows.find(row => !row.context.chainId),
        chain = rows.filter(row => row.context.chainId);
    const layerIssues = issues.filter(issue => issue.context.layer === layer && issue.code !== 'objective-native-data-loading');
    const errors = layerIssues.filter(issue => issue.severity === 'error').length;
    const summary = !built
        ? ui('layerNotBuilt')
        : missing
          ? ui('layerNoTask')
          : [ui('layerTasks', {count: rows.length}), errors ? ui('layerMissingCount', {count: errors}) : ''].filter(Boolean).join(' · ');
    const remove = (row: PlanObjective) =>
        controller.run(() => controller.mutateAuthoring(project, draft => void removeChainedObjective(draft, layer, row.context.chainId!)));
    return (
        <section
            className={cn('grid min-w-0 gap-1 rounded-control border border-line border-l-4 bg-raised/40 p-2', tone.border, !built && 'opacity-80')}
            data-objective-layer={layer}
            data-layer-built={built ? '' : undefined}
            aria-label={name}
        >
            <header className="flex min-h-control-sm items-center gap-2">
                <Layers aria-hidden="true" className={cn('size-4 shrink-0', tone.icon)} />
                <h3 className="m-0 min-w-0 truncate text-ui font-semibold text-fg-1">{name}</h3>
                <span className={cn('min-w-0 flex-1 truncate text-ui-sm', errors ? 'text-danger-ink' : 'text-fg-3')}>{summary}</span>
                {/* 没建的层怎么建放进 ⓘ，左栏不常驻一段说明。 */}
                {!built ? <FieldHelp text={ui('layerHowToBuild')} /> : null}
                {built && !missing ? (
                    <IconButton
                        size="icon-sm"
                        className="text-accent-ink"
                        icon={<Plus />}
                        label={ui('addTask', {layer: name})}
                        data-objective-add={layer}
                        onClick={() => chooseObjectiveType(store, controller, {mode: 'add', layer})}
                    />
                ) : null}
            </header>
            {entrance ? (
                <ListRow
                    icon={<DoorOpen />}
                    title={t('mapInspector.bulkhead.name')}
                    secondary={t('mapInspector.bulkhead.entry')}
                    data-objective-bulkhead-entry={layer}
                    onClick={() => void openObjectiveBulkheadEntry(store, layer)}
                />
            ) : null}
            {!built ? null : missing ? (
                <div className="grid justify-items-start gap-2">
                    <Button size="sm" data-objective-create={layer} onClick={() => chooseObjectiveType(store, controller, {mode: 'create', layer})}>
                        {ui('chooseTask')}
                    </Button>
                </div>
            ) : (
                <SortableList
                    items={chain}
                    getId={row => row.key}
                    label={ui('taskOrder', {layer: name})}
                    itemLabel={row => objectiveTypeName(row.type)}
                    fixedFirst={main ? <TaskRow store={store} controller={controller} project={project} row={main} issues={issues} /> : undefined}
                    onReorder={(_next, {from, to}) =>
                        controller.run(() =>
                            controller.mutateAuthoring(project, draft => void moveChainedObjective(draft, layer, chain[from].context.chainId!, to - from))
                        )
                    }
                    onRemove={remove}
                    renderItem={row => <TaskRow store={store} controller={controller} project={project} row={row} issues={issues} />}
                />
            )}
        </section>
    );
}

/** 一项任务：序号、类型、还缺什么；点它选中，右边的图标换类型。选中时把缺的项逐条列出来，点一条去改。 */
function TaskRow({
    store,
    controller,
    project,
    row,
    issues
}: {
    store: MapState;
    controller: NativeEditorController;
    project: NativeMapProject;
    row: PlanObjective;
    issues: readonly MapObjectiveIssue[];
}) {
    const mine = objectiveIssuesOf(issues, row.context),
        errors = mine.filter(issue => issue.severity === 'error'),
        warnings = mine.filter(issue => issue.severity === 'warning');
    const selected = objectiveKey(controller.objectiveTarget) === row.key;
    const name = objectiveTypeName(row.type),
        position = objectivePosition(project, row.context);
    const status = errors.length ? (
        <SimpleTooltip label={ui('taskMissing', {count: errors.length})}>
            <Badge variant="danger" className="tabular-nums" aria-label={ui('taskMissing', {count: errors.length})}>
                {errors.length}
            </Badge>
        </SimpleTooltip>
    ) : warnings.length ? (
        <SimpleTooltip label={ui('taskWarnings', {count: warnings.length})}>
            <Badge variant="warn" className="tabular-nums" aria-label={ui('taskWarnings', {count: warnings.length})}>
                {warnings.length}
            </Badge>
        </SimpleTooltip>
    ) : (
        <CircleCheck aria-label={ui('taskReady')} className="size-4 text-ok-ink" />
    );
    // 缺的项逐条列在右边详情的「还缺什么」里（选中这一项就打开），这里只给条数和第一条。
    return (
        <div className="flex min-w-0 items-center gap-0.5" data-objective-task={row.key}>
            <ListRow
                className="min-w-0 flex-1"
                selected={selected}
                icon={<ObjectiveTypeIcon type={row.type} />}
                title={
                    <>
                        <span className="mr-1.5 text-fg-3 tabular-nums">{position}</span>
                        {name}
                    </>
                }
                secondary={
                    errors[0] && !selected ? (
                        <SimpleTooltip label={errors[0].message}>
                            <span className="text-danger-ink">{errors[0].message}</span>
                        </SimpleTooltip>
                    ) : undefined
                }
                trailing={status}
                onClick={() => controller.focusObjective(row.context)}
            />
            <IconButton
                size="icon-xs"
                className="text-fg-3"
                icon={<Replace />}
                label={ui('changeTask', {name})}
                data-objective-replace={row.key}
                onClick={() => chooseObjectiveType(store, controller, {mode: 'replace', target: row.context})}
            />
        </div>
    );
}

type TypeRequest = ({mode: 'add'; layer: Layer} | {mode: 'create'; layer: Layer} | {mode: 'replace'; target: ObjectiveContext}) & {
    types?: readonly ChainedObjectiveType[];
};

/** 选任务类型的弹窗：往一层末尾加一项、给空层选主任务、或把一项换成另一种。做完返回那一项任务；取消是 null。
 *  选中谁由调用方决定：目标弹窗里换弹窗的当前项，检查器里选中画布上的目标。 */
export function openObjectiveTypeDialog(store: MapState, controller: NativeEditorController, request: TypeRequest): Promise<ObjectiveContext | null> {
    return openDialog<ObjectiveContext>(
        store.signal,
        finish => <ObjectiveTypeDialog store={store} controller={controller} request={request} close={() => finish(null)} complete={finish} />,
        {size: 'xl', className: listDetailDialogClass}
    );
}
/** 目标弹窗里选类型：做完把弹窗的当前项换到这一项，右边详情跟着过去。 */
function chooseObjectiveType(store: MapState, controller: NativeEditorController, request: TypeRequest): void {
    void openObjectiveTypeDialog(store, controller, request)
        .then(target => {
            if (target) controller.focusObjective(target);
        })
        .catch(store.report);
}

function currentType(project: MapProject | null, target: ObjectiveContext): number | undefined {
    const reference = project?.native ? objectiveReference(project.native.levelFields, target)?.DataBlockId : undefined;
    const id = isRecord(reference) && typeof reference.id === 'string' ? reference.id : null;
    return nativeNumber(project?.native?.blocks.find(block => block.id === id)?.fields.Type);
}

/** 换任务会重建这一项的配置：弹窗打开时记下工程，期间工程被改过就拒绝，免得覆盖别处的改动。 */
function ObjectiveTypeDialog({
    store,
    controller,
    request,
    close,
    complete
}: {
    store: MapState;
    controller: NativeEditorController;
    request: TypeRequest;
    close: () => void;
    complete: (target: ObjectiveContext) => void;
}) {
    const [opened] = useState(() => ({project: store.doc.project, game: controller.currentView}));
    const layer = request.mode === 'replace' ? request.target.layer : request.layer;
    const current = request.mode === 'replace' ? currentType(opened.project, request.target) : undefined;
    const [choice, setChoice] = useState<ChainedObjectiveType | undefined>((current ?? request.types?.[0]) as ChainedObjectiveType | undefined);
    const [keepStarting, setKeepStarting] = useState(true);
    const choices = mapControlChoices('map-native-editor.objectiveType');
    const apply = () =>
        controller.run(() => {
            const project = opened.project;
            if (choice === undefined) return;
            if (!project || !hasNative(project) || !sameEdition(store.doc.project, project) || !opened.game)
                throw Error(t('mapGameUi.theProjectChangedChooseTheObjectiveAgain'));
            if (request.mode === 'replace') {
                const next = structuredClone(project);
                replaceObjectiveStartingWaves(next, opened.game, controller.data, request.target, choice, keepStarting);
                if (controller.replaceProject(next)) complete(request.target);
                return;
            }
            if (request.mode === 'create') {
                if (controller.mutateAuthoring(project, draft => void createObjective(draft, {layer}, choice))) complete({layer});
                return;
            }
            let chainId = '';
            if (
                controller.mutateAuthoring(project, draft => {
                    chainId = appendChainedObjective(draft, layer, choice, `objective:${crypto.randomUUID()}`);
                })
            )
                complete({layer, chainId});
        });
    const groups: ListDetailGroup[] = typeGroups
        .map(([group, ids]) => ({
            id: group,
            title: choices.find(row => ids.includes(Number(row.value) as ChainedObjectiveType))?.group ?? '',
            rows: ids
                .filter(id => !request.types || request.types.includes(id))
                .map(id => ({
                    id: String(id),
                    title: objectiveTypeName(id),
                    icon: <ObjectiveTypeIcon type={id} />,
                    secondary: id === current ? t('mapGameUi.currentObjectiveType') : undefined,
                    attrs: {'data-objective-type': String(id)}
                }))
        }))
        .filter(group => group.rows.length);
    const name = choice === undefined ? '' : objectiveTypeName(choice);
    const title =
        request.mode === 'replace'
            ? ui('typeDialog.replaceTitle', {place: opened.project ? objectivePlace(opened.project, request.target) : ''})
            : ui(request.mode === 'add' ? 'typeDialog.addTitle' : 'typeDialog.createTitle', {layer: objectiveLayerName(layer)});
    const action = ui(request.mode === 'replace' ? 'typeDialog.replace' : request.mode === 'add' ? 'typeDialog.add' : 'typeDialog.create');
    return (
        <ListDetailDialog
            title={title}
            close={close}
            primary={{label: action, disabled: choice === undefined || choice === current, onClick: apply, data: {'data-objective-type-apply': ''}}}
        >
            <ListDetail
                label={t('mapInspector.objectiveType')}
                groups={groups}
                selected={choice === undefined ? null : String(choice)}
                onSelect={id => setChoice(Number(id) as ChainedObjectiveType)}
            >
                {choice !== undefined ? (
                    <ListDetailPane
                        label={name}
                        title={
                            <span className="flex items-center gap-2">
                                <ObjectiveTypeIcon type={choice} />
                                {name}
                            </span>
                        }
                        status={choice === current ? t('mapGameUi.currentObjectiveType') : undefined}
                        data-objective-type-detail={String(choice)}
                    >
                        <p>{t('mapShell.objectiveTypeInfo.' + choice)}</p>
                        {request.mode === 'replace' && choice !== current ? (
                            <p className="map-help">{t('mapInspector.objectiveTypeReplaceNote', {from: objectiveTypeName(current), to: name})}</p>
                        ) : null}
                        {request.mode === 'replace' && choice !== current && opened.project && opened.game ? (
                            <ObjectiveStartingWavesChange
                                project={opened.project}
                                game={opened.game}
                                data={controller.data}
                                target={request.target}
                                keep={keepStarting}
                                onKeepChange={setKeepStarting}
                            />
                        ) : null}
                    </ListDetailPane>
                ) : (
                    <ListDetailEmpty>
                        <p className="map-help">{t('mapInspector.objectiveTypePick')}</p>
                    </ListDetailEmpty>
                )}
            </ListDetail>
        </ListDetailDialog>
    );
}
