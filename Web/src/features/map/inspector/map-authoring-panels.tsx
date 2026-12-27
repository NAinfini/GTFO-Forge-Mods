import {useNativePanel} from '../state/map-panel-data.ts';
import type {MapSelection} from '../state/map-state.ts';
import {mapControl, mapEventLayouts, mapControlText} from '../../../forge/map/map-fields.ts';
import {MapField} from './map-fields.tsx';
import {FileText, Plus, SquareTerminal, Terminal} from 'lucide-react';
import type {ReactNode} from 'react';
import {SummaryGroup} from '../../../shared/ui/summary-row.tsx';
import {ObjectRow} from './map-object-row.tsx';
import {PanelSection} from '../../../shared/ui/panel-section.tsx';
import {t} from '../../../shared/i18n/i18n.ts';
import {Button, IconButton} from '../../../shared/ui/button.tsx';
import {ListRow} from '../../../shared/ui/list-row.tsx';
import {LoadingCard} from '../../../shared/ui/loading-state.tsx';
import {blockFor} from '../../../forge/map/map-native-lookup.ts';
import {editNativeBlock} from '../../../forge/map/map-native-document.ts';
import {nativeNumber, nativeObject, nativeObjects, nativeString} from '../../../forge/map/map-native-values.ts';
import {type NativeEditingDocument, type NativeGameData} from '../../../forge/map/map-native-types.ts';
import {collectNativeEvents, type NativeEventEntry} from '../../../forge/map/map-native-event-index.ts';
import {controlEvents, controlEffectGroups, type ControlEventOptions, type EffectMember} from '../../../forge/map/map-native-commands.ts';
import type {MapProject, NativeBlock} from '../../../forge/map/map-types.ts';
import type {JsonValue} from '../../../forge/contracts.ts';
import {MapTerminalPanel, MapTriggerAreasPanel, type MapTerminalCommandRow} from './map-interaction-panels.tsx';
import {TerminalCommandEditor} from './map-native-zone.tsx';
import {eventNameKeys, nativeAt, scalarOptions, type NativeEdit, type NativeMutate, type NativePath} from './map-native-editor-model.ts';
import {WhenDoSection, zoneNative, type WhenDoContext, type WhenDoTrigger} from './map-when-do.tsx';
import {MapFieldHeading} from '../map-info.tsx';
import {MapSavedEffects, MapEffectSummary} from './map-effect-fields.tsx';
import {nativeAchievementKeys} from '../../../forge/map/map-native-achievements.ts';
import {SelectField} from '../../../shared/ui/select.tsx';
import {PropertyRow} from '../../../shared/ui/property-row.tsx';
import type {MapState} from '../state/map-state.ts';
import {zoneTitle} from '../../../forge/map/map-zone-alias.ts';
import {TerminalBasic, TerminalMore, TerminalRelations} from './map-terminal-inspector.tsx';
import {terminalCommandLimit} from '../../../forge/map/map-terminal-layout.ts';
import {TerminalPassword, TerminalCommandFields, TerminalLogs} from './map-terminal-presenter.tsx';
import {openZoneEventDialog} from './map-zone-event-dialog.tsx';
import {openAdd} from '../place/map-add-context.ts';
const eventId = (entry: NativeEventEntry) => JSON.stringify([entry.ownerType, entry.ownerId, entry.path]);
const eventTitle = (entry: NativeBlock) =>
    t(entry.Type === undefined ? 'mapNativeAudio.enterZone' : (eventNameKeys[nativeNumber(entry.Type) ?? 0] ?? 'mapShell.event'));
const eventsIn = (view: NativeEditingDocument) =>
    Object.entries(view.blocks).flatMap(([type, rows]) => rows.flatMap(row => collectNativeEvents(type, row.persistentID, row)));
const effectKey = (entry: NativeEventEntry) => nativeString(entry.event.authorId)?.match(/^fx\/([^/]+)\//)?.[1];

const locateEvent = (store: MapState, entry: NativeEventEntry) => void store.setSelection({type: 'native-event', id: eventId(entry), zoneId: entry.zoneId});
/** 效果编辑器认不出的原版事件：按它在数据块里的位置选中，属性面板逐字段编辑这一条。 */
export const inspectNativeEvent = (store: MapState, ownerType: string, ownerId: number, path: (string | number)[], zoneId?: string) =>
    void store.setSelection({type: 'native-event', id: JSON.stringify([ownerType, ownerId, path]), zoneId});
function editEntry(draft: NativeEditingDocument, data: NativeGameData, entry: NativeEventEntry, edit: (row: NativeBlock) => void) {
    editNativeBlock(draft, data, entry.ownerType, entry.ownerId, root => {
        const row = nativeObject(nativeAt(root, entry.path) as JsonValue);
        if (!row) throw Error(t('mapInspector.missingSelectedEvent'));
        edit(row);
    });
}
function deleteEntry(draft: NativeEditingDocument, data: NativeGameData, entry: NativeEventEntry, project: MapProject) {
    editNativeBlock(draft, data, entry.ownerType, entry.ownerId, root => {
        const rows = nativeAt(root, entry.path.slice(0, -1));
        if (!Array.isArray(rows)) throw Error(t('mapInspector.missingSelectedEvent'));
        const group = controlEffectGroups(nativeObjects(rows as NativeBlock[]), draft, data, project).find(row =>
            row.indices.includes(Number(entry.path.at(-1)))
        );
        for (const index of [...(group?.indices ?? [Number(entry.path.at(-1))])].reverse()) rows.splice(index, 1);
    });
}
const addEffect = (store: MapState, zoneId: string, terminalIndex: number, appendTo?: string) =>
    openZoneEventDialog(store, zoneId, {trigger: 'terminal', terminalIndex, appendTo});

/** 右侧“终端指令”和“触发区”两个区域工具。事件不在这里：它们跟着选中的宿主在检查器里编辑。 */
export function MapInteractionPanel({store, panel, zoneId}: {store: MapState; panel: 'terminals' | 'triggers'; zoneId: string}) {
    const {view, data, error} = useNativePanel(store);
    const addInteractionPoint = () => {
        openAdd(store, {
            zoneId,
            entry: {kind: 'interaction', id: 'device:interaction-control', title: t('mapAdd.interaction'), prototypeId: 'station-control'}
        });
    };
    if (panel === 'triggers')
        return (
            <MapTriggerAreasPanel
                store={store}
                zoneId={zoneId}
                onAdd={() => openAdd(store, {zoneId, entry: {kind: 'trigger', id: 'device:trigger', title: t('mapAdd.trigger')}})}
                onAddInteractionPoint={addInteractionPoint}
            />
        );
    if (error)
        return (
            <p role="alert" className="px-3 py-2 text-ui-sm text-danger-ink">
                {error}
            </p>
        );
    if (!view || !data) return <LoadingCard label={t('mapInspector.loadingEvents')} className="min-h-0 py-2" />;
    const commandSelection = (row: MapTerminalCommandRow) =>
        void store.setSelection({type: 'terminal-command', id: JSON.stringify([row.terminalIndex, row.commandIndex]), zoneId: row.zoneId});
    return (
        <MapTerminalPanel
            store={store}
            zoneId={zoneId}
            selectedCommandKey={
                store.sel.selection?.type === 'terminal-command'
                    ? store.sel.selection.zoneId + ':' + (JSON.parse(store.sel.selection.id) as number[]).join(':')
                    : null
            }
            onDeleteTerminal={(zoneId, index) => deleteTerminalRows(store, zoneId, [index])}
            onAddTerminal={zoneId =>
                openAdd(store, {zoneId, entry: {kind: 'terminal', id: 'device:terminal', title: t('mapNativePlacementUi.ordinaryTerminal')}})
            }
            onAddCommand={(zoneId, index) => addEffect(store, zoneId, index)}
            onEditCommand={commandSelection}
            onDeleteCommand={row => deleteTerminalRows(store, row.zoneId, [row.terminalIndex, row.commandIndex])}
        />
    );
}

/** One selected event, with timing up front and event-specific fields immediately below it. */
export function MapEventInspector({store}: {store: MapState}) {
    const {view, data, error, mutate} = useNativePanel(store);
    if (error) return <p role="alert">{error}</p>;
    if (!view || !data) return null;
    const entry = eventsIn(view).find(entry => eventId(entry) === store.sel.selection?.id);
    if (!entry) return <p className="map-help">{t('mapInspector.missingSelectedEvent')}</p>;
    if (effectKey(entry)) {
        const root = blockFor(view, data, entry.ownerType, entry.ownerId)!,
            rows = nativeObjects(nativeAt(root, entry.path.slice(0, -1)) as NativeBlock[]),
            group = controlEffectGroups(rows, view, data, store.doc.project!).find(row => row.indices.includes(Number(entry.path.at(-1))))!;
        const binding = entry.zoneId ? view.bindings.zones[entry.zoneId] : undefined,
            layoutId = binding ? view.bindings.layouts[binding.layoutId].id : Number(view.level.LevelLayoutData);
        return (
            <div className="map-panel-body">
                <MapFieldHeading title={eventTitle(entry.event)} help={t('mapShell.effectListHelp')} />
                <MapSavedEffects
                    project={store.doc.project!}
                    game={view}
                    data={data}
                    layoutId={layoutId}
                    events={group.indices.map(index => rows[index])}
                    waves={{type: entry.ownerType, id: entry.ownerId, mutate}}
                    onReplace={(member, value) => {
                        const ok = mutate((draft, project) => {
                            const additions = value ? controlEvents(draft, data, layoutId, {...value, zoneIndex: binding?.index ?? 0, project}) : [];
                            editNativeBlock(draft, data, entry.ownerType, entry.ownerId, root => {
                                const target = nativeAt(root, entry.path.slice(0, -1)) as NativeBlock[];
                                target.splice(0, target.length, ...target.filter((event, index) => !member(event, index)), ...additions);
                            });
                        });
                        if (ok) {
                            if (value)
                                void store.setSelection({
                                    type: 'native-event',
                                    zoneId: entry.zoneId,
                                    id: JSON.stringify([entry.ownerType, entry.ownerId, [...entry.path.slice(0, -1), rows.length - group.indices.length]])
                                });
                            else void store.selectZone(store.sel.zoneId!);
                        }
                        return ok;
                    }}
                />
            </div>
        );
    }
    const update = (edit: (value: NativeBlock) => void) => mutate(draft => editEntry(draft, data, entry, edit));
    const eventLayout = mapEventLayouts().find(row => row.type === (nativeNumber(entry.event.Type) ?? 0));
    const type = nativeNumber(entry.event.Type) ?? 0,
        targetsZone = eventLayout?.zoneTarget === true;
    const target = Object.entries(view.bindings.zones).find(([, binding]) => {
        const layout = view.bindings.layouts[binding.layoutId];
        return binding.index === entry.event.LocalIndex && layout.layer === entry.event.Layer && layout.dimension === entry.event.DimensionIndex;
    })?.[0];
    const keys =
        entry.kind === 'level'
            ? Object.keys(entry.event)
            : [
                  'Delay',
                  ...(type === 3 || type === 4 ? ['Duration'] : []),
                  ...(eventLayout?.fields ??
                      Object.keys(entry.event).filter(
                          key => !['authorId', 'Type', 'Trigger', 'Layer', 'DimensionIndex', 'LocalIndex'].includes(key) && !!entry.event[key]
                      ))
              ];
    return (
        <div className="map-panel-body">
            <MapFieldHeading title={eventTitle(entry.event)} help={t('mapInspector.selectedEventHelp')} />
            {targetsZone ? (
                <MapField
                    control="map-authoring-panels.zone"
                    value={target ?? ''}
                    choices={store.doc.project!.zones.map(zone => ({value: zone.id, label: zoneTitle(store.doc.project!, zone.id)}))}
                    onCommit={zoneId =>
                        update(event => {
                            const binding = view.bindings.zones[zoneId],
                                layout = view.bindings.layouts[binding.layoutId];
                            event.LocalIndex = binding.index;
                            event.Layer = layout.layer;
                            event.DimensionIndex = layout.dimension;
                        })
                    }
                />
            ) : null}
            <EventFields
                controlRoot={entry.kind === 'level' ? 'LevelEventData' : 'WardenObjectiveEventData'}
                value={Object.fromEntries([...new Set(keys)].filter(key => key in entry.event).map(key => [key, entry.event[key]]))}
                path={entry.path}
                owner={{type: entry.ownerType, id: entry.ownerId}}
                game={view}
                data={data}
                update={update}
            />
            <Button
                size="sm"
                variant="destructive"
                onClick={() => {
                    if (mutate((draft, project) => deleteEntry(draft, data, entry, project))) void store.selectZone(store.sel.zoneId!);
                }}
            >
                {t('map.delete')}
            </Button>
        </div>
    );
}
function EventFields({
    value,
    path,
    owner,
    game,
    data,
    update,
    controlRoot,
    controlPath = []
}: {
    value: NativeBlock;
    path: NativePath;
    owner: {type: string; id: number};
    game: NativeEditingDocument;
    data: NativeGameData;
    update: (edit: (value: NativeBlock) => void) => boolean;
    controlRoot: string;
    controlPath?: string[];
}) {
    return (
        <>
            {Object.entries(value)
                .filter(([key]) => key !== 'authorId')
                .map(([key, child]) => {
                    const next = [...path, key],
                        relative = [...controlPath, key],
                        base = 'event.' + controlRoot + '.' + relative.join('.');
                    const commit = (value: JsonValue) =>
                        update(root => {
                            root[key] = value;
                        });
                    const control = mapControl(base).type === 'text' && typeof child === 'number' ? base + '.reference' : base,
                        metadata = mapControl(control);
                    if (key === 'AchievementKey')
                        return (
                            <PropertyRow key={key} label={t('mapNativeCommandUi.achievement')}>
                                <SelectField
                                    inline
                                    label={t('mapNativeCommandUi.achievement')}
                                    value={String(child)}
                                    onValueChange={commit}
                                    items={nativeAchievementKeys(data).map(key => ({
                                        value: key,
                                        label: t('mapNativeCommandUi.achievementNumber', {n: key.replace(/^ACH_/, '')})
                                    }))}
                                />
                            </PropertyRow>
                        );
                    if (metadata.type === 'picker') {
                        const object = nativeObject(child);
                        return object ? (
                            <section className="map-panel-section" key={key}>
                                <MapFieldHeading title={mapControlText(control)} />
                                <EventFields
                                    value={object}
                                    path={next}
                                    owner={owner}
                                    game={game}
                                    data={data}
                                    update={edit =>
                                        update(root => {
                                            const object = nativeObject(root[key]);
                                            if (object) edit(object);
                                        })
                                    }
                                    controlRoot={controlRoot}
                                    controlPath={relative}
                                />
                            </section>
                        ) : null;
                    }
                    if (metadata.type === 'choice') {
                        const options = metadata.options
                            ? undefined
                            : scalarOptions({selected: owner, path: next, value: child, view: game, data})?.map(([value, label]) => ({
                                  value: String(value),
                                  label: label.replace(/^\d+ · /, '')
                              }));
                        return <MapField key={key} control={control} value={String(child)} choices={options} onCommit={value => commit(Number(value))} />;
                    }
                    if (typeof child === 'string' || typeof child === 'number' || typeof child === 'boolean')
                        return <MapField key={key} control={control} value={child} onCommit={commit} />;
                    return null;
                })}
        </>
    );
}

/** 终端检查器的两页：设置（不给 `page`）与触发。 */
export type TerminalPage = 'triggers';

/** 选中终端时画设置页或触发页；选中终端里的一条指令时（没有 `page`）画这条指令自己的设置页。 */
export function MapTerminalInspector({store, page, own, ownCount}: {store: MapState; page?: TerminalPage; own?: ReactNode; ownCount?: number}) {
    const {view, data, error, mutate} = useNativePanel(store);
    if (error) return <p role="alert">{error}</p>;
    if (!view || !data) return null;
    const selection = store.sel.selection!,
        zoneId = selection.zoneId ?? selection.roomId!,
        indices = selection.type === 'terminal-command' ? (JSON.parse(selection.id) as number[]) : [Number(selection.id)],
        binding = view.bindings.zones[zoneId];
    if (!binding) return null;
    const layoutId = view.bindings.layouts[binding.layoutId].id,
        layout = blockFor(view, data, 'LevelLayout', layoutId),
        zone = nativeObjects(layout?.Zones).find(row => row.authorId === zoneId),
        terminal = nativeObjects(zone?.TerminalPlacements)[indices[0]];
    if (!terminal) return null;
    const edit = (run: (value: NativeBlock) => void) =>
        mutate(draft =>
            editNativeBlock(draft, data, 'LevelLayout', layoutId, root => {
                const zone = nativeObjects(root.Zones).find(row => row.authorId === zoneId),
                    row = nativeObjects(zone?.TerminalPlacements)[indices[0]];
                if (row) run(row);
            })
        );
    const command = indices.length > 1 ? nativeObjects(terminal.UniqueCommands)[indices[1]] : null;
    if (command) {
        const update = (run: (row: NativeBlock) => void) =>
            edit(row => {
                const current = nativeObjects(row.UniqueCommands)[indices[1]];
                if (current) run(current);
            });
        if (page === 'triggers')
            return (
                <TerminalTriggers
                    store={store}
                    view={view}
                    data={data}
                    layoutId={layoutId}
                    zoneId={zoneId}
                    terminalIndex={indices[0]}
                    terminal={terminal}
                    mutate={mutate}
                    only={indices[1]}
                />
            );
        return (
            <div className="grid gap-3" data-terminal-details="true" data-terminal-command-details="">
                <MapFieldHeading title={nativeString(command.Command) ?? t('map.command')} help={t('mapInspector.terminalDetailsHelp')} />
                <TerminalCommandFields project={store.doc.project!} view={view} data={data} command={command} update={update} />
            </div>
        );
    }
    if (page === 'triggers')
        return (
            <TerminalTriggers
                store={store}
                view={view}
                data={data}
                layoutId={layoutId}
                zoneId={zoneId}
                terminalIndex={indices[0]}
                terminal={terminal}
                mutate={mutate}
                own={own}
                ownCount={ownCount}
            />
        );
    const props = {store, view, data, zoneId, terminalIndex: indices[0], terminal, edit};
    // 设置：位置、开机画面和密码直接在页里改；指令、日志是成表的内容，各一行摘要，点开是弹窗；最后一行是全部原版参数。
    const object = store.selectedTerminal()?.name ?? t('map.terminalLabel', {n: indices[0] + 1}),
        row = (key: string, params?: Record<string, unknown>) => t('mapInspector.objectRow.terminal.' + key, params as never);
    const commands = nativeObjects(terminal.UniqueCommands).length,
        logs = nativeObjects(terminal.LocalLogFiles).length;
    return (
        <div className="grid gap-3" data-terminal-details="true" data-terminal-page="basic">
            <TerminalBasic {...props} />
            <PanelSection variant="card" title={row('password')} data-terminal-password="">
                <TerminalPassword {...props} />
            </PanelSection>
            <SummaryGroup>
                <ObjectRow
                    id="terminal-commands"
                    object={object}
                    icon={SquareTerminal}
                    tone="mechanism"
                    label={row('commands')}
                    value={row('commandsValue', {count: commands, limit: terminalCommandLimit})}
                    size="lg"
                >
                    <TerminalCommands store={store} view={view} data={data} zoneId={zoneId} terminalIndex={indices[0]} terminal={terminal} />
                </ObjectRow>
                <ObjectRow
                    id="terminal-logs"
                    object={object}
                    icon={FileText}
                    tone="mechanism"
                    label={row('logs')}
                    value={row('logsValue', {count: logs})}
                    size="lg"
                >
                    <TerminalLogs project={store.doc.project!} view={view} data={data} layoutId={layoutId} terminal={terminal} edit={edit} />
                </ObjectRow>
            </SummaryGroup>
            <TerminalMore {...props} />
        </div>
    );
}

/** 终端的「当…时做…」：「输入一条新指令时」新建指令，每条已有指令一行时机（给它追加效果），最后是给终端挂行为。
 *  选中一条指令时（`only`）只有这条指令自己的时机，添加时直接进效果编辑。 */
function terminalWhenTriggers(
    store: MapState,
    zoneId: string,
    terminalIndex: number,
    commands: readonly {name: string; effects?: ReactNode}[],
    only: boolean
): WhenDoTrigger[] {
    const compose =
        (appendTo: string | undefined) =>
        ({view, data, mutate, finish}: WhenDoContext) => {
            const native = zoneNative(view, data, zoneId);
            if (!native)
                return (
                    <p role="alert" className="m-0 text-ui-sm text-danger-ink">
                        {t('map.changedProject')}
                    </p>
                );
            return (
                <TerminalCommandEditor
                    project={store.doc.project!}
                    game={view}
                    data={data}
                    layoutId={native.layoutId}
                    layout={native.layout}
                    state={{}}
                    scope={{zoneIndex: native.index, terminalIndex, appendTo, triggers: ['terminal']}}
                    onCancel={finish}
                    onSaved={finish}
                    run={store.runEdit}
                    mutate={edit => {
                        const ok = mutate(edit);
                        if (ok) finish();
                        return ok;
                    }}
                />
            );
        };
    const rows = commands.map(
        ({name, effects}): WhenDoTrigger => ({
            id: 'command:' + name,
            label: t('mapInspector.whenDo.terminalCommand', {command: name}),
            icon: Terminal,
            compose: compose(name),
            effects
        })
    );
    if (only) return rows;
    return [
        ...rows,
        ...(commands.length < terminalCommandLimit
            ? [{id: 'command:new', label: t('mapInspector.whenDo.terminalNewCommand'), icon: SquareTerminal, compose: compose(undefined)}]
            : [])
    ];
}
/** 终端（或其中一条指令）的触发页：每条指令执行的效果一张列表，和门、区域同一个「当…时做…」入口。 */
function TerminalTriggers({
    store,
    view,
    data,
    layoutId,
    zoneId,
    terminalIndex,
    terminal,
    mutate,
    only,
    own,
    ownCount = 0
}: {
    store: MapState;
    view: NativeEditingDocument;
    data: NativeGameData;
    layoutId: number;
    zoneId: string;
    terminalIndex: number;
    terminal: NativeBlock;
    mutate: NativeMutate;
    only?: number;
    own?: ReactNode;
    ownCount?: number;
}) {
    const commands = nativeObjects(terminal.UniqueCommands),
        zoneIndex = view.bindings.zones[zoneId]?.index ?? 0;
    const shown = commands
        .map((command, index) => ({command, index, name: nativeString(command.Command) ?? t('map.command')}))
        .filter(row => only === undefined || row.index === only);
    const events = eventsIn(view).filter(entry => entry.zoneId === zoneId && entry.path.includes('TerminalPlacements') && entry.path[3] === terminalIndex);
    const write =
        (commandIndex: number) =>
        (member: EffectMember, options: ControlEventOptions | null): NativeEdit =>
        (draft, project) => {
            const additions = options ? controlEvents(draft, data, layoutId, {...options, zoneIndex, project}) : [];
            editNativeBlock(draft, data, 'LevelLayout', layoutId, root => {
                const zone = nativeObjects(root.Zones).find(row => row.authorId === zoneId),
                    row = nativeObjects(nativeObjects(zone?.TerminalPlacements)[terminalIndex]?.UniqueCommands)[commandIndex];
                if (!row) throw Error(t('map.changedProject'));
                row.CommandEvents = [...nativeObjects(row.CommandEvents).filter((event, index) => !member(event, index)), ...additions];
            });
        };
    const withEvents = shown.filter(row => nativeObjects(row.command.CommandEvents).length);
    const count = withEvents.reduce(
        (sum, row) => sum + controlEffectGroups(nativeObjects(row.command.CommandEvents), view, data, store.doc.project!).length,
        0
    );
    const effects = ({command, index}: (typeof shown)[number]) =>
        nativeObjects(command.CommandEvents).length ? (
            <MapSavedEffects
                project={store.doc.project!}
                game={view}
                data={data}
                layoutId={layoutId}
                events={nativeObjects(command.CommandEvents)}
                onInspect={event => {
                    const entry = events.find(row => row.path[5] === index && row.path.at(-1) === event);
                    if (entry) locateEvent(store, entry);
                }}
                onReplace={(member, options) => mutate(write(index)(member, options))}
                write={write(index)}
            />
        ) : undefined;
    return (
        <WhenDoSection
            store={store}
            count={count + ownCount}
            own={own}
            data-terminal-triggers={only === undefined ? 'terminal' : 'command'}
            triggers={() =>
                terminalWhenTriggers(
                    store,
                    zoneId,
                    terminalIndex,
                    shown.map(row => ({name: row.name, effects: effects(row)})),
                    only !== undefined
                )
            }
        />
    );
}

/** 终端「指令」弹窗：这台终端的自定义指令（名额、每条指令和它的执行效果摘要，点一条进入那条指令）与“添加指令”。 */
function TerminalCommands({
    store,
    view,
    data,
    zoneId,
    terminalIndex,
    terminal
}: {
    store: MapState;
    view: NativeEditingDocument;
    data: NativeGameData;
    zoneId: string;
    terminalIndex: number;
    terminal: NativeBlock;
}) {
    const commands = nativeObjects(terminal.UniqueCommands),
        full = commands.length >= terminalCommandLimit;
    return (
        <section className="grid gap-2" data-terminal-commands="">
            <div className="flex min-w-0 items-center gap-1">
                <span className="min-w-0 flex-1">
                    <MapFieldHeading
                        title={t('mapShell.terminal.commandSlots', {used: commands.length, limit: terminalCommandLimit})}
                        help={t('mapInspector.terminalDetailsHelp')}
                    />
                </span>
                <IconButton
                    size="icon-sm"
                    className="text-accent-ink"
                    label={full ? t('mapShell.terminal.commandLimit', {limit: terminalCommandLimit}) : t('mapShell.addCommand')}
                    icon={<Plus />}
                    disabled={full}
                    onClick={() => addEffect(store, zoneId, terminalIndex)}
                />
            </div>
            {commands.map((row, index) => (
                <section key={String(row.authorId ?? index)} className="map-terminal-command-summary">
                    <ListRow
                        title={nativeString(row.Command) ?? t('map.command')}
                        secondary={t(
                            row.SpecialCommandRule === 1
                                ? 'mapShell.commandOnce'
                                : row.SpecialCommandRule === 2
                                  ? 'mapShell.commandOnceRemove'
                                  : 'mapShell.commandRepeatable'
                        )}
                        onClick={() => void store.setSelection({type: 'terminal-command', id: JSON.stringify([terminalIndex, index]), zoneId})}
                    />
                    <ul>
                        {controlEffectGroups(nativeObjects(row.CommandEvents), view, data, store.doc.project!).map(group => (
                            <li key={group.id}>
                                <strong>{eventTitle(nativeObjects(row.CommandEvents)[group.indices[0]])}</strong>
                                {group.options ? (
                                    <MapEffectSummary value={group.options} game={view} data={data} />
                                ) : (
                                    <span>
                                        {t('mapInspector.effectDelaySummary', {
                                            seconds: nativeNumber(nativeObjects(row.CommandEvents)[group.indices[0]].Delay) ?? 0
                                        })}
                                    </span>
                                )}
                            </li>
                        ))}
                    </ul>
                </section>
            ))}
        </section>
    );
}

/** 关联页里的终端几节：密码段、指令作用的对象、任务终端角色。 */
export function MapTerminalRelations({store}: {store: MapState}) {
    const {view, data} = useNativePanel(store),
        selection = store.sel.selection;
    if (!view || !data || selection?.type !== 'terminal' || !selection.roomId) return null;
    return <TerminalRelations store={store} view={view} data={data} zoneId={selection.roomId} terminalIndex={Number(selection.id)} />;
}

/** 删一个终端（只给终端下标）或终端里的一条指令（再给指令下标），走 `terminal.remove`；删完选中它所在的区域。 */
function deleteTerminalRows(store: MapState, zoneId: string, [terminal, command]: readonly number[]): void {
    void store.commandBatch([{command: 'terminal.remove', args: {zone: zoneId, index: terminal, ...(command === undefined ? {} : {command})}}]).then(result => {
        if (result.ok) void store.selectZone(zoneId);
    });
}

/** 删除选中的终端或终端里的一条指令：右栏「⋯」菜单的删除。删掉后选中它所在的区域。 */
export function deleteTerminalSelection(store: MapState, selection: MapSelection): void {
    if (selection.type !== 'terminal' && selection.type !== 'terminal-command') return;
    const zoneId = selection.zoneId ?? selection.roomId!,
        indices = selection.type === 'terminal-command' ? (JSON.parse(selection.id) as number[]) : [Number(selection.id)];
    deleteTerminalRows(store, zoneId, indices);
}
export {openZoneEventDialog, type ZoneEventTarget} from './map-zone-event-dialog.tsx';
