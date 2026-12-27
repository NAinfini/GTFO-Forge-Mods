import {t} from '../../../shared/i18n/i18n.ts';
import {landingTitle} from '../../../forge/map/map-dimension-landings.ts';
import {doorConditionGeneratorDoors} from '../../../forge/map/map-door-condition-relations.ts';
import {generatorPlacementSourceId} from '../../../forge/map/map-door-lock-generators.ts';
import {enemyBudgetCounts, fixedItemName} from '../../../forge/map/map-fixed-placement.ts';
import {nativeObjects} from '../../../forge/map/map-native-values.ts';
import {type NativeGameData} from '../../../forge/map/map-native-types.ts';
import {familyPopulationType} from '../../../forge/map/map-enemy-mounts.ts';
import type {MapState, MapSelection} from '../state/map-state.ts';
import {roomTitle} from '../../../forge/map/map-room-title.ts';
import type {MapDiagramGroup} from '../state/map-view.ts';
import {authoredEnemyTitle, enemyTitle, fixedItemTitle, intentKey} from '../map-object-labels.ts';
import {enemyFamilyLabel} from '../map-wave-roster.tsx';
import {isMissionItem, randomItemRows, type RandomItemRow} from '../../../forge/map/map-spawn-lists.ts';
import {itemRuleOfRow, itemRuleSplit, ruleHasBehaviors} from '../../../forge/map/map-spawn-rules.ts';
import type {MapProject} from '../../../forge/map/map-types.ts';
import type {MapObjectDrag} from '../map-object-drag.ts';
import {keycardArtForLabel} from '../map-object-icons.tsx';
import type {FixedEnemyIntent} from '../../../forge/map/map-fixed-placement.ts';
import {objectiveZoneRoleLabelKey} from './map-plan-objectives.ts';
import {objectiveTypeLabelKey} from '../../../forge/map/map-objective-zones.ts';
import {planObjectives, type ObjectiveZoneRole} from '../../../forge/map/map-objective-zones.ts';
import {systemObjectsOfZone, systemValue, type MapSystemObjectKind} from '../../../forge/map/map-system-objects.ts';
import {nativeShuttleboxRows, hasNativeShuttleboxOverride} from '../map-native-shuttlebox.ts';
import {interactionAppearance} from '../../../forge/map/map-place-objects.ts';
import {placedModelPrototypes, type MapPlacedModel} from '../../../forge/map/map-placed-model.ts';

/** A terminal's icon key: its zone and placement index. Behavior cards anchor to terminals by the same key. */
export const terminalDiagramKey = (zoneId: string, index: number): string => 'terminal:' + zoneId + ':' + index;
/** `roomId` puts a fixed object inside its room; without it the icon is a random row in the zone footer.
 *  `count` is what the object adds to its row's total when the plan is zoomed out: enemies and cells
 *  by number, resource packs by uses, a weighted distribution once per distribution. */
export interface MapDiagramObject {
    key: string;
    zoneId: string;
    roomId?: string;
    group: MapDiagramGroup;
    count: number;
    name: string;
    detail: string;
    badge: string;
    attached?: number;
    mode: 'random' | 'fixed';
    itemId?: number;
    art?: string;
    family?: string;
    intent?: FixedEnemyIntent;
    objectiveRole?: ObjectiveZoneRole;
    generatorPlacementId?: string;
    systemKind?: MapSystemObjectKind;
    selection: MapSelection;
    drag?: MapObjectDrag;
    doors: string[];
}
/** 摆放的模型用哪张预览图：原版预制体按它的预制体身份，模型库零件按资源编号；别的没有预览图。 */
const placedModelArt = (model: MapPlacedModel): {art?: string} => {
    const art = model.model
        ? placedModelPrototypes.find(row => row.sourcePath === model.model!.sourcePath)?.id
        : model.source?.kind === 'native'
          ? model.source.resource.id
          : undefined;
    return art ? {art} : {};
};
/** 挂着行为的随机物品规则里挂行为的件数；没挂行为或全部挂时没有，角标仍是总数。分布块的总数只在它的第一行（count 非 0）。 */
function ruleAttached(project: MapProject, zoneId: string, row: RandomItemRow, count: number): {attached?: number} {
    const rule = count && row.field === 'BigPickupDistribution' ? itemRuleOfRow(project, zoneId, row.id) : null;
    if (!rule || !ruleHasBehaviors(project, 'item-rule', rule.id)) return {};
    const {attached, plain} = itemRuleSplit(rule);
    return plain ? {attached} : {};
}
/** Read the same authoring records as the sidebars; these icons hold no independent counts. */
export function mapDiagramObjects(store: MapState, data: NativeGameData | null): MapDiagramObject[] {
    const project = store.doc.project!,
        result: MapDiagramObject[] = [];
    const itemGroup = (itemId: number): MapDiagramGroup => {
        const entry = store.doc.itemCatalog?.find(item => item.itemId === itemId);
        return entry && isMissionItem(entry) ? 'mission' : 'supply';
    };
    for (const zone of project.zones) {
        const rooms = project.rooms.filter(room => room.zoneId === zone.id),
            fixed = rooms.flatMap(room => room.fixedItems ?? []);
        // 原生逐条加入 amount=1 的生成请求。已有定点设备占同一条请求，不能再计一台。
        nativeObjects(zone.nativeFields.PowerGeneratorPlacements).forEach((entry, index) => {
            if (typeof entry.authorId !== 'string') return;
            const placementId = entry.authorId,
                device = fixed.find(
                    item => item.kind === 'generator' && item.role.scope === 'zone' && item.role.zoneId === zone.id && item.role.placementId === placementId
                );
            const key = `generator-placement/${zone.id}/${placementId}`;
            result.push({
                key,
                zoneId: zone.id,
                group: 'mission',
                count: device ? 0 : 1,
                name: t('mapPlacement.generatorRule', {n: index + 1}),
                detail: t(device ? 'mapPlacement.generatorRuleFixed' : 'mapPlacement.generatorRuleRandom'),
                badge: '',
                mode: 'random',
                generatorPlacementId: placementId,
                art: 'generator',
                selection: {type: 'level-row', id: key, zoneId: zone.id},
                doors: device ? [] : doorConditionGeneratorDoors(project, generatorPlacementSourceId(placementId))
            });
        });
        for (const budget of zone.enemies) {
            const count = enemyBudgetCounts(project, zone.id, budget).random;
            if (!count) continue;
            const target = authoredEnemyTitle(project, budget.typeId);
            result.push({
                key: 'budget:' + budget.id,
                zoneId: zone.id,
                group: 'enemy',
                count,
                name:
                    target ??
                    enemyFamilyLabel(
                        budget.enemyId,
                        familyPopulationType(budget.enemyId)?.name ?? store.doc.catalog.find(model => model.familyId === budget.enemyId)?.name ?? budget.enemyId
                    ),
                detail: t('mapShell.randomGeneration'),
                badge: String(count),
                family: budget.enemyId,
                mode: 'random',
                selection: {type: 'enemy-budget', id: budget.id, zoneId: zone.id},
                drag: {type: 'enemy-budget', id: budget.id, zoneId: zone.id},
                doors: []
            });
        }
        // One icon per placed enemy: the diagram must not merge instances and then edit only the first.
        for (const room of rooms)
            for (const enemy of room.enemySpawns)
                result.push({
                    key: enemy.id,
                    zoneId: zone.id,
                    roomId: room.id,
                    group: 'enemy',
                    count: 1,
                    name: enemyTitle(store, enemy),
                    detail: roomTitle(project, room, store.doc.nativeTemplates) + ' · ' + t('map.' + intentKey(enemy.intent)),
                    badge: '1',
                    family: enemy.enemyId,
                    intent: enemy.intent,
                    mode: 'fixed',
                    selection: {type: 'enemy', id: enemy.id, roomId: room.id},
                    drag: {type: 'enemy', id: enemy.id, zoneId: zone.id, roomId: room.id},
                    doors: []
                });
        const random = data ? randomItemRows(project, zone, data) : [],
            counted = new Set<string>();
        for (const row of random) {
            const randomKey = row.kind === 'bulkhead-key',
                detail = randomKey
                    ? t('mapShell.randomTaskItem')
                    : row.kind === 'supply'
                      ? t('mapShell.supplyUses', {count: Number(row.quantity.toFixed(2))})
                      : t('mapShell.randomItemWeight', {weight: row.quantity, count: row.total});
            // A distribution spawns `total` items shared by its weighted rows: its first row carries the total. A random key is one item.
            const count = randomKey
                ? 1
                : row.kind === 'supply'
                  ? Number(row.quantity.toFixed(1))
                  : counted.has(row.field)
                    ? 0
                    : (counted.add(row.field), row.total ?? 0);
            result.push({
                key: 'random:' + zone.id + ':' + row.id,
                zoneId: zone.id,
                group: row.kind === 'supply' ? 'supply' : itemGroup(row.itemId),
                count,
                name: fixedItemName(store.doc.itemCatalog?.find(item => item.itemId === row.itemId) ?? {itemId: row.itemId}),
                detail,
                badge: randomKey ? '1' : row.kind === 'supply' ? t('mapCanvas.iconUses', {count: Number(row.quantity.toFixed(1))}) : String(row.total ?? 0),
                ...ruleAttached(project, zone.id, row, count),
                itemId: row.itemId,
                mode: 'random',
                selection: {type: 'random-item', id: row.id, zoneId: zone.id},
                drag: {type: 'random-item', id: row.id, zoneId: zone.id},
                doors: []
            });
        }
        const terminalPlacements = nativeObjects(zone.nativeFields.TerminalPlacements);
        for (const room of rooms)
            for (const item of room.fixedItems ?? []) {
                // 定点终端是那台终端自己的图标（下面的终端行），这里不再另画一个。
                if (item.kind === 'terminal' && item.role.zoneId === zone.id && terminalPlacements.some(entry => entry.authorId === item.role.placementId))
                    continue;
                const door = item.kind === 'door-key' ? project.doors.find(door => door.id === item.doorId) : undefined;
                result.push({
                    key: item.id,
                    zoneId: zone.id,
                    roomId: room.id,
                    group: item.kind === 'item' ? itemGroup(item.itemId) : 'mission',
                    count: 1,
                    name: fixedItemTitle(store, project, item),
                    detail:
                        roomTitle(project, room, store.doc.nativeTemplates) +
                        ' · ' +
                        t(item.kind === 'generator' ? 'mapPlacement.generatorDevice' : 'mapShell.fixedPlacement'),
                    badge: '1',
                    ...(item.kind === 'door-key'
                        ? {art: keycardArtForLabel(door?.name ?? '')}
                        : item.kind === 'item'
                          ? {itemId: item.itemId}
                          : item.kind === 'generator' || item.kind === 'generator-cluster'
                            ? {art: 'generator'}
                            : item.kind === 'hsu'
                              ? {art: 'hsu'}
                              : item.kind === 'terminal' || item.kind === 'uplink-terminal' || item.kind === 'download-terminal'
                                ? {art: 'terminal'}
                                : {}),
                    mode: 'fixed',
                    selection: {type: 'fixed-item', id: item.id, roomId: room.id},
                    drag: {type: 'fixed-item', id: item.id, zoneId: zone.id, roomId: room.id},
                    doors: item.kind === 'door-key' ? [item.doorId] : item.kind === 'generator' ? doorConditionGeneratorDoors(project, item.id) : []
                });
            }
        for (const row of nativeShuttleboxRows(project, zone.id))
            result.push({
                key: row.id,
                zoneId: zone.id,
                group: 'mission',
                count: 1,
                name: row.name,
                detail: t('mapShell.randomGeneration'),
                badge: '1',
                mode: 'random',
                systemKind: 'shuttlebox',
                art: 'shuttlebox',
                selection: row.selection,
                doors: []
            });
        for (const object of systemObjectsOfZone(project, zone.id).filter(
            row => row.kind === 'sentry' || (row.kind === 'shuttlebox' && !hasNativeShuttleboxOverride(project, zone.id))
        )) {
            const room = object.roomId ? rooms.find(row => row.id === object.roomId) : undefined;
            result.push({
                key: 'system-object:' + object.id,
                zoneId: zone.id,
                roomId: room?.id,
                group: 'mission',
                count: 1,
                name: object.name,
                detail:
                    t('mapShell.systemObjects.kinds.' + object.kind) +
                    ' · ' +
                    (room ? roomTitle(project, room, store.doc.nativeTemplates) : t('mapShell.randomGeneration')),
                badge: '1',
                mode: room ? 'fixed' : 'random',
                systemKind: object.kind,
                art: object.kind === 'sentry' ? 'sentry-gear-' + String(systemValue(object, 'gearId') ?? 0) : 'shuttlebox',
                selection: {type: 'system-object', id: object.id, ...(room ? {roomId: room.id} : {zoneId: zone.id})},
                doors: []
            });
        }
        for (const point of project.interactionPoints ?? []) {
            const appearance = interactionAppearance(project, point.id),
                room = rooms.find(row => row.id === (appearance?.roomId ?? point.roomId));
            if (room)
                result.push({
                    key: 'interaction-point:' + point.id,
                    zoneId: zone.id,
                    roomId: room.id,
                    group: 'mission',
                    count: 1,
                    name: point.name,
                    detail:
                        roomTitle(project, room, store.doc.nativeTemplates) +
                        ' · ' +
                        t(appearance ? 'mapOutline.interactionDevice' : 'mapOutline.missingAppearance'),
                    badge: '1',
                    art: 'station-control',
                    mode: 'fixed',
                    selection: {type: 'interaction-point', id: point.id, roomId: room.id},
                    doors: []
                });
        }
        const uses = new Map<string, number>();
        for (const point of project.interactionPoints ?? [])
            if (point.appearance) {
                const id = point.appearance.placedModelId;
                uses.set(id, (uses.get(id) ?? 0) + 1);
            }
        const linkedModels = new Set([...uses].filter(([, count]) => count === 1).map(([id]) => id));
        for (const model of project.placedModels ?? []) {
            if (linkedModels.has(model.id)) continue;
            const room = rooms.find(row => row.id === model.roomId);
            if (room)
                result.push({
                    key: 'model:' + model.id,
                    zoneId: zone.id,
                    roomId: room.id,
                    group: 'mission',
                    count: 1,
                    name: model.name,
                    detail: roomTitle(project, room, store.doc.nativeTemplates) + ' · ' + t('mapShell.fixedPlacement'),
                    badge: '1',
                    ...placedModelArt(model),
                    mode: 'fixed',
                    selection: {type: 'model', id: model.id, roomId: room.id},
                    doors: []
                });
        }
        for (const room of rooms)
            for (const landing of room.dimensionLandings ?? [])
                result.push({
                    key: landing.id,
                    zoneId: zone.id,
                    roomId: room.id,
                    group: 'mission',
                    count: 1,
                    name: landingTitle(landing),
                    detail: roomTitle(project, room, store.doc.nativeTemplates) + ' · ' + t('mapInspector.landings.player', {n: landing.slot + 1}),
                    badge: String(landing.slot + 1),
                    mode: 'fixed',
                    selection: {type: 'dimension-landing', id: landing.id, roomId: room.id},
                    doors: []
                });
        for (const key of project.pickups.filter(key => key.candidateZoneIds.includes(zone.id))) {
            const doors = project.doors.filter(door => door.keyId === key.id).map(door => door.id);
            if (fixed.some(item => item.kind === 'door-key' && doors.includes(item.doorId))) continue;
            result.push({
                key: key.id + ':' + zone.id,
                zoneId: zone.id,
                group: 'mission',
                count: 1,
                name: key.name,
                detail: t('mapShell.randomTaskItem'),
                badge: '1',
                art: keycardArtForLabel(key.name),
                mode: 'random',
                selection: {type: 'key', id: key.id, zoneId: zone.id},
                drag: {type: 'key', id: key.id, zoneId: zone.id},
                doors
            });
        }
        for (const door of project.doors.filter(door => door.power?.cellCount && door.power.candidateZoneIds.includes(zone.id))) {
            result.push({
                key: 'power:' + door.id + ':' + zone.id,
                zoneId: zone.id,
                group: 'mission',
                count: door.power!.cellCount,
                name: t('map.powerCells'),
                detail: door.name,
                badge: String(door.power!.cellCount),
                itemId: 131,
                mode: 'random',
                selection: {type: 'power', id: door.id, zoneId: zone.id},
                drag: {type: 'power', id: door.id, zoneId: zone.id},
                doors: [door.id]
            });
        }
        // The Terminals section selects a terminal by its placement index, with the zone in `roomId`.
        // A terminal with a fixed placement sits in that room as one fixed icon; otherwise it is a random footer row.
        terminalPlacements.forEach((entry, index) => {
            const name = store.terminalObject(zone, index)?.name ?? t('map.terminalLabel', {n: index + 1});
            const host =
                typeof entry.authorId === 'string'
                    ? rooms.flatMap(room =>
                          (room.fixedItems ?? []).flatMap(item =>
                              item.kind === 'terminal' && item.role.zoneId === zone.id && item.role.placementId === entry.authorId ? [{room, item}] : []
                          )
                      )[0]
                    : undefined;
            const placement = host
                ? {
                      roomId: host.room.id,
                      mode: 'fixed' as const,
                      detail: roomTitle(project, host.room, store.doc.nativeTemplates) + ' · ' + t('mapShell.fixedPlacement'),
                      drag: {type: 'fixed-item' as const, id: host.item.id, zoneId: zone.id, roomId: host.room.id}
                  }
                : {
                      mode: 'random' as const,
                      detail: zone.nativeFields.ForbidTerminalsInZone === true ? t('mapShell.terminalNotGenerated') : t('mapShell.randomGeneration')
                  };
            result.push({
                key: terminalDiagramKey(zone.id, index),
                zoneId: zone.id,
                group: 'terminal',
                count: 1,
                name,
                badge: '',
                art: 'terminal',
                ...placement,
                selection: {type: 'terminal', id: String(index), roomId: zone.id},
                doors: []
            });
        });
    }
    // 目标逐区、逐角色投影；位置节点各有身份，点击仍打开同一项任务，也不计作生成物品。
    for (const objective of planObjectives(project)) {
        const typeKey = objectiveTypeLabelKey(objective.type),
            name = typeKey ? t(typeKey) : t('mapGameUi.objectiveTypeMissing');
        for (const {zoneId, role} of objective.zones)
            result.push({
                key: `objective:${objective.key}:${zoneId}:${role}`,
                zoneId,
                group: 'mission',
                count: 0,
                name,
                detail: t(objectiveZoneRoleLabelKey(role)),
                badge: '',
                mode: 'random',
                objectiveRole: role,
                selection: {type: 'objective', id: objective.key},
                doors: []
            });
    }
    return result;
}
