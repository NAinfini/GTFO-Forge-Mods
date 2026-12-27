/** 选中多项时的检查器：「已选 N 项」、按种类的计数、这些项共有的字段，和对整批都成立的动作（各复制一份、删除 N 项）。
 *
 *  共有字段的值不同时写「各不相同」；改一个值，所有选中的项一起改，整次只算一笔撤销（`store.change` 一次）。
 *  多选本身在外壳里（画布与「房间与区域」树共用），这里只读外壳给的选中键（`encodeSelection` 的写法）。
 *  批量删除、复制走 store 的 `deleteSelections` / `duplicateSelections`，画布右键菜单用的是同一对命令。 */
import {Copy, MousePointerClick, Trash2, X} from 'lucide-react';
import {t} from '../../../shared/i18n/i18n.ts';
import {Button} from '../../../shared/ui/button.tsx';
import {ListRow} from '../../../shared/ui/list-row.tsx';
import {SimpleTooltip} from '../../../shared/ui/tooltip.tsx';
import type {MenuAction} from '../../../shared/ui/menu.tsx';
import {useEditor} from '../../../shared/editor/use-editor.ts';
import type {MapRundown} from '../../../forge/map/map-document.ts';
import type {MapFixedEnemy, MapProject, MapZone} from '../../../forge/map/map-types.ts';
import {setFixedEnemy} from '../../../forge/map/map-fixed-placement.ts';
import {zoneTitle} from '../../../forge/map/map-zone-alias.ts';
import {mapControlText} from '../../../forge/map/map-fields.ts';
import {fixedEnemyIntentChoices} from '../map-object-labels.ts';
import {decodeSelection, encodeSelection, type MapSelection} from '../state/map-selection.ts';
import {authoringFields, useMapStore, type MapState} from '../state/map-state.ts';
import {MapFieldHeading} from '../map-info.tsx';
import {ChoiceField} from './map-fields.tsx';
import {fixedEnemyTypeChoices, inspectorIcon} from './map-inspector.tsx';
import type {LevelObjectSpec} from '../../../forge/map/map-level-objects.ts';
import {mapInspectorDeviceKind} from './map-device-triggers.ts';
import {MapMultiAttach} from './map-multi-attach.tsx';
import {Input} from '../../../shared/ui/input.tsx';
import {setZoneDark, zoneLightDraft} from '../../../forge/map/map-zone-light.ts';
import {randomItemRows, setRandomSupply, supplyItems} from '../../../forge/map/map-spawn-lists.ts';
import {NativeAuthoring} from './map-native-editor.tsx';

const tm = (key: string, params?: Record<string, unknown>) => t('mapInspector.multi.' + key, params as never);
const MIXED = '';

/** 选中键 → 还在工程里的选中（外壳已经按 `describeSelection` 剪掉了不在的）。 */
export const multiSelections = (keys: readonly string[]): MapSelection[] =>
    [...new Set(keys)].flatMap(key => {
        const value = decodeSelection(key);
        return value ? [value] : [];
    });

/** 这批选中各在哪个区域（去重、按工程顺序）。 */
function selectionZones(project: MapProject, rows: readonly MapSelection[]): string[] {
    const ids = new Set(
        rows.flatMap(row => {
            if (row.type === 'zone') return [row.id];
            if (row.zoneId) return [row.zoneId];
            const roomId = row.type === 'room' ? row.id : row.roomId;
            const room =
                project.rooms.find(entry => entry.id === roomId) ??
                (row.type === 'enemy' ? project.rooms.find(entry => entry.enemySpawns.some(enemy => enemy.id === row.id)) : undefined) ??
                (row.type === 'fixed-item' ? project.rooms.find(entry => entry.fixedItems?.some(item => item.id === row.id)) : undefined);
            return room ? [room.zoneId] : [];
        })
    );
    return project.zones.filter(zone => ids.has(zone.id)).map(zone => zoneTitle(project, zone.id));
}

/** 「2 个房间 · 1 个敌人」：按种类计数，种类名用检查器里同一套叫法。 */
function kindCounts(rows: readonly MapSelection[]): string {
    const counts = new Map<string, number>();
    for (const row of rows) counts.set(row.type, (counts.get(row.type) ?? 0) + 1);
    return [...counts].map(([type, count]) => tm('kindCount', {count, kind: t('map.selection' + type)})).join(' · ');
}

/** 对整批都成立的动作：各复制一份、删除 N 项、取消选择。做不了的置灰，原因在悬停提示里。面板头「⋯」和页里的按钮是同一份。
 *  选中的变化（复制后选中新的那份、删除或取消后不选）由地图的选中同步回外壳（MapShellSync）。 */
export function multiSelectionActions(store: MapState, keys: readonly string[]): MenuAction[] {
    const batch = store.selectionBatch(keys),
        total = multiSelections(keys).length;
    const skipped = (count: number) => (count < total ? tm('skipped', {count: total - count}) : undefined);
    return [
        {
            id: 'duplicate-all',
            label: tm('duplicate', {count: batch.duplicable.length}),
            icon: <Copy />,
            data: {'data-multi-duplicate': ''},
            ...(batch.duplicable.length
                ? {reasonDetail: skipped(batch.duplicable.length)}
                : {disabled: true, reason: tm('cannotShort'), reasonDetail: tm('cannotDuplicate')}),
            run: () => void store.duplicateSelections(keys)
        },
        {id: 'clear', label: tm('clear'), icon: <X />, run: () => void store.clearSelection()},
        {
            id: 'delete-all',
            label: tm('delete', {count: batch.deletable.length}),
            icon: <Trash2 />,
            danger: true,
            shortcut: 'Delete',
            data: {'data-multi-delete': ''},
            ...(batch.deletable.length
                ? {reasonDetail: skipped(batch.deletable.length)}
                : {disabled: true, reason: tm('cannotShort'), reasonDetail: tm('cannotDelete')}),
            run: () => void store.deleteSelections(keys)
        }
    ];
}

/** 多选时的「设置」页。 */
export function MapMultiSelection({store}: {store: MapState}) {
    useMapStore(store, authoringFields);
    const editor = useEditor<MapRundown>(),
        project = store.doc.project;
    if (!project) return null;
    const keys = editor.selection,
        rows = multiSelections(keys);
    const actions = multiSelectionActions(store, keys);
    const zones = selectionZones(project, rows);
    return (
        <div className="grid min-w-0 gap-4" data-multi-selection={rows.length}>
            <section className="grid min-w-0 gap-1">
                <p className="m-0 text-ui font-medium text-fg-1" data-multi-kinds="">
                    {kindCounts(rows)}
                </p>
                {zones.length ? <p className="m-0 text-ui-sm text-fg-3">{zones.join('、')}</p> : null}
            </section>
            <SharedFields store={store} rows={rows} />
            <ZoneSharedFields store={store} rows={rows} />
            <SharedAttach store={store} rows={rows} />
            <div className="flex min-w-0 flex-wrap gap-1.5" data-multi-actions="">
                {actions.map(action => {
                    const button = (
                        <Button
                            key={action.id}
                            type="button"
                            size="sm"
                            variant={action.danger ? 'destructive' : 'secondary'}
                            disabled={action.disabled}
                            {...action.data}
                            onClick={() => action.run()}
                        >
                            {action.icon}
                            {action.label}
                        </Button>
                    );
                    return action.reasonDetail ? (
                        <SimpleTooltip key={action.id} label={action.reasonDetail}>
                            <span className="inline-flex">{button}</span>
                        </SimpleTooltip>
                    ) : (
                        button
                    );
                })}
            </div>
            <section className="grid min-w-0 gap-0.5" data-multi-list="">
                <MapFieldHeading title={tm('list')} />
                {rows.map(row => {
                    const described = store.describeSelection(project, row),
                        Icon = inspectorIcon(row.type);
                    return (
                        <ListRow
                            key={encodeSelection(row)}
                            icon={<Icon />}
                            title={described?.name || t('map.selection' + row.type)}
                            secondary={[described?.type, ...(described?.facts ?? [])].filter(Boolean).join(' · ')}
                            trailing={<MousePointerClick aria-label={tm('keepOnly')} />}
                            onClick={() => editor.select(encodeSelection(row))}
                        />
                    );
                })}
            </section>
        </div>
    );
}

/** 全是区域时共有的三样：随机补给次数、敌人重生、灯光开关。值不同写「各不相同」；改一次是一笔撤销。 */
function ZoneSharedFields({store, rows}: {store: MapState; rows: readonly MapSelection[]}) {
    if (!rows.length || rows.some(row => row.type !== 'zone')) return null;
    const ids = new Set(rows.map(row => row.id));
    return (
        <NativeAuthoring store={store}>
            {({project, data}) => {
                const zones = project.zones.filter(zone => ids.has(zone.id));
                const same = <T,>(values: readonly T[]): T | undefined => (values.every(value => value === values[0]) ? values[0] : undefined);
                const each = (update: (next: MapProject, zone: MapZone) => void) =>
                    store.change(next => {
                        for (const zone of next.zones) if (ids.has(zone.id)) update(next, zone);
                    });
                const respawn = same(zones.map(zone => (zone.nativeFields.EnemyRespawning === true ? 'on' : 'off')));
                const light = same(
                    zones.map(zone => {
                        const draft = zoneLightDraft(zone);
                        return draft && draft.brightness <= 0 ? 'off' : 'on';
                    })
                );
                const mixed = {value: MIXED, label: tm('mixed'), disabled: true};
                const onOff = [
                    {value: 'on', label: t('mapReview.zoneBalance.on')},
                    {value: 'off', label: t('mapReview.zoneBalance.off')}
                ];
                return (
                    <section className="grid min-w-0 gap-0.5" data-multi-shared="zone">
                        <MapFieldHeading title={tm('shared')} />
                        {supplyItems.map(item => {
                            const value = same(zones.map(zone => randomItemRows(project, zone, data).find(row => row.id === item.kind)?.quantity ?? 0));
                            return (
                                <label key={item.kind} className="grid min-h-field grid-cols-[minmax(7rem,40%)_1fr] items-center gap-2 text-ui-sm text-fg-2">
                                    <span>{t('mapReview.zoneBalance.randomSupply.' + item.kind)}</span>
                                    <Input
                                        type="number"
                                        inputMode="numeric"
                                        min={0}
                                        step={1}
                                        key={String(value)}
                                        defaultValue={value ?? ''}
                                        placeholder={value === undefined ? tm('mixed') : undefined}
                                        className="h-field text-right tabular-nums"
                                        data-zone-shared-supply={item.kind}
                                        onBlur={event => {
                                            const raw = event.currentTarget.value;
                                            if (raw === '') return;
                                            const uses = Number(raw);
                                            if (!Number.isInteger(uses) || uses < 0 || uses === value) return;
                                            each((next, zone) => setRandomSupply(next, zone.id, item.itemId, uses, data));
                                        }}
                                    />
                                </label>
                            );
                        })}
                        <ChoiceField
                            label={t('mapReview.zoneBalance.respawn')}
                            value={respawn ?? MIXED}
                            choices={respawn === undefined ? [mixed, ...onOff] : onOff}
                            onCommit={value => {
                                if (value !== MIXED)
                                    each((_next, zone) => {
                                        zone.nativeFields.EnemyRespawning = value === 'on';
                                    });
                            }}
                        />
                        <ChoiceField
                            label={t('mapReview.zoneBalance.lighting')}
                            value={light ?? MIXED}
                            choices={light === undefined ? [mixed, ...onOff] : onOff}
                            onCommit={value => {
                                if (value !== MIXED) each((next, zone) => setZoneDark(next, zone.id, value !== 'on', data.LightSettings?.Blocks ?? []));
                            }}
                        />
                    </section>
                );
            }}
        </NativeAuthoring>
    );
}

/** 全是同一种能挂行为的对象（十扇门、几台终端……）时，一次给它们挂同一个行为。 */
function SharedAttach({store, rows}: {store: MapState; rows: readonly MapSelection[]}) {
    const project = store.doc.project!;
    const specs = rows.map(row => store.selectionSpec(row)),
        kinds = rows.map((row, index) => mapInspectorDeviceKind(project, row, specs[index] ?? null));
    if (
        !specs.every((spec): spec is LevelObjectSpec => !!spec) ||
        specs.some(spec => spec.category !== specs[0]!.category) ||
        !kinds[0] ||
        kinds.some(kind => kind !== kinds[0])
    )
        return null;
    return <MapMultiAttach store={store} specs={specs} kind={kinds[0]} />;
}

/** 这些项共有的字段：现在是全部为定点敌人时的初始状态与类型（类型只在同一种敌人之间可换）。 */
function SharedFields({store, rows}: {store: MapState; rows: readonly MapSelection[]}) {
    const project = store.doc.project!;
    if (!rows.length || rows.some(row => row.type !== 'enemy')) return null;
    const enemies = rows.flatMap(row => project.rooms.flatMap(room => room.enemySpawns.filter(enemy => enemy.id === row.id)));
    if (enemies.length !== rows.length) return null;
    const same = <T,>(values: readonly T[]): T | undefined =>
        values.every(value => JSON.stringify(value) === JSON.stringify(values[0])) ? values[0] : undefined;
    // 初始状态：只给每个选中的敌人都能用的那几种。
    const intents = enemies.map(enemy => fixedEnemyIntentChoices(enemy, project));
    const intentChoices = intents[0].filter(choice => intents.every(list => list.some(row => row.value === choice.value)));
    const intent = same(enemies.map(enemy => enemy.intent));
    const family = same(enemies.map(enemy => enemy.enemyId)),
        type = same(enemies.map(enemy => String(enemy.typeId)));
    const each = (patch: Parameters<typeof setFixedEnemy>[2]) =>
        store.change(next => {
            for (const enemy of enemies) setFixedEnemy(next, enemy.id, patch);
        });
    const mixed = {value: MIXED, label: tm('mixed'), disabled: true};
    return (
        <section className="grid min-w-0 gap-0.5" data-multi-shared="enemy">
            <MapFieldHeading title={tm('shared')} />
            <ChoiceField
                label={mapControlText('map-inspector.fixedEnemyIntent')}
                value={intent ?? MIXED}
                choices={intent === undefined ? [mixed, ...intentChoices] : intentChoices}
                onCommit={value => {
                    if (value !== MIXED) each({intent: value as MapFixedEnemy['intent']});
                }}
            />
            {family ? (
                <ChoiceField
                    label={mapControlText('map-inspector.fixedEnemyType')}
                    value={type ?? MIXED}
                    choices={[
                        ...(type === undefined ? [mixed] : []),
                        ...fixedEnemyTypeChoices(family),
                        ...(type !== undefined && !fixedEnemyTypeChoices(family).some(row => row.value === type) ? [{value: type, label: type}] : [])
                    ]}
                    onCommit={value => {
                        if (value !== MIXED) each({typeId: value});
                    }}
                />
            ) : null}
        </section>
    );
}
