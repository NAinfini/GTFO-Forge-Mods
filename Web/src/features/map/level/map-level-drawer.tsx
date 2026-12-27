import {useEffect, useRef, useState} from 'react';
import {Network, Plus, Skull, Trash2, TriangleAlert, Waves} from 'lucide-react';
import {t} from '../../../shared/i18n/i18n.ts';
import type {EditorBottomPanel} from '../../../shared/editor/bottom-panel.tsx';
import {Button, IconButton} from '../../../shared/ui/button.tsx';
import {SimpleTooltip} from '../../../shared/ui/tooltip.tsx';
import {Empty} from '../../../shared/ui/empty.tsx';
import {Input} from '../../../shared/ui/input.tsx';
import {Table, TableBody, TableCell, TableHead, TableHeader, TableRow} from '../../../shared/ui/table.tsx';
import {Switch} from '../../../shared/ui/switch.tsx';
import {editWave, waveListField, waveUsage} from '../../../forge/map/map-waves.ts';
import {type MapWaveHost, waveRosterCountValid} from '../../../forge/map/map-wave-data.ts';
import {waveRowPatch, waveSubRows, type WaveRowField, type WaveSubRow} from '../../../forge/map/map-wave-rows.ts';
import {unlocatableSpawnRooms} from '../../../forge/map/map-wave-anchors.ts';
import type {MapProject, MapWave, MapZone} from '../../../forge/map/map-types.ts';
import type {NativeEditingDocument, NativeGameData} from '../../../forge/map/map-native-types.ts';
import {roomTitle} from '../../../forge/map/map-room-title.ts';
import {enemyDisplayName} from '../map-wave-roster.tsx';
import {zoneTitle} from '../../../forge/map/map-zone-alias.ts';
import {editorField} from '../../../shared/editor/inspector.tsx';
import {NativeAuthoring, type NativeAuthoringView} from '../inspector/map-native-editor.tsx';
import {levelRowOf} from '../inspector/map-inspector-slot.ts';
import {MapEnemyIcon} from '../map-object-icons.tsx';
import {enemyBudgetName} from '../outline/map-zone-panel.tsx';
import {openAdd} from '../place/map-add-context.ts';
import {authoringFields, useMapStore, type MapState} from '../state/map-state.ts';
import type {MapDrawerTab} from '../state/map-view.ts';
import {MapConnectionsPanel} from './map-connections-panel.tsx';
import {chooseReinforcement} from './map-reinforcements.tsx';
import {NewWaveDialog, useWaveMutation, waveSummary} from './map-wave-list.tsx';
import {usageText, wavePlaces} from '../../../forge/map/map-wave-places.ts';

/** 画布下方的抽屉：要宽度、要并排比较的两张表——整关的波次清单，和随机敌人规则（刷怪表）。
 *  点一行在检查器里打开它的详情；刷怪表的数量直接在表里改，和区域检查器里的同一条规则是同一份数据。 */

const tw = (key: string, params?: Record<string, unknown>) => t('mapWaves.list.' + key, params as never);
const te = (key: string, params?: Record<string, unknown>) => t('mapWaves.edit.' + key, params as never);
const td = (key: string, params?: Record<string, unknown>) => t('mapLevel.drawer.' + key, params as never);

/** 刷怪表的作用域：画布作用域是整关时列出全部区域，否则跟着选中的区域走（没选区域时也列出全部）。 */
function spawnZones(store: MapState, project: MapProject): MapZone[] {
    const zone = store.sel.scope === 'map' ? undefined : project.zones.find(row => row.id === store.sel.zoneId);
    return zone ? [zone] : project.zones;
}

/** 连接页每个模式都有；波次表与刷怪表只在「敌人与波次」页（withWaves）。 */
export function mapBottomPanel(store: MapState, project: MapProject, withWaves: boolean): EditorBottomPanel {
    const zones = spawnZones(store, project),
        tab = withWaves ? store.view.drawerTab : 'connections';
    const addZone = zones.length === 1 ? zones[0] : project.zones.find(row => row.id === store.sel.zoneId);
    return {
        title: withWaves ? td('title') : td('connections'),
        tabs: [
            ...(withWaves
                ? [
                      {id: 'waves', label: tw('title'), icon: <Waves />, count: project.waves?.length ?? 0, render: () => <WaveTable store={store} />},
                      {
                          id: 'spawns',
                          label: td('spawns'),
                          icon: <Skull />,
                          count: zones.reduce((sum, zone) => sum + zone.enemies.length, 0),
                          render: () => <SpawnTable store={store} />
                      }
                  ]
                : []),
            {id: 'connections', label: td('connections'), icon: <Network />, render: () => <MapConnectionsPanel store={store} />}
        ],
        tab,
        ...(tab === 'connections' ? {height: 340} : {}),
        onTabChange: id => store.view.setDrawer(true, id as MapDrawerTab),
        open: store.view.drawerOpen,
        onOpenChange: open => store.view.setDrawer(open),
        actions:
            tab === 'connections' ? undefined : tab === 'waves' ? (
                <IconButton
                    size="icon-sm"
                    variant="ghost"
                    label={tw('add')}
                    icon={<Plus />}
                    data-drawer-add="waves"
                    onClick={() => {
                        store.view.setDrawer(true, 'waves');
                        store.view.setCreatingWave(true);
                    }}
                />
            ) : (
                <IconButton
                    size="icon-sm"
                    variant="ghost"
                    label={addZone ? td('addSpawn') : td('addSpawnNoZone')}
                    icon={<Plus />}
                    data-drawer-add="spawns"
                    disabled={!addZone}
                    onClick={() => {
                        if (addZone) openAdd(store, {zoneId: addZone.id, category: 'enemies', mode: 'random'});
                    }}
                />
            )
    };
}

/** 被选中的那一行滚进抽屉的可见范围（问题、搜索把一条波次带到眼前时）。 */
function useRevealRow(selected: string | null) {
    const body = useRef<HTMLTableSectionElement>(null);
    useEffect(() => {
        if (!selected) return;
        body.current?.querySelector(`[data-drawer-row="${CSS.escape(selected)}"]`)?.scrollIntoView({block: 'nearest'});
    }, [selected]);
    return body;
}

function WaveTable({store}: {store: MapState}) {
    useMapStore(store, s => [...authoringFields(s), s.sel.selection, s.view.creatingWave] as const);
    const selected = levelRowOf(store.sel.selection, 'reinforcements');
    const body = useRevealRow(selected);
    return (
        <NativeAuthoring store={store}>
            {({project, game, data}) => {
                const waves = project.waves ?? [],
                    usage = waveUsage(project, game, data),
                    broken = new Set(unlocatableSpawnRooms(project).map(row => row.wave.id));
                return (
                    <>
                        {waves.length ? (
                            <Table data-drawer-table="waves">
                                <TableHeader>
                                    <TableRow>
                                        <TableHead className="whitespace-nowrap">{tw('name')}</TableHead>
                                        <TableHead className="whitespace-nowrap">{tw('enemy')}</TableHead>
                                        <TableHead className="whitespace-nowrap text-right">{tw('amount')}</TableHead>
                                        <TableHead className="whitespace-nowrap text-right">{te('groupMax')}</TableHead>
                                        <TableHead className="whitespace-nowrap text-right">
                                            {te('interval')} · {te('unitSeconds')}
                                        </TableHead>
                                        <TableHead className="whitespace-nowrap text-right">
                                            {te('startDelay')} · {te('unitSeconds')}
                                        </TableHead>
                                        <TableHead className="whitespace-nowrap">{tw('spawnTitle')}</TableHead>
                                        <TableHead className="whitespace-nowrap">{tw('places')}</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody ref={body}>
                                    {waves.flatMap(wave => {
                                        const hosts = usage.get(wave.id) ?? [],
                                            places = wavePlaces(hosts);
                                        return waveSubRows(game, data, wave).map((row, at) => (
                                            <WaveRowLine
                                                key={wave.id + ':' + at}
                                                store={store}
                                                game={game}
                                                data={data}
                                                row={row}
                                                first={at === 0}
                                                selected={wave.id === selected}
                                                broken={broken.has(wave.id)}
                                                spawn={spawnText(project, wave)}
                                                hosts={hosts}
                                                places={places.length}
                                            />
                                        ));
                                    })}
                                </TableBody>
                            </Table>
                        ) : (
                            <Empty
                                variant="inline"
                                title={tw('emptyTitle')}
                                actions={
                                    <Button size="sm" data-wave-empty-add="" onClick={() => store.view.setCreatingWave(true)}>
                                        <Plus />
                                        {tw('add')}
                                    </Button>
                                }
                            />
                        )}
                        <NewWaveFor store={store} project={project} game={game} data={data} />
                    </>
                );
            }}
        </NativeAuthoring>
    );
}

/** 出怪位置一格：原版默认 / 区域名 / 房间名。 */
function spawnText(project: MapProject, wave: MapWave): string {
    const spawn = wave.spawn,
        room = (id: string) => {
            const row = project.rooms.find(entry => entry.id === id);
            return row ? roomTitle(project, row, []) : '';
        };
    switch (spawn.kind) {
        case 'default':
            return t('mapShell.waveSpawn.default');
        case 'zone':
            return zoneTitle(project, spawn.zoneId);
        case 'area':
            return room(spawn.roomId);
        case 'point':
            return t('mapShell.waveSpawn.point') + ' · ' + room(spawn.roomId);
        case 'named':
            return spawn.name;
    }
}

/** 一条子波次一行：精确名单每个敌人一行，按预算整条一行；数量、节奏直接在格子里改，经 `editWave` 写回，和检查器里是同一份数据。 */
function WaveRowLine({
    store,
    game,
    data,
    row,
    first,
    selected,
    broken,
    spawn,
    hosts,
    places
}: {
    store: MapState;
    game: NativeEditingDocument;
    data: NativeGameData;
    row: WaveSubRow;
    first: boolean;
    selected: boolean;
    broken: boolean;
    spawn: string;
    hosts: readonly MapWaveHost[];
    places: number;
}) {
    const {wave} = row,
        mutate = useWaveMutation(store, data);
    const name = row.enemy === null ? wave.name : enemyDisplayName(game, data, row.enemy),
        exact = row.index !== null;
    const write = (field: WaveRowField, value: number | boolean) =>
        void mutate((draft, edited) => editWave(edited, draft, data, wave.id, waveRowPatch(row, field, value)));
    const integer = (value: number) => (exact ? waveRosterCountValid(value) : Number.isInteger(value) && value >= 1);
    const stop = {onClick: (event: {stopPropagation: () => void}) => event.stopPropagation()};
    return (
        <TableRow
            data-drawer-row={first ? wave.id : undefined}
            data-wave-list-row={first ? wave.id : undefined}
            data-wave-sub-row={wave.id + ':' + (row.index ?? 0)}
            {...(first ? editorField(waveListField(wave.id)) : {})}
            data-state={selected ? 'selected' : undefined}
            tabIndex={0}
            className="cursor-default"
            onClick={() => chooseReinforcement(store, wave.id)}
            onKeyDown={event => {
                if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
                    event.preventDefault();
                    chooseReinforcement(store, wave.id);
                }
            }}
        >
            <TableCell className="font-medium">
                {first ? (
                    <span className="flex min-w-0 items-center gap-2">
                        <Waves className="size-4 shrink-0 text-hue-enemy" aria-hidden="true" />
                        <span className="truncate">{wave.name}</span>
                        {broken ? (
                            <SimpleTooltip label={tw('spawnRoomShort')}>
                                <TriangleAlert className="size-4 shrink-0 text-warn" aria-label={tw('spawnRoomShort')} />
                            </SimpleTooltip>
                        ) : null}
                    </span>
                ) : null}
            </TableCell>
            <TableCell className="min-w-40 whitespace-normal">
                {exact ? (
                    <span className="inline-flex rounded-sm bg-hue-enemy-soft px-1.5 py-0.5 text-ui-sm text-fg-1">{name}</span>
                ) : (
                    <span className="block truncate">{waveSummary(game, data, wave)}</span>
                )}
            </TableCell>
            <TableCell {...stop}>
                <div className="ml-auto flex items-center justify-end gap-2">
                    <Switch aria-label={te('endless') + ' · ' + name} checked={row.endless} onCheckedChange={on => write('endless', on)} />
                    <CountInput
                        label={tw('amount') + ' · ' + name}
                        value={row.count}
                        disabled={row.endless}
                        valid={integer}
                        onCommit={value => write('count', value)}
                    />
                </div>
            </TableCell>
            <TableCell {...stop}>
                <CountInput label={te('groupMax') + ' · ' + name} value={row.group} valid={integer} onCommit={value => write('group', value)} />
            </TableCell>
            <TableCell {...stop}>
                <CountInput label={te('interval') + ' · ' + name} value={row.interval} onCommit={value => write('interval', value)} />
            </TableCell>
            <TableCell {...stop}>
                <CountInput label={te('startDelay') + ' · ' + name} value={row.wait} onCommit={value => write('wait', value)} />
            </TableCell>
            <TableCell className="max-w-60 truncate">{first ? spawn : null}</TableCell>
            <TableCell className="whitespace-nowrap">
                {first ? (
                    places ? (
                        <SimpleTooltip label={usageText(hosts)}>
                            <span tabIndex={0} className="tabular-nums">
                                {tw('placesCount', {n: places})}
                            </span>
                        </SimpleTooltip>
                    ) : (
                        <span className="text-fg-3">{tw('unusedBadge')}</span>
                    )
                ) : null}
            </TableCell>
        </TableRow>
    );
}

function NewWaveFor({store, project, game, data}: {store: MapState} & Pick<NativeAuthoringView, 'project' | 'game' | 'data'>) {
    const mutate = useWaveMutation(store, data);
    return (
        <NewWaveDialog
            open={store.view.creatingWave}
            onOpenChange={store.view.setCreatingWave}
            project={project}
            game={game}
            data={data}
            mutate={mutate}
            onCreated={id => chooseReinforcement(store, id)}
        />
    );
}

function SpawnTable({store}: {store: MapState}) {
    useMapStore(store, s => [...authoringFields(s), s.sel.selection, s.sel.scope, s.sel.zoneId] as const);
    const project = store.doc.project;
    const selected = store.sel.selection?.type === 'enemy-budget' ? store.sel.selection.id : null;
    const body = useRevealRow(selected);
    if (!project) return null;
    const zones = spawnZones(store, project),
        rows = zones.flatMap(zone => zone.enemies.map(budget => ({zone, budget})));
    const select = (zone: MapZone, id: string) => void store.setSelection({type: 'enemy-budget', id, zoneId: zone.id});
    const remove = (zone: MapZone, id: string) =>
        void store.setSelection({type: 'enemy-budget', id, zoneId: zone.id}, {revealInspector: false}).then(ok => {
            if (ok) store.deleteSelection();
        });
    if (!rows.length)
        return (
            <Empty
                title={td('spawns')}
                description={zones.length === 1 ? td('spawnsEmptyZone', {zone: zoneTitle(project, zones[0]!.id)}) : td('spawnsEmpty')}
            />
        );
    return (
        <Table data-drawer-table="spawns">
            <TableHeader>
                <TableRow>
                    <TableHead>{td('zone')}</TableHead>
                    <TableHead className="whitespace-nowrap">{tw('enemy')}</TableHead>
                    <TableHead className="w-32 text-right">{td('count')}</TableHead>
                    <TableHead>
                        <span className="sr-only">{td('actions')}</span>
                    </TableHead>
                </TableRow>
            </TableHeader>
            <TableBody ref={body}>
                {rows.map(({zone, budget}) => {
                    const name = enemyBudgetName(store, budget);
                    return (
                        <TableRow
                            key={budget.id}
                            data-drawer-row={budget.id}
                            data-budget-id={budget.id}
                            data-state={budget.id === selected ? 'selected' : undefined}
                            className="cursor-default"
                            onClick={() => select(zone, budget.id)}
                        >
                            <TableCell className="whitespace-nowrap">{zoneTitle(project, zone.id)}</TableCell>
                            <TableCell>
                                <span className="flex min-w-0 items-center gap-2">
                                    <MapEnemyIcon family={budget.enemyId} />
                                    <span className="truncate">{name}</span>
                                </span>
                            </TableCell>
                            <TableCell className="text-right" onClick={event => event.stopPropagation()}>
                                <CountInput
                                    label={td('countOf', {name})}
                                    value={budget.count}
                                    onCommit={count =>
                                        store.change(next => {
                                            const row = next.zones.find(entry => entry.id === zone.id)?.enemies.find(entry => entry.id === budget.id);
                                            if (row) row.count = count;
                                        })
                                    }
                                />
                            </TableCell>
                            <TableCell className="w-10 text-right" onClick={event => event.stopPropagation()}>
                                <IconButton
                                    size="icon-sm"
                                    variant="destructive-ghost"
                                    label={t('map.delete') + ' ' + name}
                                    icon={<Trash2 />}
                                    onClick={() => remove(zone, budget.id)}
                                />
                            </TableCell>
                        </TableRow>
                    );
                })}
            </TableBody>
        </Table>
    );
}

/** 表格里的数量：打字只改草稿，失焦或回车才写进作品；不是不小于 0 的数就退回原值。 */
function CountInput({
    label,
    value,
    onCommit,
    valid = number => number >= 0,
    disabled
}: {
    label: string;
    value: number;
    onCommit: (value: number) => void;
    valid?: (value: number) => boolean;
    disabled?: boolean;
}) {
    const [draft, setDraft] = useState(String(value));
    useEffect(() => {
        setDraft(String(value));
    }, [value]);
    const commit = () => {
        const next = Number(draft);
        if (draft.trim() === '' || !Number.isFinite(next) || !valid(next)) {
            setDraft(String(value));
            return;
        }
        if (next !== value) onCommit(next);
    };
    return (
        <div className="ml-auto w-24">
            <Input
                type="number"
                inputMode="decimal"
                min={0}
                step="any"
                aria-label={label}
                value={draft}
                disabled={disabled}
                className="h-7 text-right tabular-nums"
                onChange={event => setDraft(event.target.value)}
                onBlur={commit}
                onKeyDown={event => {
                    if (event.key === 'Enter') {
                        event.preventDefault();
                        commit();
                    }
                    if (event.key === 'Escape') {
                        event.stopPropagation();
                        setDraft(String(value));
                    }
                }}
            />
        </div>
    );
}
