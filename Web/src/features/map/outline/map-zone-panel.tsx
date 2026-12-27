import {openAdd} from '../place/map-add-context.ts';
import {useMapSpawnData} from '../state/map-panel-data.ts';
import {Box, Minus, Plus, Trash2} from 'lucide-react';
import {
    placedModelRuleMaximumCount,
    placedModelRulesOfZone,
    removePlacedModelRule,
    setPlacedModelRuleCount,
    type MapPlacedModelRule
} from '../../../forge/map/map-placed-model-rules.ts';
import {t} from '../../../shared/i18n/i18n.ts';
import {IconButton} from '../../../shared/ui/button.tsx';
import {PanelBody, PanelSection, PanelWarning} from '../../../shared/ui/panel-section.tsx';
import {ChoiceField, NumberInput} from '../inspector/map-fields.tsx';
import {zoneTitle} from '../../../forge/map/map-zone-alias.ts';
import {primaryZoneLayer} from '../../../forge/map/map-objective-layers.ts';
import {moveRandomBulkheadKey, removeRandomBulkheadKey} from '../../../forge/map/map-fixed-placement.ts';
import type {MapState, MapSelection} from '../state/map-state.ts';
import {roomTitle} from '../../../forge/map/map-room-title.ts';
import {enemyTitle, fixedItemTitle} from '../map-object-labels.ts';
import {fixedItemName} from '../../../forge/map/map-fixed-placement.ts';
import {authoredEnemyReference, enemyReferenceLabel} from '../../../forge/map/map-enemy-mounts.ts';
import type {NativeGameData} from '../../../forge/map/map-native-types.ts';
import {enemyFamilyLabel} from '../map-wave-roster.tsx';
import {useNativeRoomSlots} from '../map-slot-loader.ts';
import {distributionSlotCategory, modelRuleSlotCount, zoneSlotCount} from '../../../forge/map/map-room-slots.ts';
import {bulkheadKeyRowPrefix, isMissionItem, randomItemRows, setRandomItem, setRandomSupply, type RandomItemRow} from '../../../forge/map/map-spawn-lists.ts';
import {MapZoneDropArea, MapZoneToolGroup, MapZoneToolRow} from '../map-zone-tool.tsx';
import type {MapProject, MapZone} from '../../../forge/map/map-types.ts';
import {MapEnemyIcon, MapItemIcon, keycardArtForLabel} from '../map-object-icons.tsx';
import {startMapObjectDrag} from '../map-object-drag.ts';
import {SupplyAdvanced} from '../inspector/map-system-objects.tsx';
import {ZonePopulationPanel} from '../inspector/map-zone-population.tsx';
import {zoneEnemyPopulationRows} from '../../../forge/map/map-zone-population.ts';
import {itemRuleOfRow, setItemRuleAttached} from '../../../forge/map/map-spawn-rules.ts';
import {setZoneContainerShare, zoneContainerShare} from '../../../forge/map/map-native-supplies.ts';

const select = (store: MapState, selection: MapSelection) => void store.setSelection(selection);
// 列表里的删除按钮只借选中来走同一条删除路径，不把属性面板翻到别的对象上：作者还留在这份列表里。
const remove = (store: MapState, selection: MapSelection) =>
    void store.setSelection(selection, {revealInspector: false}).then(ok => {
        if (ok) store.deleteSelection();
    });
const itemName = (store: MapState, id: number) => fixedItemName(store.doc.itemCatalog?.find(item => item.itemId === id) ?? {itemId: id});
/** 一条随机敌人规则显示的名字：作者自己的敌人取作品名，官方敌人取家族名。 */
export const enemyBudgetName = (store: MapState, budget: MapZone['enemies'][number]): string => {
    const target =
        budget.typeId === undefined || !authoredEnemyReference(budget.typeId)
            ? null
            : enemyReferenceLabel(store.doc.project!, budget.typeId as Parameters<typeof enemyReferenceLabel>[1]);
    return target ?? enemyFamilyLabel(budget.enemyId, store.doc.catalog.find(model => model.familyId === budget.enemyId)?.name ?? budget.enemyId);
};
export const randomItemSummary = (row: RandomItemRow) =>
    row.kind === 'bulkhead-key'
        ? t('mapShell.randomTaskItem')
        : row.kind === 'supply'
          ? t('mapShell.supplyUses', {count: Number(row.quantity.toFixed(2))})
          : t('mapShell.randomItemWeight', {weight: row.quantity, count: row.total});
/** 删掉一条随机物品行（补给、分布表里的一项或一把随机隔离门钥匙），列表和属性面板的删除共用。 */
function removeRandomItemRow(project: MapProject, zoneId: string, row: RandomItemRow, store: MapState, data: NativeGameData): void {
    if (row.kind === 'bulkhead-key') removeRandomBulkheadKey(project, row.id.slice(bulkheadKeyRowPrefix.length));
    else if (row.kind === 'supply') setRandomSupply(project, zoneId, row.itemId, 0, data);
    else setRandomItem(project, zoneId, store.doc.itemCatalog!.find(item => item.itemId === row.itemId)!, row.total ?? 0, 0, data, row.field);
}

/** 属性面板里四个区域内容分区：敌人、物资、任务物品、模型与展示，共用同一套「随机生成 / 定点放置」列表。 */
export type MapZonePanelKind = 'enemies' | 'resources' | 'objects' | 'models';

/** 一个区域内容分区里的全部行；数量也从这里数，属性面板的标签和分区标题与列表永远一致。 */
function zoneSpawnRows(store: MapState, zone: MapZone, data: NativeGameData | null, panel: MapZonePanelKind) {
    const project = store.doc.project!;
    const enemies = panel === 'enemies',
        mission = panel === 'objects',
        rooms = project.rooms.filter(room => room.zoneId === zone.id);
    if (panel === 'models') {
        const roomIds = new Set(rooms.map(room => room.id));
        const placements = (project.placedModels ?? [])
            .filter(model => roomIds.has(model.roomId))
            .map(model => ({room: rooms.find(room => room.id === model.roomId)!, id: model.id, name: model.name, position: model.position}));
        return {rooms, entries: [], placements, keys: [], batteries: [], randomCount: placedModelRulesOfZone(project, zone.id).length};
    }
    const entries =
        data && !enemies
            ? randomItemRows(project, zone, data).filter(row => {
                  const entry = store.doc.itemCatalog?.find(item => item.itemId === row.itemId);
                  return entry ? isMissionItem(entry) === mission : false;
              })
            : [];
    const placements = rooms.flatMap(room =>
        enemies
            ? room.enemySpawns.map(row => ({room, id: row.id, name: enemyTitle(store, row), position: row.position}))
            : (room.fixedItems ?? [])
                  .filter(item => {
                      if (item.kind !== 'item') return mission;
                      const entry = store.doc.itemCatalog?.find(row => row.itemId === item.itemId);
                      return entry ? isMissionItem(entry) === mission : false;
                  })
                  .map(row => ({room, id: row.id, name: fixedItemTitle(store, project, row), position: row.position}))
    );
    const keys = mission
        ? project.pickups.filter(
              key =>
                  key.candidateZoneIds.includes(zone.id) &&
                  !project.rooms.some(room =>
                      room.fixedItems?.some(item => item.kind === 'door-key' && project.doors.some(door => door.id === item.doorId && door.keyId === key.id))
                  )
          )
        : [];
    const batteries = mission ? project.doors.filter(door => door.power?.cellCount && door.power.candidateZoneIds.includes(zone.id)) : [];
    const randomCount = enemies ? zone.enemies.length + zoneEnemyPopulationRows(zone).length : entries.length + keys.length + batteries.length;
    return {rooms, entries, placements, keys, batteries, randomCount};
}
export const zoneSpawnCount = (store: MapState, zone: MapZone, data: NativeGameData | null, panel: MapZonePanelKind): number => {
    const rows = zoneSpawnRows(store, zone, data, panel);
    return rows.randomCount + rows.placements.length;
};

/** 属性面板的敌人、物资、任务物品分区正文：随机生成与定点放置两组列表。整关的增援与遭遇在关卡设置里，不在区域里。 */
export function MapZonePanel({
    store,
    panel,
    zone,
    data,
    error
}: {
    store: MapState;
    panel: MapZonePanelKind;
    zone: MapZone;
    data: NativeGameData | null;
    error: string;
}) {
    return (
        <MapZoneDropArea store={store} zone={zone} data={data} marker={panel}>
            {error ? (
                <p role="alert" className="px-3 py-2 text-ui-sm text-danger-ink">
                    {error}
                </p>
            ) : null}
            <ZoneSpawnLists store={store} zone={zone} data={data} panel={panel} />
        </MapZoneDropArea>
    );
}
/** 随机规则旁的「可用摆放位 N」：区域里每间房都有可读的摆放位时才给数字。 */
function slotNote(project: MapProject, zoneId: string, row: RandomItemRow): string {
    const category = distributionSlotCategory[row.field],
        count = category ? zoneSlotCount(project, zoneId, [category]) : null;
    return count === null ? '' : ' · ' + t('mapInspector.slotAvailable', {count});
}
/** 随机模型规则旁的「可用摆放位 N」：规则各区域的大件位总数。 */
export function modelRuleSlotNote(project: MapProject, rule: MapPlacedModelRule): string {
    const count = modelRuleSlotCount(project, rule);
    return count === null ? '' : ' · ' + t('mapInspector.slotAvailable', {count});
}
/** 区域随机消耗品里放进资源箱的比例（百分数）；区域还没有随机消耗品时不出现。 */
function ContainerShare({store, zone, data}: {store: MapState; zone: MapZone; data: NativeGameData}) {
    const share = zoneContainerShare(store.doc.project!, data, zone);
    if (share === undefined) return null;
    return (
        <div className="px-3 py-1" data-container-share="">
            <NumberInput
                label={t('mapInspector.containerShare')}
                help={t('mapInspector.containerShareHelp')}
                value={Number((share * 100).toFixed(2))}
                min={0}
                max={100}
                unit="%"
                onCommit={value => store.change(next => setZoneContainerShare(next, data, next.zones.find(row => row.id === zone.id)!, value / 100))}
            />
        </div>
    );
}
function ZoneSpawnLists({store, zone, data, panel}: {store: MapState; zone: MapZone; data: NativeGameData | null; panel: MapZonePanelKind}) {
    useNativeRoomSlots(store.doc.project, store.doc.nativeTemplates);
    const enemies = panel === 'enemies',
        mission = panel === 'objects',
        models = panel === 'models';
    const {rooms, entries, placements, keys, batteries, randomCount} = zoneSpawnRows(store, zone, data, panel);
    const modelRules = models ? placedModelRulesOfZone(store.doc.project!, zone.id) : [];
    const add = (placement: 'random' | 'fixed') =>
        openAdd(store, {zoneId: zone.id, category: enemies ? 'enemies' : mission ? 'mission' : models ? 'models' : 'supplies', mode: placement});
    const del = (label: string, run: () => void) => (
        <IconButton variant="destructive-ghost" label={t('map.delete') + ' ' + label} icon={<Trash2 />} size="icon-sm" onClick={run} />
    );
    return (
        <>
            {panel === 'resources' && data ? <ContainerShare store={store} zone={zone} data={data} /> : null}
            {panel === 'resources' ? <SupplyAdvanced store={store} zoneId={zone.id} /> : null}
            <MapZoneToolGroup
                attrs={{'data-spawn-list': 'random'}}
                title={t('mapShell.randomGeneration')}
                help={t(enemies ? 'mapInspector.zoneEnemyHelp' : models ? 'mapAdd.modelCountHelp' : 'mapInspector.randomListHelp')}
                count={randomCount}
                addLabel={t('mapInspector.addRandomObject')}
                addDisabled={!data}
                onAdd={() => add('random')}
            >
                {enemies
                    ? zone.enemies.map(budget => {
                          const selection: MapSelection = {type: 'enemy-budget', id: budget.id, zoneId: zone.id},
                              name = enemyBudgetName(store, budget);
                          return (
                              <MapZoneToolRow
                                  key={budget.id}
                                  attrs={{'data-budget-id': budget.id}}
                                  title={name}
                                  icon={<MapEnemyIcon family={budget.enemyId} />}
                                  secondary={t('mapInspector.randomRuleSummary', {count: budget.count})}
                                  selected={store.sel.selection?.id === budget.id}
                                  onClick={() => select(store, selection)}
                                  actions={del(name, () => remove(store, selection))}
                              />
                          );
                      })
                    : entries.map(row => {
                          const name = itemName(store, row.itemId);
                          return (
                              <MapZoneToolRow
                                  key={row.id}
                                  attrs={{'data-random-item': row.id}}
                                  drag={event => startMapObjectDrag(event, {type: 'random-item', id: row.id, zoneId: zone.id})}
                                  title={name}
                                  icon={<MapItemIcon itemId={row.itemId} />}
                                  secondary={randomItemSummary(row) + slotNote(store.doc.project!, zone.id, row)}
                                  selected={store.sel.selection?.type === 'random-item' && store.sel.selection.id === row.id}
                                  onClick={() => select(store, {type: 'random-item', id: row.id, zoneId: zone.id})}
                                  actions={del(name, () => store.change(next => removeRandomItemRow(next, zone.id, row, store, data!)))}
                              />
                          );
                      })}
                {keys.map(key => (
                    <MapZoneToolRow
                        key={key.id}
                        drag={event => startMapObjectDrag(event, {type: 'key', id: key.id, zoneId: zone.id})}
                        title={key.name}
                        icon={<MapItemIcon kind={keycardArtForLabel(key.name)} />}
                        secondary={t('mapShell.randomTaskItem')}
                        onClick={() => select(store, {type: 'key', id: key.id, zoneId: zone.id})}
                        actions={del(key.name, () => store.command('key.set', {id: key.id, zones: key.candidateZoneIds.filter(id => id !== zone.id)}))}
                    />
                ))}
                {batteries.map(door => (
                    <MapZoneToolRow
                        key={door.id}
                        drag={event => startMapObjectDrag(event, {type: 'power', id: door.id, zoneId: zone.id})}
                        title={t('map.powerCells') + ' · ' + door.name}
                        icon={<MapItemIcon itemId={131} />}
                        secondary={t('mapInspector.itemRequestCount', {count: door.power!.cellCount})}
                        onClick={() => select(store, {type: 'power', id: door.id, zoneId: zone.id})}
                        actions={del(door.name, () => {
                            const zones = door.power!.candidateZoneIds.filter(id => id !== zone.id);
                            store.command('door.setPower', {door: door.id, zones, ...(zones.length ? {} : {cells: 0})});
                        })}
                    />
                ))}
                {modelRules.map(rule => (
                    <MapZoneToolRow
                        key={rule.id}
                        attrs={{'data-model-rule': rule.id}}
                        title={rule.name}
                        icon={<Box />}
                        secondary={t('mapInspector.modelRuleCount', {count: rule.count}) + modelRuleSlotNote(store.doc.project!, rule)}
                        selected={store.sel.selection?.type === 'model-rule' && store.sel.selection.id === rule.id}
                        onClick={() => select(store, {type: 'model-rule', id: rule.id, zoneId: zone.id})}
                        actions={
                            <>
                                <IconButton
                                    variant="ghost"
                                    label={t('mapInspector.modelRuleFewer') + ' ' + rule.name}
                                    icon={<Minus />}
                                    size="icon-sm"
                                    disabled={rule.count <= 1}
                                    onClick={() => store.change(next => setPlacedModelRuleCount(next, rule.id, rule.count - 1))}
                                />
                                <IconButton
                                    variant="ghost"
                                    label={t('mapInspector.modelRuleMore') + ' ' + rule.name}
                                    icon={<Plus />}
                                    size="icon-sm"
                                    disabled={rule.count >= placedModelRuleMaximumCount}
                                    onClick={() => store.change(next => setPlacedModelRuleCount(next, rule.id, rule.count + 1))}
                                />
                                {del(rule.name, () => store.change(next => removePlacedModelRule(next, rule.id)))}
                            </>
                        }
                    />
                ))}
                {enemies ? <ZonePopulationPanel store={store} zone={zone} /> : null}
            </MapZoneToolGroup>
            <MapZoneToolGroup
                attrs={{'data-spawn-list': 'fixed'}}
                title={t('mapShell.fixedPlacement')}
                help={t('mapInspector.fixedListHelp')}
                count={placements.length}
                addLabel={t('mapInspector.addFixedObject')}
                addDisabled={!data || !rooms.length}
                onAdd={() => add('fixed')}
            >
                {placements.map(({room, id, name, position}) => {
                    const fixed = room.fixedItems?.find(row => row.id === id),
                        selection: MapSelection = {id, type: enemies ? 'enemy' : models ? 'model' : 'fixed-item', roomId: room.id};
                    return (
                        <MapZoneToolRow
                            key={id}
                            attrs={{'data-placement-id': id}}
                            drag={
                                enemies || models ? undefined : event => startMapObjectDrag(event, {type: 'fixed-item', id, zoneId: zone.id, roomId: room.id})
                            }
                            title={name}
                            icon={
                                enemies ? (
                                    <MapEnemyIcon family={room.enemySpawns.find(row => row.id === id)!.enemyId} />
                                ) : models ? (
                                    <Box />
                                ) : (
                                    <MapItemIcon
                                        itemId={fixed?.kind === 'item' ? fixed.itemId : undefined}
                                        kind={fixed?.kind === 'door-key' ? keycardArtForLabel(name) : undefined}
                                    />
                                )
                            }
                            secondary={
                                roomTitle(store.doc.project!, room, store.doc.nativeTemplates) +
                                ' · ' +
                                position.map(value => Number(value.toFixed(1))).join(', ')
                            }
                            selected={store.sel.selection?.id === id}
                            onClick={() => select(store, selection)}
                            actions={del(name, () => remove(store, selection))}
                        />
                    );
                })}
            </MapZoneToolGroup>
        </>
    );
}

export function RandomItemInspector({store}: {store: MapState}) {
    const {data, error} = useMapSpawnData(store),
        project = store.doc.project!,
        zone = project.zones.find(zone => zone.id === store.sel.selection?.zoneId);
    const row = data && zone ? randomItemRows(project, zone, data).find(row => row.id === store.sel.selection?.id) : undefined,
        item = store.doc.itemCatalog?.find(item => item.itemId === row?.itemId);
    if (error) return <PanelWarning tone="danger">{error}</PanelWarning>;
    if (!row || !item || !zone || !data) return <PanelWarning>{t('mapInspector.noRandomItem')}</PanelWarning>;
    if (row.kind === 'bulkhead-key') {
        const keyId = row.id.slice(bulkheadKeyRowPrefix.length);
        const move = (zoneId: string) => {
            const select: MapSelection = {type: 'random-item', id: '', zoneId};
            store.change(
                next => {
                    select.id = bulkheadKeyRowPrefix + moveRandomBulkheadKey(next, keyId, zoneId);
                },
                {select}
            );
        };
        return (
            <PanelBody>
                <PanelSection
                    title={fixedItemName(item)}
                    help={t('mapInspector.bulkheadKey.help', {zone: zoneTitle(project, zone.id)})}
                    actions={
                        <IconButton
                            variant="destructive-ghost"
                            size="icon-xs"
                            label={t('map.delete') + ' ' + fixedItemName(item)}
                            icon={<Trash2 />}
                            onClick={() => store.change(next => removeRandomItemRow(next, zone.id, row, store, data))}
                        />
                    }
                >
                    <ChoiceField
                        searchable
                        label={t('mapAdd.zone')}
                        value={zone.id}
                        choices={project.zones
                            .filter(candidate => primaryZoneLayer(project, candidate.id) !== null)
                            .map(candidate => ({value: candidate.id, label: zoneTitle(project, candidate.id)}))}
                        onCommit={move}
                    />
                </PanelSection>
            </PanelBody>
        );
    }
    const rule = row.kind === 'distribution' && row.field === 'BigPickupDistribution' ? itemRuleOfRow(project, zone.id, row.id) : null;
    const edit = (quantity: number, total = row.total ?? 0) =>
        store.change(next => {
            if (row.kind === 'supply') setRandomSupply(next, zone.id, row.itemId, quantity, data);
            else setRandomItem(next, zone.id, item, total, quantity, data, row.field);
        });
    // 物品名是组标题，删除是组标题行的图标（随机规则不是画布上的对象，面板头的「⋯」管不到它）。
    return (
        <PanelBody>
            <PanelSection
                title={fixedItemName(item)}
                help={t(row.kind === 'supply' ? 'mapInspector.randomSupplyHelp' : 'mapInspector.randomDistributionHelp')}
                actions={
                    <IconButton
                        variant="destructive-ghost"
                        size="icon-xs"
                        label={t('map.delete') + ' ' + fixedItemName(item)}
                        icon={<Trash2 />}
                        onClick={() => edit(0)}
                    />
                }
            >
                {row.kind === 'distribution' ? (
                    <NumberInput
                        label={t('mapInspector.randomSpawnRequests')}
                        value={row.total ?? 0}
                        min={0}
                        integer
                        onCommit={total => edit(row.quantity, total)}
                    />
                ) : null}
                <NumberInput
                    label={t(row.kind === 'supply' ? 'mapInspector.totalSupplyUses' : 'mapInspector.randomWeight')}
                    value={Number(row.quantity.toFixed(6))}
                    min={0}
                    onCommit={value => edit(value)}
                />
                {rule ? (
                    <NumberInput
                        label={t('mapInspector.ruleAttached')}
                        help={t(rule.exact ? 'mapInspector.ruleAttachedHelp' : 'mapInspector.ruleAttachedShared')}
                        value={rule.attached}
                        min={rule.exact ? 0 : rule.expected}
                        max={rule.expected}
                        integer
                        onCommit={value => store.change(next => setItemRuleAttached(next, rule.id, value))}
                    />
                ) : null}
            </PanelSection>
            <SupplyAdvanced store={store} zoneId={zone.id} itemId={row.itemId} />
        </PanelBody>
    );
}
