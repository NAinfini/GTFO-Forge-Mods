import {beginObjectCopy, moveInteractionDeviceInto, objectCanCopy} from '../map-object-actions.ts';
import {MapGenerationPanel} from '../map-generation-options.tsx';
import {Collapsible, CollapsibleContent, CollapsibleTrigger} from '../../../shared/ui/collapsible.tsx';
import {RoomFootprintReview} from './map-room-footprint-review.tsx';
import {DoorConditions} from './map-door-conditions.tsx';
import {enemyPlacementOverlaps} from '../../../forge/map/map-enemy-placement-review.ts';
import {placedEnemyBlock, requiresSquidArena} from '../../../forge/map/map-enemy-runtime-requirements.ts';
import {HeightStepper, ZoneAltitudeControls} from './map-room-altitude.tsx';
import {doorDropAltitude, nearestDropTier, roomAltitude, roomAltitudeStep, roomDropConnections, roomDropText} from '../../../forge/map/map-room-altitude.ts';
import {authoredEnemyTitle, enemyTitle, fixedItemTitle, fixedEnemyIntentChoices} from '../map-object-labels.ts';
import {levelRowHeading, levelRowOf, setLevelRowHeading} from './map-inspector-slot.ts';
import {chooseReinforcement, ReinforcementsDetail, reinforcementsHeading} from '../level/map-reinforcements.tsx';
import {mapControlChoices, mapControlHelp, mapControlText, mapGroupProps} from '../../../forge/map/map-fields.ts';

import {MapField} from './map-fields.tsx';
import {nativeObjects} from '../../../forge/map/map-native-values.ts';
import {taskObjectRoleField} from '../review/map-repair-target.ts';
/** 地图检查器：头部（选中是什么、它在哪）与选中对象的表单。
 *
 *  旧实现在 `map.ts` 的 `inspectorHead`（1558–1570）与 `renderInspector`（1571–1730），这里逐分支照搬：
 *  每个分支只画自己的字段，具名对象（终端、触发区、区域、门）再挂同一份「添加功能」面板。分区列表
 *  （门列表、触发区列表、房间件列表、区域上下文…）属于 `map-inspector-sections.tsx`，不在这里。
 *
 *  这一段是 React 组件，页面每次 `emit()` 整棵树重渲染：组件直接读 store 的字段与派生，不复制进 state。
 */
import {Fragment, useEffect, useState, useSyncExternalStore, type ReactNode} from 'react';
import {
    LogOut,
    PlaneLanding,
    ArrowRight,
    ArrowLeftRight,
    Box,
    Cpu,
    Wand2,
    DoorOpen,
    Flag,
    Hand,
    KeyRound,
    Layers,
    Package,
    Route,
    SquareDashed,
    Terminal,
    TriangleAlert,
    UsersRound,
    Zap,
    type LucideIcon
} from 'lucide-react';
import {parseScanRoutePointId, scanRouteDoorId, scanRoutePointId, scanRouteWarnings} from '../../../forge/map/map-scan-route.ts';
import {ScanPointOrigins, WavePointOrigins} from './map-anchor-origins.tsx';
import {scanDisplayPoints as scanRoutePoints, scanPreviewDefaults} from '../../../forge/map/map-scan-preview.ts';
import {ScanAppearanceFields} from './map-scan-appearance.tsx';
import type {MapProject, MapDoor, MapRoom, MapZone, MapFixedEnemy, MapFixedItem, NativeRoomTemplate} from '../../../forge/map/map-types.ts';
import {bulkheadDoorZone, zoneForDoor} from '../../../forge/map/map-zone-tree.ts';
import {formatIssue} from '../../../forge/map/map-issues.ts';
import {placementRoomFacts} from '../../../forge/map/map-validation-placement.ts';
import {
    bulkheadControllerZoneFor,
    bulkheadEntranceZoneId,
    bulkheadOptionReasonText,
    bulkheadOptionStates,
    setBulkheadControllerOption,
    zoneLayer,
    type BulkheadTargetLayer
} from '../../../forge/map/map-objective-layers.ts';
import {notify} from '../../../shared/ui/toast.tsx';
import {placementRoomLocatable} from '../../../forge/map/map-room-locators.ts';
import {zoneRooms} from '../../../forge/map/map-placement.ts';
import {fixedItemHasReceptacle, isFixedTaskObject} from '../../../forge/map/map-fixed-task-objects.ts';
import {mapCarryItemId} from '../../../forge/map/map-carry-items.ts';
import {FixedContainerCargo, FixedBatteryCargo} from './map-fixed-cargo.tsx';
import {FixedItemSource} from './map-fixed-item-source.tsx';
import {BulkheadControllerKeys} from './map-bulkhead-keys.tsx';
import {fixedItemSlotCategories, mapRoomSlots, nearestRoomSlot} from '../../../forge/map/map-room-slots.ts';
import {DimensionLandingsPanel, DimensionLandingFields} from './map-dimension-landings.tsx';
import {ExtractionPointFields} from './map-extraction-fields.tsx';
import {EntryLandingFields} from './map-entry-landing-fields.tsx';
import {extractionPoint} from '../../../forge/map/map-extraction.ts';
import {landingTitle} from '../../../forge/map/map-dimension-landings.ts';
import {mapFixedItemConsumable} from '../../../forge/map/map-consumables.ts';
import {changeTaskRole} from '../place/map-place-actions.tsx';
import {taskObjectRole} from '../../../forge/map/map-task-roles.ts';
import {zoneEntryRoom} from '../../../forge/map/map-room-topology.ts';
import {roomExitStates} from '../../../forge/map/map-room-layout.ts';
import {roomExitLinkStates} from '../../../forge/map/map-room-links.ts';
import {exitLinkText, exitStateText} from '../canvas/map-layout-reasons.ts';
import {RoomLinkToggle} from '../room-link-toggle.tsx';
import {doorLockConditions} from '../../../forge/map/map-door-locks.ts';
import {layoutReasonKey} from '../../../forge/map/map-room-layout.ts';
import {openingLabel, templateTitle} from '../canvas/map-room-picker-model.ts';
import {doorwayOpenings, doorwayUse, roomExits, type RoomDoorProfile} from '../../../forge/room/room-door-match.ts';
import {DoorwayChooser, doorwayLabel} from '../canvas/map-doorway-chooser.tsx';
import {type ChangeableDoorKind} from '../../../forge/map/map-door-kind.ts';
import {connectionClearance, connectionStyles} from '../../../forge/map/map-connection-style.ts';
import {cn} from '../../../shared/lib/utils.ts';
import {connectionStyleThumbnails} from '../../../forge/map/connection-style-thumbnails.generated.ts';
import {
    fixedCollectionItemIds,
    fixedKeysForDoor,
    fixedEnemyTypes,
    fixedEnemyIsScout,
    fixedEnemyProblems,
    fixedItemAmountRule,
    fixedItemAmountAllowed,
    fixedItemProblems,
    fogRepellerItemId,
    placeFixedItem,
    resourcePackAmountForUses,
    setFixedEnemy,
    setFixedItem,
    type FixedItemPatch,
    resourcePackUsesForAmount,
    syncFixedDoorKeyZones,
    fixedEnemyTypeLabel,
    fixedItemUsesText,
    maximumFixedItemAmount,
    type FixedItemAmountRule,
    type FixedPlacementProblem
} from '../../../forge/map/map-fixed-placement.ts';
import {zonesBehindDoor} from '../../../forge/map/map-door-openers.ts';
import {getLanguage, t} from '../../../shared/i18n/i18n.ts';
import {Button} from '../../../shared/ui/button.tsx';
import {ListRow} from '../../../shared/ui/list-row.tsx';
import {PanelWarning, SummaryRow} from '../../../shared/ui/panel-section.tsx';
import {PropertyRow, PropertyText} from '../../../shared/ui/property-row.tsx';
import {ToggleGroup, ToggleGroupItem} from '../../../shared/ui/toggle-group.tsx';
import {SimpleTooltip} from '../../../shared/ui/tooltip.tsx';
import type {MapState} from '../state/map-state.ts';
import {roomTitle, roomTitleById} from '../../../forge/map/map-room-title.ts';
import {roomDropPoint} from '../place/map-ground-picker.tsx';
import {fixedGroundProblem, placementGround, placementGroundRevision, subscribePlacementGround} from '../../../forge/map/map-placement-ground.ts';
import {authoredEnemyReference, enemyReferenceLabel} from '../../../forge/map/map-enemy-mounts.ts';
import {CheckField, ChoiceField, TagEditor, TextField} from './map-fields.tsx';
import {mapObjectGroupName} from '../../../forge/map/map-object-groups.ts';
import {TriggerZonePanel, type TriggerZonePage} from './map-trigger-zone-panel.tsx';
import {TriggerZoneQuickActions} from './map-trigger-zone-quick.tsx';
import {InteractionPointPanel, interactionPointIssuesOf} from './map-interaction-point-panel.tsx';
import {applyInteractionPointEdit} from '../../../forge/map/map-interaction-point.ts';
import {PlacedModelPanel} from './map-placed-model-panel.tsx';
import {MapDoorAlarm} from './map-door-alarm.tsx';
import {ZoneBudgetRow} from './map-inspector-sections.tsx';
import {SummaryGroup} from '../../../shared/ui/summary-row.tsx';
import {closeSummaryDialogs} from '../map-summary-dialog.ts';
import {enemyCandidatesForMap} from '../../../forge/map/map-enemy-candidates.ts';
import {MapFieldHeading, MapPanelSection} from '../map-info.tsx';
import {zoneTitle} from '../../../forge/map/map-zone-alias.ts';
import {MapZoneSummary} from '../map-zone-summary.tsx';
import {RandomItemInspector} from '../outline/map-zone-panel.tsx';
import {MapEventInspector, MapTerminalInspector, inspectNativeEvent} from './map-authoring-panels.tsx';
import {DoorUnlockSources, DoorProgressionText} from './map-door-unlock.tsx';
import {DoorGateFields} from './map-door-build.tsx';
import {ZoneMoreSettings, doorZoneFields} from './map-more-settings.tsx';
import type {InspectorSettingsPageId} from '../state/map-selection.ts';
import {objectiveHeading, objectiveSettingsPages} from './map-objective-inspector.tsx';
import {NativeAuthoring, openCurrentObjective} from './map-native-editor.tsx';
import {systemObjectHeading, systemObjectSettingsPages, NativeShuttleboxSettings} from './map-system-objects.tsx';
import {selectedNativeShuttlebox} from '../map-native-shuttlebox.ts';
import {ModelRuleInspector} from './map-model-rule-panel.tsx';
import {EnemyRuleInspector, enemyRuleName} from './map-enemy-rule-panel.tsx';
import {mapEnemyRules} from '../../../forge/map/map-spawn-rules.ts';
import {errorMessage} from '../../../forge/json.ts';

const tr = (key: string, params?: Record<string, unknown>) => t('map.' + key, params as never);
const zoneDisplay = (project: MapProject, zoneId: string | null | undefined): string =>
    zoneId && project.zones.some(row => row.id === zoneId) ? zoneTitle(project, zoneId) : '';
const LIST = 'grid min-w-0 gap-0.5';

/** 旧 `inspectorIcons`：检查器图标按选中类别取，认不出来的是方块。图标就是站内那一套 lucide。 */
const inspectorIcons: Record<string, LucideIcon> = {
    zone: Layers,
    'extraction-point': LogOut,
    'entry-landing': PlaneLanding,
    room: Box,
    door: DoorOpen,
    model: Box,
    enemy: UsersRound,
    'enemy-budget': UsersRound,
    supplies: Package,
    key: KeyRound,
    power: Zap,
    'fixed-item': Package,
    terminal: Terminal,
    'trigger-zone': SquareDashed,
    'interaction-point': Hand,
    'scan-point': Route,
    'wave-point': UsersRound,
    objective: Flag,
    'system-object': Cpu
};
export const inspectorIcon = (kind: string): LucideIcon => inspectorIcons[kind] ?? Box;
/** 定点敌人的类型选项：这个模型家族里游戏能定点生成的官方类型，用玩家叫法（「白皮 · 刷怪」），不显示数据块名与编号。 */
export const fixedEnemyTypeChoices = (family: string): {value: string; label: string}[] =>
    fixedEnemyTypes(family).map(type => ({value: type.enemyId, label: fixedEnemyTypeLabel(type.enemyId)}));

/** 头部标题与上下文的落点：`kind` 决定页面显示哪些分区，`title`/`context` 是那一行话。 */
interface InspectorHeading {
    kind: string;
    title: string;
    context: string;
}

export interface InspectorProps {
    store: MapState;
}

/** 旧 `currentRoom()`：选中房间没了就退回第一间（选择对象按工程解析）。 */
function currentRoomOf(store: MapState): MapRoom | undefined {
    const project = store.doc.project;
    if (!project) return undefined;
    return project.rooms.find(room => room.id === store.sel.roomId) || project.rooms[0];
}
/** 旧 `rooms()`：移动房间的下拉读整份工程的房间。 */
const roomChoices = (store: MapState): {value: string; label: string}[] =>
    store.doc.project!.rooms.map(room => ({value: room.id, label: roomTitle(store.doc.project!, room, store.doc.nativeTemplates)}));

/** 头部要显示的那句话：与旧 `renderInspector` 的 `inspectorHead(...)` 调用逐条对应。 */
function inspectorHeading(store: MapState): InspectorHeading | null {
    const project = store.doc.project;
    if (!project) return null;
    const selection = store.sel.selection;
    if (selection?.type === 'dimension-landing') {
        const room = project.rooms.find(row => row.dimensionLandings?.some(point => point.id === selection.id)),
            point = room?.dimensionLandings?.find(row => row.id === selection.id);
        return room && point ? {kind: 'dimension-landing', title: landingTitle(point), context: roomTitle(project, room, store.doc.nativeTemplates)} : null;
    }
    if (selection?.type === 'extraction-point') {
        const point = extractionPoint(project);
        return point
            ? {kind: 'extraction-point', title: t('mapExtraction.pointName'), context: roomTitleById(project, store.doc.nativeTemplates, point.roomId) ?? ''}
            : null;
    }
    if (selection?.type === 'entry-landing') {
        const roomId = project.entryLanding?.roomId;
        return roomId
            ? {kind: 'entry-landing', title: t('mapExtraction.landingTitle'), context: roomTitleById(project, store.doc.nativeTemplates, roomId) ?? ''}
            : null;
    }
    if (selection?.type === 'objective') {
        const heading = objectiveHeading(store);
        return heading ? {kind: 'objective', ...heading} : null;
    }
    if (selection?.type === 'system-object') return systemObjectHeading(store);
    if (selectedNativeShuttlebox(project, selection)) {
        const row = selectedNativeShuttlebox(project, selection)!;
        return {kind: 'system-object', title: row.name, context: zoneTitle(project, row.zoneId)};
    }
    if (selection?.type === 'level-row') {
        setLevelRowHeading(() => reinforcementsHeading(store));
        const heading = levelRowHeading();
        return {kind: 'level-row', title: heading?.title ?? '', context: heading?.context ?? ''};
    }
    if (selection?.type === 'random-item') return {kind: 'supplies', title: t('mapShell.randomGeneration'), context: zoneDisplay(project, selection.zoneId)};
    if (selection?.type === 'model-rule') {
        const rule = (project.placedModelRules ?? []).find(row => row.id === selection.id);
        return {
            kind: 'model',
            title: rule?.name ?? t('mapShell.randomGeneration'),
            context: [t('mapShell.randomGeneration'), zoneDisplay(project, selection.zoneId)].filter(Boolean).join(' · ')
        };
    }
    if (selection?.type === 'enemy-rule') {
        const rule = mapEnemyRules(project).find(row => row.id === selection.id);
        return {
            kind: 'enemy-budget',
            title: rule ? enemyRuleName(rule) : t('mapShell.randomGeneration'),
            context: [t('mapShell.randomGeneration'), zoneDisplay(project, selection.zoneId)].filter(Boolean).join(' · ')
        };
    }
    if (selection?.type === 'native-event') return {kind: 'event', title: t('mapShell.event'), context: zoneDisplay(project, selection.zoneId) || project.name};
    if (selection?.type === 'terminal-command') return {kind: 'terminal', title: t('map.command'), context: zoneDisplay(project, selection.zoneId)};
    if (selection?.type === 'enemy-budget') {
        const zone = project.zones.find(zone => zone.enemies.some(row => row.id === selection.id)),
            budget = zone?.enemies.find(row => row.id === selection.id);
        const name =
            authoredEnemyTitle(project, budget?.typeId) ?? store.doc.catalog.find(model => model.familyId === budget?.enemyId)?.name ?? tr('zoneEnemies');
        return {kind: 'enemy-budget', title: t('mapShell.randomGeneration'), context: [zoneDisplay(project, zone?.id), name].filter(Boolean).join(' · ')};
    }
    const terminalSpec = selection?.type === 'terminal' ? store.selectedTerminal() : null;
    if (terminalSpec) {
        const zone = project.zones.find(row => row.id === selection!.roomId);
        return {kind: 'terminal', title: terminalSpec.name, context: zoneDisplay(project, zone?.id)};
    }
    if (selection?.type === 'wave-point') {
        const wave = project.waves?.find(row => row.id === selection.id),
            room = wave?.spawn.kind === 'point' ? project.rooms.find(row => row.id === (wave.spawn as {roomId: string}).roomId) : undefined;
        return {
            kind: 'wave-point',
            title: t('mapShell.waveSpawn.selected', {name: wave?.name ?? ''}),
            context: room ? roomTitle(project, room, store.doc.nativeTemplates) : ''
        };
    }
    if (selection?.type === 'scan-point') {
        const key = parseScanRoutePointId(selection.id),
            door = project.doors.find(row => row.id === scanRouteDoorId(project, key?.puzzle ?? ''));
        return {
            kind: 'scan-point',
            title: key?.index === -1 ? t('mapInspector.scanAppearance.preview') : t('mapInspector.scanRoute.selected', {n: (key?.index ?? 0) + 1}),
            context: [door?.name, roomTitleById(project, store.doc.nativeTemplates, selection.roomId)].filter(Boolean).join(' · ')
        };
    }
    if (selection?.type === 'trigger-zone') {
        const zone = (project.triggerZones ?? []).find(row => row.id === selection.id);
        if (zone)
            return {
                kind: 'trigger-zone',
                title: zone.name,
                context: t('mapTriggerZone.panelTitle') + ' · ' + (roomTitleById(project, store.doc.nativeTemplates, zone.roomId) ?? '')
            };
    }
    if (selection?.type === 'interaction-point') {
        const point = (project.interactionPoints ?? []).find(row => row.id === selection.id);
        if (point)
            return {
                kind: 'interaction-point',
                title: point.name,
                context: t('mapInteractionPoint.panelTitle') + ' · ' + (roomTitleById(project, store.doc.nativeTemplates, point.roomId) ?? '')
            };
    }
    if (selection?.type === 'model') {
        const model = (project.placedModels ?? []).find(row => row.id === selection.id);
        if (model)
            return {
                kind: 'model',
                title: model.name,
                context:
                    t(model.sign ? 'mapMedia.textSign' : model.image ? 'mapMedia.imageBoard' : 'mapInspector.placedModel.title') +
                    ' · ' +
                    (roomTitleById(project, store.doc.nativeTemplates, model.roomId) ?? '')
            };
    }
    const room = currentRoomOf(store);
    if (!room) return {kind: 'zone', title: zoneDisplay(project, store.sel.zoneId) || tr('rooms'), context: tr('selectionzone')};
    const type = selection?.type || 'room';
    const kindLabel = tr('selection' + type),
        roomZone = project.zones.find(row => row.id === room.zoneId);
    const name =
        type === 'zone'
            ? zoneDisplay(project, selection!.id)
            : type === 'room'
              ? roomTitle(project, room, store.doc.nativeTemplates)
              : type === 'door'
                ? (project.doors.find(row => row.id === selection!.id)?.name ??
                  (bulkheadDoorZone(project, selection!.id) ? t('mapInspector.bulkhead.name') : ''))
                : type === 'key'
                  ? project.pickups.find(row => row.id === selection!.id)?.name
                  : '';
    const context =
        type === 'zone'
            ? [kindLabel, t('mapInspector.templateRooms', {count: zoneRooms(project, selection!.id).length})]
            : type === 'key'
              ? [kindLabel, ...(project.pickups.find(row => row.id === selection!.id)?.candidateZoneIds ?? []).map(id => zoneDisplay(project, id))]
              : type === 'room'
                ? [kindLabel, zoneDisplay(project, roomZone?.id), room.id === project.entryRoomId ? tr('entryRoom') : '']
                : type === 'door'
                  ? [kindLabel, zoneDisplay(project, zoneForDoor(project, selection!.id))]
                  : type === 'enemy' || type === 'fixed-item'
                    ? [t('mapShell.fixedPlacement'), zoneDisplay(project, roomZone?.id), roomTitle(project, room, store.doc.nativeTemplates)]
                    : [kindLabel, roomTitle(project, room, store.doc.nativeTemplates)];
    const enemy = type === 'enemy' ? room.enemySpawns.find(row => row.id === selection?.id) : null,
        item = type === 'fixed-item' ? room.fixedItems?.find(row => row.id === selection?.id) : null;
    return {
        kind: type,
        title: enemy ? enemyTitle(store, enemy) : item ? fixedItemTitle(store, project, item) : name || kindLabel,
        context: context.filter(Boolean).join(' · ')
    };
}
/** 页面用它决定显示哪些分区（`data-inspector-for` 的那一套）。 */
export function inspectorKind(store: MapState): string {
    return inspectorHeading(store)?.kind ?? '';
}
/** 设置页里的分组；字段多的对象仍只有一张设置页。整个对象的动作（在 3D 中查看 / 摆放、复制、删除、打开边界门）
 *  在面板头的「⋯」里（`map-inspector-header.tsx`），表单里只有属性。 */
export function inspectorSettingsPages(store: MapState): {id: InspectorSettingsPageId | 'more'; content: ReactNode}[] {
    const project = store.doc.project;
    if (!project) return [];
    const selection = store.sel.selection,
        room = currentRoomOf(store);
    const form = (body: ReactNode, id = 'selection-form', compact = false) => (
        <div id={id} className={cn('grid min-w-0', compact ? 'gap-1.5' : 'gap-2.5')}>
            {body}
        </div>
    );
    const single = (content: ReactNode) => [{id: 'settings' as const, content}];
    if (selection?.type === 'extraction-point') return single(form(<ExtractionPointFields store={store} />));
    if (selection?.type === 'entry-landing' && project.entryLanding)
        return single(form(<EntryLandingFields store={store} roomId={project.entryLanding.roomId} />));
    if (selection?.type === 'objective') return objectiveSettingsPages(store, selection.id);
    if (selection?.type === 'system-object') return systemObjectSettingsPages(store);
    if (selectedNativeShuttlebox(project, selection)) return single(<NativeShuttleboxSettings store={store} />);
    // 关卡清单详情在 Inspector 自己的生命周期里，左栏收起后仍可编辑。
    if (selection?.type === 'level-row')
        return single(
            levelRowOf(selection, 'reinforcements') !== null ? (
                <NativeAuthoring store={store}>
                    {({project, game, data}) => <ReinforcementsDetail store={store} project={project} game={game} data={data} />}
                </NativeAuthoring>
            ) : null
        );
    if (selection?.type === 'native-event')
        return single(
            <div id="selection-form">
                <MapEventInspector store={store} />
            </div>
        );
    if (selection?.type === 'terminal-command')
        return single(
            <div id="selection-form" className="map-panel-body">
                <MapTerminalInspector store={store} />
            </div>
        );
    if (selection?.type === 'random-item')
        return single(
            <div id="selection-form">
                <RandomItemInspector store={store} />
            </div>
        );
    if (selection?.type === 'model-rule')
        return single(
            <div id="selection-form">
                <ModelRuleInspector store={store} />
            </div>
        );
    if (selection?.type === 'enemy-rule')
        return single(
            <div id="selection-form">
                <EnemyRuleInspector store={store} />
            </div>
        );
    if (selection?.type === 'enemy-budget') {
        const zone = project.zones.find(zone => zone.enemies.some(row => row.id === selection.id)),
            budget = zone?.enemies.find(row => row.id === selection.id);
        return single(
            zone && budget ? (
                <div id="selection-form">
                    <ZoneBudgetRow store={store} zone={zone} budget={budget} candidates={enemyCandidatesForMap(project, null)} />
                </div>
            ) : null
        );
    }
    if (selection?.type === 'terminal' && store.selectedTerminal() && project.zones.some(row => row.id === selection.roomId))
        return single(form(<MapTerminalInspector store={store} />));
    if (selection?.type === 'trigger-zone' && (project.triggerZones ?? []).some(row => row.id === selection.id))
        return triggerZonePages.map((page, index) => ({
            id: page,
            content: form(<TriggerZoneForm store={store} page={page} />, index ? 'selection-form-' + page : undefined, true)
        }));
    if (selection?.type === 'interaction-point' && (project.interactionPoints ?? []).some(row => row.id === selection.id))
        return single(form(<InteractionPointForm store={store} />));
    if (selection?.type === 'model' && (project.placedModels ?? []).some(row => row.id === selection.id))
        return single(form(<PlacedModelPanel store={store} />));
    if (selection?.type === 'door' && room && project.doors.some(row => row.id === selection.id))
        return single(form(<DoorSettings store={store} doorId={selection.id} />));
    const bulkhead = selection?.type === 'door' ? bulkheadDoorZone(project, selection.id) : null;
    if (bulkhead)
        return single(
            form(
                <>
                    <BulkheadDoorFields store={store} zoneId={bulkhead} />
                    <SummaryGroup>
                        <DoorAlarmSections store={store} />
                    </SummaryGroup>
                    <DoorMoreSettings store={store} />
                </>
            )
        );
    const zone = selection?.type === 'zone' ? project.zones.find(row => row.id === selection.id) : undefined;
    // 旧 renderInspector 的分支次序：原生区域 → 没有房间 → 钥匙/电池 → 区域 → 房间件 → 敌人 → 门 → 定点物品 → 房间。
    const landing = room?.dimensionLandings?.find(row => row.id === selection?.id);
    const body =
        selection?.type === 'dimension-landing' && room && landing ? (
            <DimensionLandingFields store={store} room={room} landing={landing} />
        ) : selection?.type === 'scan-point' ? (
            <ScanPointForm store={store} />
        ) : selection?.type === 'wave-point' ? (
            <WavePointForm store={store} />
        ) : selection?.type === 'zone' && zone ? (
            <MapZoneSummary
                store={store}
                boundary={
                    <>
                        <ZoneBoundary store={store} zone={zone} />
                        <ZoneAltitudeControls onShift={steps => store.shiftZoneAltitude(zone.id, steps)} />
                    </>
                }
            />
        ) : !room ? (
            <NoRoomForm store={store} />
        ) : selection?.type === 'key' || selection?.type === 'power' ? (
            <RequirementForm store={store} kind={selection.type} id={selection.id} />
        ) : selection?.type === 'enemy' ? (
            <FixedEnemyForm store={store} room={room} />
        ) : selection?.type === 'door' ? (
            <PanelWarning>{t('mapInspector.boundaryDoorMissing')}</PanelWarning>
        ) : selection?.type === 'fixed-item' ? (
            <FixedItemForm store={store} room={room} />
        ) : selection?.type === 'connector' ? (
            <ConnectionForm store={store} room={room} doorwayId={selection.id} />
        ) : (
            <RoomForm store={store} room={room} />
        );
    return single(form(body));
}

/** 移动扫描的一个路线点：在 3D 视图里拖动，或点“放到别处”再点一下目标位置；路线本身在门的扫描设置里改。 */
function ScanPointForm({store}: InspectorProps) {
    useSyncExternalStore(subscribePlacementGround, placementGroundRevision, placementGroundRevision);
    const project = store.doc.project!,
        selection = store.sel.selection!,
        key = parseScanRoutePointId(selection.id);
    const point = key ? scanRoutePoints(project).find(row => scanRoutePointId(row.key) === selection.id)?.point : undefined;
    if (!key || !point) return <PanelWarning>{t('mapShell.scanRoute.missing')}</PanelWarning>;
    const row = project.scanCoverage?.find(entry => entry.puzzle === key.puzzle)?.rows.find(row => row.component === key.component);
    if (key.index === -1)
        return (
            <>
                <p className="map-help">{t('mapInspector.scanAppearance.previewHelp')}</p>
                <ScanAppearanceFields
                    row={row}
                    type={scanPreviewDefaults(project, key.puzzle, key.component)?.id}
                    edit={update =>
                        store.change(draft => {
                            const next = draft.scanCoverage?.find(e => e.puzzle === key.puzzle)?.rows.find(r => r.component === key.component);
                            if (next) update(next);
                        })
                    }
                />
                <ScanPointOrigins store={store} puzzle={key.puzzle} />
            </>
        );
    return (
        <>
            <PropertyRow label={t('mapInspector.scanRoute.room')} help={t('mapInspector.scanRoute.selectedHelp')} width="wide">
                <PropertyText>{roomTitleById(project, store.doc.nativeTemplates, point.roomId) ?? point.roomId}</PropertyText>
            </PropertyRow>
            <ScanPointOrigins store={store} puzzle={key.puzzle} />
            {row?.coverage === 'room' || row?.coverage === 'zone' ? <PanelWarning>{t('mapInspector.scanRoute.membershipNote')}</PanelWarning> : null}
            {row?.route
                ? scanRouteWarnings(project, key.puzzle, row.route)
                      .filter(warning => warning.index === key.index)
                      .map(warning => (
                          <PanelWarning key={warning.code}>
                              {t(`mapInspector.scanRoute.warning.${warning.code}`, {
                                  n: key.index + 1,
                                  room: roomTitleById(project, store.doc.nativeTemplates, point.roomId) ?? point.roomId
                              })}
                          </PanelWarning>
                      ))
                : null}
        </>
    );
}

/** 波次的指定出怪点：在 3D 视图里拖动，或面板头「⋯ › 在 3D 中摆放」再点一下目标位置；波次本身在刷它的那一行上改。 */
function WavePointForm({store}: InspectorProps) {
    const project = store.doc.project!,
        wave = project.waves?.find(row => row.id === store.sel.selection?.id);
    if (!wave || wave.spawn.kind !== 'point') return <PanelWarning>{t('mapShell.waveSpawn.missing')}</PanelWarning>;
    const spawn = wave.spawn;
    return (
        <>
            <PropertyRow label={t('mapShell.waveSpawn.room')} help={t('mapShell.waveSpawn.selectedHelp')} width="wide">
                <PropertyText>{roomTitleById(project, store.doc.nativeTemplates, spawn.roomId) ?? spawn.roomId}</PropertyText>
            </PropertyRow>
            <WavePointOrigins store={store} waveId={wave.id} />
        </>
    );
}

/** 房间选择里的名字用界面显示名，不露原版模板的英文资源名。 */
const shownRooms = (store: InspectorProps['store']) =>
    placementRoomFacts(store.doc.project!).map(row => ({
        ...row,
        name: roomTitle(store.doc.project!, store.doc.project!.rooms.find(room => room.id === row.id)!, store.doc.nativeTemplates)
    }));
/** 触发区的两页：基本（名字、房间、盯谁、阻挡、删除）与形状与位置。删除后回到当前房间。 */
const triggerZonePages = ['basic', 'shape'] as const satisfies readonly InspectorSettingsPageId[];
function TriggerZoneForm({store, page}: InspectorProps & {page: TriggerZonePage}) {
    const project = store.doc.project!,
        zone = (project.triggerZones ?? []).find(row => row.id === store.sel.selection?.id);
    if (!zone) return null;
    return (
        <>
            {page === 'basic' ? <TriggerZoneQuickActions store={store} zone={zone} /> : null}
            <TriggerZonePanel
                page={page}
                zone={zone}
                rooms={shownRooms(store)}
                onChange={next =>
                    store.change(p => {
                        const target = (p.triggerZones ?? []).find(row => row.id === next.id);
                        if (target) Object.assign(target, next);
                    })
                }
            />
        </>
    );
}

/** 按住交互点：一页写完（名字、房间、提示、按住时长、位置与朝向、复制与删除）。它的外观模型在「外观」页。删除后回到当前房间。 */
function InteractionPointForm({store}: InspectorProps) {
    const project = store.doc.project!,
        point = (project.interactionPoints ?? []).find(row => row.id === store.sel.selection?.id);
    if (!point) return null;
    return (
        <>
            <InteractionPointPanel
                point={point}
                rooms={shownRooms(store)}
                placedModels={project.placedModels ?? []}
                issues={interactionPointIssuesOf(project, point.id)}
                onChange={next =>
                    store.change(p => {
                        const target = p.interactionPoints?.find(row => row.id === next.id);
                        if (!target) return;
                        const appearance = next.appearance ? p.placedModels?.find(row => row.id === next.appearance!.placedModelId) : undefined;
                        const moving =
                            appearance &&
                            (appearance.roomId !== next.roomId ||
                                appearance.position.some((value, index) => value !== next.position[index]) ||
                                appearance.rotation.some((value, index) => value !== next.rotation[index]));
                        applyInteractionPointEdit(target, next);
                        if (moving) {
                            appearance.rotation = [...next.rotation];
                            moveInteractionDeviceInto(p, next.id, next.roomId, next.position);
                        }
                    })
                }
            />
        </>
    );
}

/** 还没有可编辑的房间：入口房间必须先由关卡设置选出来。 */
function NoRoomForm({store}: InspectorProps) {
    return <SummaryRow label={t('mapInspector.chooseEntry')} value={tr('requireNativeEntry')} onClick={() => store.replaceEntry()} />;
}

/** 区域边界：父区域。父区域由门和连接算出，只读：要换父区域就把房间接到别处。进入它的那扇门在面板头「⋯」里打开。 */
function ZoneBoundary({store, zone}: {store: MapState; zone: MapZone}) {
    const project = store.doc.project!;
    if (!zone.parentZoneId) return null;
    const parent = project.zones.find(row => row.id === zone.parentZoneId);
    return (
        <PropertyRow
            label={t('mapInspector.parentZone')}
            help={t('mapInspector.boundaryDoorHelp', {from: zoneDisplay(project, parent?.id), to: zoneTitle(project, zone.id)})}
            width="wide"
            data-zone-parent={zone.parentZoneId}
        >
            <PropertyText>{zoneDisplay(project, parent?.id)}</PropertyText>
        </PropertyRow>
    );
}

/** 一把门钥匙的名字与候选区域。门页和单独选中钥匙时使用同一份表单。 */
function KeyRequirementFields({store, id, placement, showZones = true}: {store: MapState; id: string; placement?: ReactNode; showZones?: boolean}) {
    const project = store.doc.project!,
        key = project.pickups.find(row => row.id === id);
    if (!key) return <PanelWarning>{t('mapInspector.requirementMissing')}</PanelWarning>;
    const gates = project.doors
        .filter(row => row.keyId === id)
        .map(row => zoneForDoor(project, row.id))
        .filter((id): id is string => !!id);
    const behind = gates.map(zoneId => zonesBehindDoor(project, zoneId));
    const layouts = gates.map(zoneId => project.zones.find(zone => zone.id === zoneId)?.layoutId);
    const allowed = project.zones.filter(zone => layouts.every(layoutId => zone.layoutId === layoutId) && behind.every(blocked => !blocked.has(zone.id)));
    return (
        <>
            <MapField control="map-inspector.name" value={key.name} onCommit={value => store.command('key.set', {id, name: value})} />
            {placement}
            {showZones ? (
                <>
                    <MapFieldHeading title={mapGroupProps('mapInspector.candidateGenerationZones').title} help={t('mapInspector.keyBehindDoorHelp')} />
                    {allowed.map(zone => (
                        <CheckField
                            key={zone.id}
                            label={zoneTitle(project, zone.id)}
                            checked={key.candidateZoneIds.includes(zone.id)}
                            onCommit={checked =>
                                store.command('key.set', {
                                    id,
                                    zones: checked ? [...key.candidateZoneIds, zone.id] : key.candidateZoneIds.filter(value => value !== zone.id)
                                })
                            }
                        />
                    ))}
                </>
            ) : null}
        </>
    );
}

/** 钥匙或电池：候选生成区域与它的边界门。 */
function RequirementForm({store, kind, id}: {store: MapState; kind: string; id: string}) {
    if (kind === 'key') return <KeyRequirementFields store={store} id={id} />;
    const project = store.doc.project!;
    const door = project.doors.find(row => row.id === id);
    if (!door || !door.power) return <PanelWarning>{t('mapInspector.requirementMissing')}</PanelWarning>;
    const power = door.power;
    return (
        <>
            <MapField
                control="map-inspector.count"
                help={t('mapInspector.eachGateConsumesOneSharedCellThisCountControlsAd')}
                value={power.cellCount}
                onCommit={value => store.command('door.setPower', {door: door.id, cells: value})}
            />
            {power.cellCount ? (
                <>
                    <MapFieldHeading title={mapGroupProps('mapInspector.candidateGenerationZones').title} help={t('mapInspector.requirementPlacement')} />
                    {project.zones.map(candidate => (
                        <CheckField
                            key={candidate.id}
                            label={zoneTitle(project, candidate.id)}
                            checked={power.candidateZoneIds.includes(candidate.id)}
                            onCommit={enabled =>
                                store.command('door.setPower', {
                                    door: door.id,
                                    zones: enabled ? [...power.candidateZoneIds, candidate.id] : power.candidateZoneIds.filter(id => id !== candidate.id)
                                })
                            }
                        />
                    ))}
                </>
            ) : null}
        </>
    );
}

/** 候选生成区域的一句话：区域名列出来，一个都没选就说“无”。 */
const zoneList = (project: MapProject, ids: readonly string[]): string =>
    ids
        .map(id => zoneDisplay(project, id))
        .filter(Boolean)
        .join(', ') || tr('none');

/** 门上的电池需求仍链接到自己的数量与候选区域。钥匙直接在门页编辑。 */
function RequirementLink({store, id, title, detail}: {store: MapState; id: string; title: string; detail: string}) {
    return (
        <ListRow
            data-requirement-open="power"
            icon={<Zap />}
            title={title}
            secondary={detail}
            trailing={<ArrowRight />}
            onClick={() => void store.setSelection({id, type: 'power'})}
        />
    );
}

function RoomForm({store, room}: {store: MapState; room: MapRoom}) {
    // 区域只列网格规则放行的目标，和平面图的"换到别的区域"是同一条规则。
    const project = store.doc.project!,
        legalZones = store.zoneMoveTargets(room.id);
    const grid = store.doc.grid()!,
        availability = roomExitLinkStates(project, grid, grid.rooms.find(row => row.id === room.id)!, store.doc.roomProfile);
    const exits = availability.exits.filter(exit => exit.state !== 'linked');
    const template = room.sourcePrefab ? store.doc.nativeTemplates.find(row => row.sourcePrefab === room.sourcePrefab) : undefined;
    const profile = store.doc.roomProfile(room);
    return (
        <>
            {legalZones.some(id => id !== room.zoneId) && (
                <MapField
                    control="map-inspector.zone"
                    value={room.zoneId}
                    choices={project.zones
                        .filter(row => row.id === room.zoneId || legalZones.includes(row.id))
                        .map(row => [row.id, zoneTitle(project, row.id)] as [string, string])}
                    onCommit={value => {
                        if (value !== room.zoneId) store.moveRoomToZone(room.id, value);
                    }}
                />
            )}
            {(exits.length > 0 || availability.reason) && (
                <MapPanelSection title={t('mapInspector.unconnectedDoorways')} count={exits.length > 1 ? exits.length : undefined} data-room-exits="">
                    {exits.map(exit => {
                        const blocked = exitStateText(exit, profile),
                            link = exit.link,
                            label = t('mapCanvas.exitSide.' + exit.exit.side) + ' · ' + openingLabel(doorwayOpenings(exit.exit.doorway));
                        // 和别的房间门洞对齐的门洞：默认封住，可以在这里改成回环（与连接图的回环弹窗是同一个选择）。
                        if (link) {
                            const other = project.rooms.find(row => row.id === link.roomId);
                            return (
                                <div key={exit.exit.doorway.id} data-room-exit={exit.exit.doorway.id} data-exit-state={exit.state} data-exit-link={link.choice}>
                                    <PropertyRow label={label}>
                                        <RoomLinkToggle value={link.choice} onChange={choice => store.setRoomLink(link, choice)} />
                                    </PropertyRow>
                                    <p className="m-0 text-ui-sm text-fg-3">
                                        {exitLinkText(link.choice, other ? roomTitle(project, other, store.doc.nativeTemplates) : link.roomId)}
                                    </p>
                                </div>
                            );
                        }
                        return (
                            <div key={exit.exit.doorway.id} data-room-exit={exit.exit.doorway.id} data-exit-state={exit.state}>
                                <PropertyRow label={label}>
                                    <Button
                                        size="sm"
                                        variant="secondary"
                                        aria-label={t('mapCanvas.exitAdd')}
                                        disabled={blocked !== null}
                                        aria-describedby={blocked !== null ? `room-exit-reason-${room.id}-${exit.exit.doorway.id}` : undefined}
                                        onClick={() => void store.addRoomFromLibrary({from: {roomId: room.id, doorwayId: exit.exit.doorway.id}})}
                                    >
                                        <DoorOpen />
                                        {t('mapInspector.connectRoom')}
                                    </Button>
                                </PropertyRow>
                                {blocked !== null ? (
                                    <p className="m-0 text-ui-sm text-fg-3" id={`room-exit-reason-${room.id}-${exit.exit.doorway.id}`}>
                                        {blocked}
                                    </p>
                                ) : null}
                            </div>
                        );
                    })}
                    {availability.reason && <p className="m-0 text-ui-sm text-fg-3">{t(layoutReasonKey(availability.reason))}</p>}
                </MapPanelSection>
            )}
            <RoomHeight store={store} room={room} profile={profile} />
            <MapPanelSection title={t('mapInspector.section.roomBasic')} data-room-template-settings="">
                <TagEditor tags={room.tags ?? []} onChange={tags => store.command('room.setTags', {room: room.id, tags})} />
                <div className="grid min-w-0 gap-1.5">
                    <Button
                        size="sm"
                        variant="secondary"
                        className="w-full justify-between"
                        data-replace-room-template=""
                        aria-label={t('map.replacement.action')}
                        title={template ? templateTitle(template) : t('map.replacement.action')}
                        onClick={() => void store.replaceRoomTemplate(room.id)}
                    >
                        <span className="min-w-0 truncate" data-room-template="">
                            {template ? templateTitle(template) : t('map.replacement.action')}
                        </span>
                        <ArrowLeftRight />
                    </Button>
                    {room.reference && Reflect.has(room, 'build') ? (
                        <div className="grid grid-cols-2 gap-1.5">
                            <Button
                                size="sm"
                                variant="secondary"
                                className="w-full"
                                data-upgrade-room-version=""
                                onClick={() => void store.upgradeRoomVersion(room.id)}
                            >
                                {t('map.replacement.upgrade')}
                            </Button>
                            <Button
                                size="sm"
                                variant="secondary"
                                className="w-full"
                                data-edit-room-workshop=""
                                onClick={() => void store.editRoomInWorkshop(room.id)}
                            >
                                {t('map.roomWorkshopEdit')}
                            </Button>
                        </div>
                    ) : null}
                </div>
            </MapPanelSection>

            <details key={room.id} open={room.id === project.entryRoomId} data-room-landing="">
                <summary className="cursor-pointer py-1 text-ui font-semibold text-fg-2 hover:text-fg-1">{t('mapInspector.section.roomLanding')}</summary>
                <div className="grid min-w-0 gap-1.5">
                    <RoomFootprintReview
                        project={project}
                        templates={store.doc.nativeTemplates}
                        roomId={room.id}
                        select={selection => void store.setSelection(selection)}
                    />
                    <DimensionLandingsPanel store={store} room={room} />
                    <EntryLandingFields store={store} roomId={room.id} />
                    <MapGenerationPanel store={store} roomId={room.id} />
                </div>
            </details>
        </>
    );
}

function RoomHeight({store, room, profile}: {store: MapState; room: MapRoom; profile: RoomDoorProfile}) {
    const project = store.doc.project!;
    const showConnectionStyle = !(
        zoneEntryRoom(project, room.zoneId)?.id === room.id && project.doors.some(door => zoneForDoor(project, door.id) === room.zoneId)
    );
    if (!room.tile && !showConnectionStyle) return null;
    return (
        <MapPanelSection title={t('mapInspector.section.roomHeight')} data-room-height="">
            {room.tile ? (
                <>
                    <PropertyRow label={t('mapInspector.roomHeight.title')} help={t('mapInspector.roomHeight.help')}>
                        <HeightStepper
                            label={t('mapInspector.roomHeight.title')}
                            value={roomAltitude(room)}
                            step={roomAltitudeStep(profile)}
                            onCommit={value => store.setRoomAltitude(room.id, value)}
                        />
                    </PropertyRow>
                    {roomDropConnections(project, store.doc.roomProfile)
                        .filter(row => (row.roomId === room.id || row.fromRoomId === room.id) && (row.status !== 'native' || row.delta !== 0))
                        .map(row => {
                            // 对齐只改这间房的高度、不动门洞：量的是进来的那条连接，所以只有被连进来的这间房有按钮。
                            const near = row.roomId === room.id && row.status !== 'native' ? nearestDropTier(project, room, store.doc.roomProfile) : null,
                                target = near && near.gap > 0 ? doorDropAltitude(project, room.id, near.tier, store.doc.roomProfile) : null;
                            return (
                                <p
                                    key={row.roomId}
                                    className="m-0 flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-control bg-panel/60 px-2 py-1.5 text-ui-sm text-fg-2"
                                    role="status"
                                    data-room-drop={row.status}
                                >
                                    <span>
                                        {roomDropText(row)}
                                        {target !== null && near
                                            ? ' ' + t('mapInspector.roomHeight.alignMove', {move: Number(near.gap.toFixed(3)), tier: Math.abs(near.tier)})
                                            : ''}
                                    </span>
                                    {target !== null && (
                                        <Button size="sm" variant="secondary" data-room-align="" onClick={() => store.setRoomAltitude(room.id, target)}>
                                            {t('mapInspector.roomHeight.align')}
                                        </Button>
                                    )}
                                </p>
                            );
                        })}
                </>
            ) : null}
            {/* 区域入口房间的门是一扇区域门，门型在门自己的设置里改（一个设置只在一处）；区域内部的连接只有房间这里能换。 */}
            {showConnectionStyle ? <ConnectionStyleField store={store} room={room} /> : null}
        </MapPanelSection>
    );
}

/** 这间房进来的那扇门（只在选中门时出现）：连接方式决定区域。区内·无门 / 区内·弱门与上游同区；
 *  区域门要再选门型（安全门、顶点门），选定门型才切出新区域，叶子房间和中间房间都一样，门后的房间跟着走。
 *  隔离门通往另一目标层，只在连接房间时选，这里只显示不换。 */
function DoorConnectionField({store, room}: {store: MapState; room: MapRoom}) {
    const kind = room.connection?.kind;
    const [zonePending, setZonePending] = useState(false);
    useEffect(() => setZonePending(false), [room.id, kind]);
    if (!kind) return null;
    const zoneDoor = kind === 'security' || kind === 'apex' || kind === 'bulkhead';
    const connection = zoneDoor || zonePending ? 'zone' : kind;
    const connectionKey = 'map-inspector.connectionField',
        typeKey = 'map-inspector.doorTypeField';
    const fits = (value: string) =>
        value === 'zone'
            ? zoneDoor || store.doorKindFits(room.id, 'security') || store.doorKindFits(room.id, 'apex')
            : store.doorKindFits(room.id, value as ChangeableDoorKind);
    return (
        <>
            <PropertyRow label={mapControlText(connectionKey)} help={mapControlHelp(connectionKey)}>
                <div className="contents" data-map-control={connectionKey}>
                    <ToggleGroup
                        variant="segmented"
                        size="sm"
                        aria-label={mapControlText(connectionKey)}
                        value={[connection]}
                        disabled={kind === 'bulkhead'}
                        onValueChange={next => {
                            const value = next[0];
                            if (!value || value === connection) return;
                            if (value === 'zone') {
                                setZonePending(true);
                                return;
                            }
                            setZonePending(false);
                            void store.setDoorKind(room.id, value as ChangeableDoorKind);
                        }}
                    >
                        {mapControlChoices(connectionKey).map(row => (
                            <ToggleGroupItem key={row.value} value={row.value} data-connection={row.value} disabled={!fits(row.value)}>
                                {row.label}
                            </ToggleGroupItem>
                        ))}
                    </ToggleGroup>
                </div>
            </PropertyRow>
            {connection === 'zone' ? (
                <PropertyRow label={mapControlText(typeKey)} help={mapControlHelp(typeKey)}>
                    <div className="contents" data-map-control={typeKey}>
                        <ToggleGroup
                            variant="segmented"
                            size="sm"
                            aria-label={mapControlText(typeKey)}
                            value={zoneDoor ? [kind] : []}
                            disabled={kind === 'bulkhead'}
                            onValueChange={next => {
                                const value = next[0];
                                if (value && value !== kind) void store.setDoorKind(room.id, value as ChangeableDoorKind);
                            }}
                        >
                            {mapControlChoices(typeKey)
                                .filter(row => row.value !== 'bulkhead' || kind === 'bulkhead')
                                .map(row => (
                                    <ToggleGroupItem
                                        key={row.value}
                                        value={row.value}
                                        data-door-type={row.value}
                                        disabled={row.value !== 'bulkhead' && !fits(row.value)}
                                    >
                                        {row.label}
                                    </ToggleGroupItem>
                                ))}
                        </ToggleGroup>
                    </div>
                </PropertyRow>
            ) : null}
        </>
    );
}

/** 一张连接样式的预览：用预先渲染好的图（build-thumbnails.ts --connection-styles），没有零件可画的样式只留图标。 */
function ConnectionStylePicture({prefab}: {prefab: string}) {
    const src = connectionStyleThumbnails[prefab.toLowerCase()];
    return (
        <span className="grid aspect-[4/3] w-full place-items-center overflow-hidden rounded-key bg-panel text-fg-4">
            {src ? <img src={'/' + src} alt="" loading="lazy" decoding="async" className="size-full object-cover" /> : <DoorOpen className="size-5" />}
        </span>
    );
}

/** 这条连接用哪种样式：默认自动定下一件（导出就用它），也可以钉死所有建筑群里同门型的任意一件。候选多，按建筑群折叠分组、整块限高滚动；
 *  每件旁的提示只说事实，不拦选择；只有会让生成失败的那几件不能点。 */
function ConnectionStyleField({store, room}: {store: MapState; room: MapRoom}) {
    const styles = connectionStyles(store.doc.project!, room.id, store.doc.roomProfile);
    if (!styles?.groups.length) return null;
    const label = t('mapInspector.connectionStyle.label'),
        cleared = connectionClearance(store.doc.project!, room.id, store.doc.roomProfile),
        group = styles.groups.find(group => group.options.some(option => option.prefab === styles.pinned)),
        index = group?.options.findIndex(option => option.prefab === styles.pinned) ?? -1,
        pinnedRow = group?.options[index];
    const tile = (selected: boolean) =>
        cn(
            'grid min-w-0 gap-1 rounded-control border p-1 text-ui-xs text-fg-2 outline-none transition-colors',
            'focus-visible:outline-2 focus-visible:outline-accent',
            selected ? 'border-accent bg-active text-fg-1' : 'border-line hover:bg-hover'
        );
    const choose = (prefab: string | null) => {
        if (prefab !== styles.pinned) store.setConnectionStyle(room.id, prefab);
    };
    return (
        <>
            <Collapsible key={room.id}>
                <PropertyRow label={label} help={t('mapInspector.connectionStyle.help')}>
                    <CollapsibleTrigger className="bg-raised" data-connection-style-toggle="">
                        {group ? group.name + ' · ' + t('mapInspector.connectionStyle.option', {number: index + 1}) : t('mapInspector.connectionStyle.random')}
                    </CollapsibleTrigger>
                </PropertyRow>
                <CollapsibleContent>
                    <div
                        role="radiogroup"
                        aria-label={label}
                        className="grid max-h-[28rem] gap-2 overflow-y-auto pr-1"
                        data-connection-style={styles.pinned ?? 'random'}
                    >
                        <div className="grid grid-cols-3 gap-1.5">
                            <button
                                type="button"
                                role="radio"
                                aria-checked={styles.pinned === null}
                                className={tile(styles.pinned === null)}
                                data-connection-style-option="random"
                                onClick={() => choose(null)}
                            >
                                <span className="grid aspect-[4/3] w-full place-items-center rounded-key bg-panel">
                                    <Wand2 className="size-6" />
                                </span>
                                <span className="truncate text-center">{t('mapInspector.connectionStyle.random')}</span>
                            </button>
                        </div>
                        {styles.groups.map(group => (
                            <div key={group.complex} className="grid gap-1.5" data-connection-style-group={group.complex}>
                                <div className="text-ui-xs text-fg-2">
                                    {t('mapInspector.connectionStyle.group', {name: group.name, count: group.options.length})}
                                </div>
                                <div className="mt-1.5 grid grid-cols-3 gap-1.5">
                                    {group.options.map((option, index) => {
                                        const name = [
                                            t('mapInspector.connectionStyle.option', {number: index + 1}) +
                                                (option.opening ? ' · ' + openingLabel(option.opening) : ''),
                                            option.native ? t('mapInspector.connectionStyle.native') : '',
                                            t('mapInspector.connectionStyle.uses', {count: option.uses}),
                                            option.blocked ?? '',
                                            ...option.hints
                                        ]
                                            .filter(Boolean)
                                            .join('\n');
                                        return (
                                            <button
                                                key={option.prefab}
                                                type="button"
                                                role="radio"
                                                aria-checked={styles.pinned === option.prefab}
                                                aria-label={name}
                                                title={name}
                                                disabled={!!option.blocked}
                                                className={cn(
                                                    tile(styles.pinned === option.prefab),
                                                    styles.pinned === null && styles.settled === option.prefab && 'border-accent/60 text-fg-1',
                                                    option.blocked && 'cursor-not-allowed opacity-40'
                                                )}
                                                data-connection-style-option={option.prefab}
                                                data-connection-style-settled={(styles.pinned === null && styles.settled === option.prefab) || undefined}
                                                onClick={() => choose(option.prefab)}
                                            >
                                                <ConnectionStylePicture prefab={option.prefab} />
                                                <span className="flex min-w-0 items-center justify-center gap-1">
                                                    {option.hints.length || option.blocked ? <TriangleAlert className="size-3 shrink-0 text-warning" /> : null}
                                                    <span className="truncate">{option.opening ? openingLabel(option.opening) : index + 1}</span>
                                                </span>
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        ))}
                    </div>
                </CollapsibleContent>
            </Collapsible>
            {pinnedRow?.hints.length ? (
                <ul className="grid gap-1 text-ui-xs text-warning" data-connection-style-hints="">
                    {pinnedRow.hints.map(hint => (
                        <li key={hint}>{hint}</li>
                    ))}
                </ul>
            ) : null}
            {cleared.some(row => row.removed.length) ? (
                <PropertyRow label={t('mapInspector.connectionStyle.removedLabel')} help={t('mapInspector.connectionStyle.removedHelp')} width="stacked">
                    <ul className="grid gap-1 text-ui-xs text-fg-2" data-connection-removed-parts="">
                        {cleared
                            .filter(row => row.removed.length)
                            .map(row => (
                                <li key={row.roomName}>
                                    {row.roomName}：{row.removed.join('、')}
                                </li>
                            ))}
                    </ul>
                </PropertyRow>
            ) : null}
        </>
    );
}

/** 换一个门洞接：点新门洞看带动了哪些下游房间，确认才改；门型和上游那扇门不变。标了入口的房间没有这一项。 */
function SwapDoorwayField({store, room}: {store: MapState; room: MapRoom}) {
    const [open, setOpen] = useState(false),
        [picked, setPicked] = useState<string | null>(null);
    useEffect(() => {
        setOpen(false);
        setPicked(null);
    }, [room.id, room.connection?.doorwayId]);
    const profile = store.doc.roomProfile(room),
        current = room.connection?.doorwayId,
        others = roomExits(profile).doors.filter(door => door.id !== current && doorwayUse(profile, door.id).enter);
    if (profile.entrance || room.connection?.kind === 'bulkhead' || !others.length || !current) return null;
    if (!open)
        return (
            <Button size="sm" variant="secondary" data-doorway-swap="" onClick={() => setOpen(true)}>
                <DoorOpen />
                {t('mapInspector.swapDoorway')}
            </Button>
        );
    const previews = new Map(others.map(door => [door.id, store.entryDoorwayPreview(room.id, door.id)])),
        preview = picked ? previews.get(picked) : null;
    const usable = others.filter(door => previews.get(door.id)?.ok).map(door => door.id),
        grid = store.doc.grid();
    const moved = preview?.ok
        ? preview.moved.map(id => {
              const row = grid?.rooms.find(item => item.id === id);
              return row ? roomTitle(grid!, row, store.doc.nativeTemplates) : id;
          })
        : [];
    return (
        <div className="grid gap-2" data-doorway-swap-panel="">
            <DoorwayChooser profile={profile} usable={usable} chosen={picked} current={current} onChoose={setPicked} />
            {others
                .filter(door => !usable.includes(door.id))
                .map(door => {
                    const row = previews.get(door.id);
                    return row && !row.ok ? (
                        <p key={door.id} className="m-0 text-ui-sm text-fg-3">
                            {doorwayLabel(profile, door.id)}：{t(layoutReasonKey(row.reason))}
                        </p>
                    ) : null;
                })}
            {preview?.ok ? (
                <p className="m-0 text-ui-sm text-fg-2" role="status" data-doorway-swap-moved={preview.moved.length}>
                    {preview.moved.length
                        ? t('mapInspector.swapDoorwayMoves', {count: preview.moved.length, rooms: moved.join('、')})
                        : t('mapInspector.swapDoorwayNoMoves')}
                </p>
            ) : null}
            <div className="flex gap-2">
                <Button
                    size="sm"
                    variant="default"
                    disabled={!preview?.ok}
                    data-doorway-swap-confirm=""
                    onClick={() => {
                        if (picked) store.setEntryDoorway(room.id, picked);
                    }}
                >
                    {t('mapInspector.swapDoorwayConfirm')}
                </Button>
                <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                        setOpen(false);
                        setPicked(null);
                    }}
                >
                    {t('mapInspector.swapDoorwayCancel')}
                </Button>
            </div>
        </div>
    );
}

/** 房间之间的一个门洞：进来的门（门型、开口、朝向）；空门洞只说朝向与尺寸，接一间房。区域门在门自己的设置里。 */
function ConnectionForm({store, room, doorwayId}: {store: MapState; room: MapRoom; doorwayId: string}) {
    const project = store.doc.project!;
    // 选中的门洞可能是这间房进来的门，也可能是它通往下一间房的门：都落到「进来的那间房」上编辑。
    const child =
        room.connection?.doorwayId === doorwayId
            ? room
            : project.rooms.find(row => row.connection?.fromRoomId === room.id && row.connection.fromDoorwayId === doorwayId);
    const grid = store.doc.grid(),
        gridRoom = grid?.rooms.find(row => row.id === (child?.connection?.fromRoomId ?? room.id));
    const exit =
        grid && gridRoom
            ? roomExitStates(grid, gridRoom, store.doc.roomProfile).exits.find(row => row.exit.doorway.id === (child?.connection?.fromDoorwayId ?? doorwayId))
            : undefined;
    const side = exit ? t('mapCanvas.exitSide.' + exit.exit.side) : '';
    if (!child) {
        const profile = store.doc.roomProfile(room),
            doorway = profile.doors.find(row => row.id === doorwayId);
        // Same reasons as the room page: a doorway not marked as connectable is blocked too.
        const blocked = exit ? exitStateText(exit, profile) : null;
        return (
            <>
                <PropertyRow label={t('mapInspector.connection.side')}>
                    <PropertyText>{[side, openingLabel(doorwayOpenings(doorway))].filter(Boolean).join(' · ')}</PropertyText>
                </PropertyRow>
                {blocked !== null ? (
                    <p className="m-0 text-ui-sm text-fg-3">{blocked}</p>
                ) : (
                    <Button
                        size="sm"
                        variant="secondary"
                        data-connector-attach=""
                        onClick={() => void store.addRoomFromLibrary({from: {roomId: room.id, doorwayId}})}
                    >
                        <DoorOpen />
                        {t('mapInspector.connectRoom')}
                    </Button>
                )}
            </>
        );
    }
    const from = project.rooms.find(row => row.id === child.connection?.fromRoomId);
    const door = (row: MapRoom | undefined, id: string | undefined) => (row && id ? doorwayLabel(store.doc.roomProfile(row), id) : '');
    return (
        <>
            <PropertyRow label={t('mapInspector.connection.side')}>
                <PropertyText>{side || '—'}</PropertyText>
            </PropertyRow>
            <PropertyRow label={t('mapInspector.connection.between')} width="stacked">
                <PropertyText data-connection-doorways="">
                    {[
                        from ? roomTitle(project, from, store.doc.nativeTemplates) + ' · ' + door(from, child.connection?.fromDoorwayId) : '',
                        roomTitle(project, child, store.doc.nativeTemplates) + ' · ' + door(child, child.connection?.doorwayId)
                    ]
                        .filter(Boolean)
                        .join(' → ')}
                </PropertyText>
            </PropertyRow>
            <SwapDoorwayField store={store} room={child} />
            <DoorConnectionField store={store} room={child} />
            <ConnectionStyleField store={store} room={child} />
        </>
    );
}

/** 定点敌人：类型、初始状态、房间与位姿。摆放、复制、删除在面板头「⋯」里。 */
function FixedEnemyForm({store, room, enemyId = store.sel.selection?.id}: {store: MapState; room: MapRoom; enemyId?: string}) {
    const enemy = room.enemySpawns.find(row => row.id === enemyId);
    if (!enemy) return null;
    const intentChoices = fixedEnemyIntentChoices(enemy, store.doc.project!);
    const typeChoices = fixedEnemyTypeChoices(enemy.enemyId);
    const variant = authoredEnemyReference(enemy.typeId),
        typeValue = variant ? 'work:' + variant.id : String(enemy.typeId);
    for (const block of store.doc.project?.native?.blocks ?? []) {
        if (block.type !== 'Enemy') continue;
        const reference = {$ref: 'block' as const, id: block.id};
        if (fixedEnemyProblems({...enemy, typeId: reference}, '', store.doc.project!, room).length) continue;
        typeChoices.push({value: 'work:' + block.id, label: enemyReferenceLabel(store.doc.project, reference)});
    }
    if (variant && !typeChoices.some(choice => choice.value === typeValue))
        typeChoices.push({value: typeValue, label: enemyReferenceLabel(store.doc.project, enemy.typeId)});
    return (
        <>
            <MapPanelSection variant="card" title={t('mapInspector.section.enemyConfig')}>
                <FixedEnemyReview store={store} room={room} enemy={enemy} />
                <MapField
                    control="map-inspector.fixedEnemyType"
                    help={t('mapInspector.fixedEnemyIndependent')}
                    value={typeValue}
                    choices={typeChoices}
                    onCommit={value =>
                        store.change(next => setFixedEnemy(next, enemy.id, {typeId: value.startsWith('work:') ? {$ref: 'block', id: value.slice(5)} : value}))
                    }
                />
                <MapField
                    control="map-inspector.fixedEnemyIntent"
                    value={enemy.intent}
                    choices={intentChoices}
                    onCommit={value => store.change(next => setFixedEnemy(next, enemy.id, {intent: value as MapFixedEnemy['intent']}))}
                />
                {fixedEnemyIsScout(enemy.typeId, store.doc.project!) || enemy.intent === 'scout' ? (
                    <div className="grid min-w-0 gap-1" data-fixed-scout-wave="">
                        <ChoiceField
                            label={t('mapLevel.scoutFixedWaveLabel')}
                            help={t('mapLevel.scoutFixedWaveHelp')}
                            value={enemy.scoutWave ?? ''}
                            choices={[
                                {value: '', label: t('mapLevel.scoutInheritWave')},
                                ...(store.doc.project?.waves ?? []).map(wave => ({value: wave.id, label: wave.name}))
                            ]}
                            onCommit={value => store.change(next => setFixedEnemy(next, enemy.id, {scoutWave: value || null}))}
                        />
                        {enemy.scoutWave ? (
                            <Button size="sm" variant="ghost" className="justify-self-start" onClick={() => chooseReinforcement(store, enemy.scoutWave!)}>
                                {t('mapLevel.scoutJumpWave')}
                            </Button>
                        ) : null}
                    </div>
                ) : null}
            </MapPanelSection>
            <MapPanelSection variant="card" title={t('mapInspector.section.placement')}>
                <MapField
                    control="map-inspector.moveEnemyRoom"
                    value={room.id}
                    choices={roomChoices(store)}
                    onCommit={value => {
                        if (value !== room.id) store.moveEnemy(enemy.id, value);
                    }}
                />
                <MapField
                    control="map-inspector.position"
                    value={enemy.position}
                    onCommit={value =>
                        store.editRoom(room.id, row => {
                            row.enemySpawns.find(item => item.id === enemy.id)!.position = value;
                        })
                    }
                />
                <AdjustInPlace store={store} />
                <RepickGround store={store} />
                <MapField
                    control="map-inspector.yaw"
                    value={enemy.yaw}
                    onCommit={value =>
                        store.editRoom(room.id, row => {
                            row.enemySpawns.find(item => item.id === enemy.id)!.yaw = value;
                        })
                    }
                />
                <ProblemList problems={fixedEnemyProblems(enemy, '', store.doc.project!, room)} />
            </MapPanelSection>
        </>
    );
}

function FixedEnemyReview({store, room, enemy}: {store: MapState; room: MapRoom; enemy: MapFixedEnemy}) {
    const [review, setReview] = useState<{arena: boolean; overlaps: string[] | null; failed: boolean} | null>(null);
    useEffect(() => {
        let active = true;
        setReview(null);
        void (async () => {
            const context = await store.doc.native?.context();
            if (!context) return;
            const arena = requiresSquidArena(placedEnemyBlock(store.doc.project!, enemy, context.data));
            try {
                const overlaps = await enemyPlacementOverlaps(store.doc.project!, room, enemy, context.data, store.doc.catalog);
                if (active) setReview({arena, overlaps, failed: false});
            } catch (error) {
                if (active) {
                    setReview({arena, overlaps: null, failed: true});
                    notify(errorMessage(error), {id: 'map-enemy-bounds'});
                }
            }
        })().catch(error => {
            if (active) {
                setReview({arena: false, overlaps: null, failed: true});
                notify(errorMessage(error), {id: 'map-enemy-bounds'});
            }
        });
        return () => {
            active = false;
        };
    }, [store, room, enemy, store.doc.catalog]);
    return (
        <>
            {review?.arena ? <PanelWarning>{t('mapInspector.squidArenaRequired')}</PanelWarning> : null}
            {review?.overlaps?.length ? <PanelWarning>{t('mapInspector.enemyOverlap', {enemies: review.overlaps.join('、')})}</PanelWarning> : null}
            {review?.failed ? <PanelWarning>{t('mapInspector.enemyBoundsUnavailable')}</PanelWarning> : null}
        </>
    );
}

/** 定点物品（设计 point-placement §8.1）：数量按物品种类的规则，钥匙卡只写目标门。 */
function FixedItemForm({store, room, itemId = store.sel.selection?.id}: {store: MapState; room: MapRoom; itemId?: string}) {
    const project = store.doc.project!,
        item = (room.fixedItems ?? []).find(row => row.id === itemId);
    const [catalogError, setCatalogError] = useState<string | null>(null);
    // 物品表只有原生数据里有：选中一件定点物品时读一次（store 读到后会 emit，这里跟着重画）。
    useEffect(() => {
        if (!store.doc.native || catalogError) return;
        void store.doc.loadItemCatalog().catch(error => setCatalogError(errorMessage(error)));
    }, [store, store.doc.rundown, store.doc.itemCatalog, catalogError]);
    if (!item) return null;
    if (isFixedTaskObject(item))
        return (
            <>
                <MapPanelSection variant="card" title={t('mapInspector.section.itemConfig')}>
                    <TaskObjectForm store={store} room={room} item={item} />
                </MapPanelSection>
                <MapPanelSection variant="card" title={t('mapInspector.section.itemRules')}>
                    <FixedItemRules store={store} room={room} item={item} />
                </MapPanelSection>
            </>
        );
    const source = mapFixedItemConsumable(item, store.doc.consumables);
    const current = source && item.kind === 'item' ? {...item, itemId: source.state.blockId} : item;
    const catalog = source ? [source.entry] : store.doc.itemCatalog,
        rule = fixedItemAmountRule(current, catalog);
    const boxRoom = item.containerId
        ? project.rooms.find(row => row.fixedItems?.some(entry => entry.kind === 'container' && entry.id === item.containerId))
        : undefined;
    // 拾取时的效果：任务物品在目标的阶段里设，其余物品挂一条只听它被拾取的行为。说明在行的悬停提示里。
    const spec =
        (item.kind === 'item' && fixedCollectionItemIds.includes(item.itemId)) || item.kind === 'bulkhead-controller' || item.kind === 'container'
            ? null
            : store.fixedItemSpec(item.id);
    return (
        <>
            <MapPanelSection variant="card" title={t('mapInspector.section.itemConfig')}>
                {item.kind === 'item' && item.itemId === 177 ? <PanelWarning>{t('mapInspector.staticHsuNotPickup')}</PanelWarning> : null}
                {catalogError ? <PanelWarning tone="danger">{t('mapInspector.itemCatalogError', {detail: catalogError})}</PanelWarning> : null}
                {item.kind === 'item' ? (
                    item.objectiveCargo ? (
                        <FixedBatteryCargo item={item} />
                    ) : (
                        <FixedItemSource store={store} room={room} item={item} />
                    )
                ) : null}
                {item.kind === 'container' ? <FixedContainerCargo store={store} room={room} item={item} /> : null}
                {rule ? <FixedItemAmount store={store} room={room} item={item} rule={rule} /> : null}
                {item.kind === 'item' && item.itemId === fogRepellerItemId ? (
                    <CheckField
                        label={t('mapPlacement.item.startsOff')}
                        checked={item.startsOff === true}
                        help={t('mapPlacement.item.startsOffHelp')}
                        onCommit={checked => store.change(next => setFixedItem(next, item.id, {startsOff: checked}))}
                    />
                ) : null}
                {item.kind === 'bulkhead-controller' ? (
                    <>
                        <BulkheadControllerOptions store={store} zoneId={room.zoneId} />
                        <BulkheadControllerKeys store={store} />
                    </>
                ) : null}
                {item.kind === 'container' ? (
                    <ChoiceField
                        label={t('mapPlacement.container.type')}
                        value={item.containerType}
                        choices={[
                            {value: 'box', label: t('mapPlacement.container.box')},
                            {value: 'locker', label: t('mapPlacement.container.locker')}
                        ]}
                        onCommit={value => {
                            if (value === 'box' || value === 'locker') store.change(next => setFixedItem(next, item.id, {containerType: value}));
                        }}
                    />
                ) : null}
                {item.kind === 'container' ? (
                    <CheckField
                        label={t('mapPlacement.container.taskItemsOnly')}
                        checked={item.taskItemsOnly === true}
                        help={t('mapPlacement.container.taskItemsOnlyHelp')}
                        onCommit={checked => store.change(next => setFixedItem(next, item.id, {taskItemsOnly: checked}))}
                    />
                ) : null}
                {item.kind === 'item' || item.kind === 'door-key' ? (
                    <ChoiceField
                        label={t('mapPlacement.container.destination')}
                        value={item.containerId ?? 'none'}
                        help={t('mapPlacement.container.destinationHelp')}
                        choices={[
                            ...(item.kind === 'item' && item.objectiveCargo ? [] : [{value: 'none', label: t('mapPlacement.container.floor')}]),
                            ...project.rooms
                                .filter(row => row.zoneId === room.zoneId)
                                .flatMap(row =>
                                    (row.fixedItems ?? [])
                                        .filter(entry => entry.kind === 'container')
                                        .map((entry, index) => ({
                                            value: entry.id,
                                            label:
                                                t('mapPlacement.container.' + (entry.kind === 'container' ? entry.containerType : 'box')) +
                                                ' ' +
                                                (index + 1) +
                                                ' · ' +
                                                roomTitle(project, row, store.doc.nativeTemplates)
                                        }))
                                ),
                            ...(item.containerId &&
                            !project.rooms.some(
                                row => row.zoneId === room.zoneId && row.fixedItems?.some(entry => entry.kind === 'container' && entry.id === item.containerId)
                            )
                                ? [{value: item.containerId, label: t('mapPlacement.container.unavailable')}]
                                : [])
                        ]}
                        onCommit={value => store.change(next => setFixedItem(next, item.id, {containerId: value === 'none' ? null : value}))}
                    />
                ) : null}
            </MapPanelSection>
            <MapPanelSection variant="card" title={t('mapInspector.section.placement')}>
                <MapField
                    control="map-inspector.moveEnemyRoom.2"
                    value={room.id}
                    choices={item.kind === 'door-key' ? keyRoomChoices(project, store.doc.nativeTemplates, item.doorId) : roomChoices(store)}
                    onCommit={value => {
                        if (value !== room.id) store.moveItem(item.id, value);
                    }}
                />
                {item.containerId === undefined ? (
                    <>
                        <MapField
                            control="map-inspector.position.2"
                            help={t('mapInspector.fixedItemMarkerHelp')}
                            value={item.position}
                            onCommit={value =>
                                store.editRoom(room.id, row => {
                                    row.fixedItems!.find(entry => entry.id === item.id)!.position = value;
                                })
                            }
                        />
                        <AdjustInPlace store={store} room={room} position={item.position} />
                        <div className="flex flex-wrap gap-1.5 [&>*]:flex-1">
                            <RepickGround store={store} />
                            <SlotSnap store={store} room={room} item={item} />
                        </div>
                        <MapField
                            control="map-inspector.yaw.2"
                            value={item.yaw}
                            onCommit={value =>
                                store.editRoom(room.id, row => {
                                    row.fixedItems!.find(entry => entry.id === item.id)!.yaw = value;
                                })
                            }
                        />
                    </>
                ) : (
                    <SummaryRow
                        label={t('mapPlacement.container.locate')}
                        value={t('mapPlacement.container.slotHelp')}
                        disabled={!boxRoom}
                        onClick={() => boxRoom && void store.setSelection({type: 'fixed-item', id: item.containerId!, roomId: boxRoom.id})}
                    />
                )}
            </MapPanelSection>
            <MapPanelSection variant="card" title={t('mapInspector.section.itemRules')}>
                {item.kind === 'item' && fixedCollectionItemIds.includes(item.itemId) ? (
                    <SimpleTooltip label={t('mapInspector.itemPickup.objective')}>
                        <SummaryRow
                            data-item-pickup="objective"
                            label={t('mapInspector.itemPickup.openObjective')}
                            onClick={() => void openCurrentObjective(store, 'when')}
                        />
                    </SimpleTooltip>
                ) : spec ? (
                    <SimpleTooltip label={t('mapInspector.itemPickup.behavior')}>
                        <SummaryRow
                            data-item-pickup="behavior"
                            data-item-pickup-new=""
                            label={t('mapInspector.itemPickup.newBehavior')}
                            onClick={() => void store.openObjectBehavior(spec)}
                        />
                    </SimpleTooltip>
                ) : null}
                <FixedItemRules store={store} room={room} item={item} />
                <ProblemList problems={fixedItemProblems(project, current, catalog)} />
            </MapPanelSection>
        </>
    );
}

/** 每个定点物件都能隐藏原版外观；带放入槽的还能只收作者列出的任务物品（同门钥匙的规则，写在这件物件自己身上）。 */
function FixedItemRules({store, room, item}: {store: MapState; room: MapRoom; item: MapFixedItem}) {
    const edit = (patch: FixedItemPatch) => store.change(next => setFixedItem(next, item.id, patch));
    const items = fixedItemHasReceptacle(item) ? (store.doc.rundown?.carryItems ?? []).filter(row => row.base === 'power-cell' && !row.noInsert) : [];
    return (
        <>
            <CheckField
                label={t('mapInspector.fixedRules.hideBody')}
                help={t(item.kind === 'generator-cluster' ? 'mapInspector.fixedRules.hideClusterHelp' : 'mapInspector.fixedRules.hideBodyHelp')}
                checked={item.hideBody === true}
                onCommit={on => edit({hideBody: on})}
            />
            {items.map(row => {
                const id = mapCarryItemId(row);
                return (
                    <CheckField
                        key={row.id}
                        label={t('mapInspector.fixedRules.accepts', {name: row.name})}
                        help={t('mapInspector.fixedRules.acceptsHelp')}
                        checked={item.accepts?.includes(id) === true}
                        onCommit={on => {
                            const others = (item.accepts ?? []).filter(entry => entry !== id);
                            edit({accepts: on ? [...others, id] : others});
                        }}
                    />
                );
            })}
            {fixedItemHasReceptacle(item) ? (
                <TextField
                    label={t('mapInspector.fixedRules.group')}
                    help={t('mapInspector.fixedRules.groupHelp')}
                    maxLength={256}
                    value={item.group ?? ''}
                    onCommit={group => edit({group: mapObjectGroupName(group) ?? null})}
                />
            ) : null}
        </>
    );
}

const bulkheadOptionLabels = ['main', 'secondary', 'overload'] as const;
/** 隔离门控制器开哪几扇门：主要 / 次要 / 附加三项，每项都写回原版数据（`setBulkheadControllerOption`）。
 *  不能切换的项关掉开关，原因放在悬停提示里；同层项有几个子区域可选时再给一个选择框。 */
function BulkheadControllerOptions({store, zoneId}: {store: MapState; zoneId: string}) {
    const project = store.doc.project!;
    const set = (key: BulkheadTargetLayer, on: boolean, child?: string) => void store.change(next => setBulkheadControllerOption(next, zoneId, key, on, child));
    return (
        <>
            {bulkheadOptionStates(project, zoneId).map(state => {
                const name = bulkheadOptionLabels[state.key],
                    locked = state.reason !== null;
                return (
                    <Fragment key={state.key}>
                        <CheckField
                            label={t('mapInspector.bulkheadOption.' + name)}
                            checked={state.checked}
                            disabled={locked}
                            help={locked ? bulkheadOptionReasonText(state.reason!) : undefined}
                            onCommit={on => set(state.key, on, on ? state.children[0] : undefined)}
                        />
                        {state.checked && state.children.length > 1 ? (
                            <ChoiceField
                                label={t('mapInspector.bulkheadOption.child')}
                                value={state.child ?? ''}
                                choices={state.children.map(id => ({value: id, label: zoneDisplay(project, id)}))}
                                onCommit={id => set(state.key, true, id)}
                            />
                        ) : null}
                    </Fragment>
                );
            })}
        </>
    );
}

/** 任务设备（发电机、HSU、上行终端）：它在任务里是哪一台、放在哪、朝哪。没有数量；每个角色只有一台，所以不能复制。
 *  扫描提醒（游戏的扫描与指引仍在原生成位置）和放错区域的错误都列在下面。 */
function TaskObjectForm({
    store,
    room,
    item
}: {
    store: MapState;
    room: MapRoom;
    item: Extract<MapFixedItem, {kind: 'generator' | 'generator-cluster' | 'hsu' | 'uplink-terminal' | 'download-terminal' | 'terminal'}>;
}) {
    const project = store.doc.project!,
        role = taskObjectRole(project, item);
    const edit = (update: (entry: MapFixedItem) => void) =>
        store.editRoom(room.id, row => {
            update(row.fixedItems!.find(entry => entry.id === item.id)!);
        });
    // 任务角色是一个对话框里的选择：这一行显示当前角色（所在组在悬停提示里），点开换。角色已不存在时值标黄。
    return (
        <>
            {item.kind === 'terminal' ? (
                <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                        const zone = project.zones.find(row => row.id === item.role.zoneId),
                            index = nativeObjects(zone?.nativeFields.TerminalPlacements).findIndex(row => row.authorId === item.role.placementId);
                        if (index >= 0) void store.setSelection({type: 'terminal', id: String(index), roomId: item.role.zoneId});
                    }}
                >
                    {t('mapPlacement.terminalSettings')}
                </Button>
            ) : null}
            <SummaryRow
                data-editor-field={taskObjectRoleField}
                data-task-object-role={role?.key ?? ''}
                label={t('mapShell.place.roleList')}
                value={role ? role.title : t('mapShell.place.roleUnknown')}
                tone={role ? 'default' : 'warn'}
                onClick={() => void changeTaskRole(store, item.id)}
            />
            <MapField
                control="map-inspector.moveEnemyRoom.2"
                value={room.id}
                choices={roomChoices(store)}
                onCommit={value => {
                    if (value !== room.id) store.moveItem(item.id, value);
                }}
            />
            <MapField
                control="map-inspector.position.2"
                value={item.position}
                onCommit={value =>
                    edit(entry => {
                        entry.position = value;
                    })
                }
            />
            <AdjustInPlace store={store} room={room} position={item.position} />
            <RepickGround store={store} />
            <SlotSnap store={store} room={room} item={item} />
            <MapField
                control="map-inspector.yaw.2"
                value={item.yaw}
                onCommit={value =>
                    edit(entry => {
                        entry.yaw = value;
                    })
                }
            />
            <ProblemList problems={fixedItemProblems(project, item, store.doc.itemCatalog)} />
        </>
    );
}

/** 吸附到所在房间的摆放位：只在房间有可读的摆放位时出现；按钮上的数字是这一类可用的摆放位个数。固定摆放本身不要求落在摆放位上。 */
function SlotSnap({store, room, item}: {store: MapState; room: MapRoom; item: MapFixedItem}) {
    const slots = mapRoomSlots(store.doc.project!, room);
    if (!slots) return null;
    const categories = fixedItemSlotCategories(item),
        near = nearestRoomSlot(slots, categories, item.position);
    return (
        <div className="grid min-w-0" data-slot-snap="">
            <Button
                size="sm"
                variant="secondary"
                className="w-full"
                disabled={!near}
                data-slot-snap-button=""
                onClick={() =>
                    near &&
                    store.editRoom(room.id, row => {
                        const target = row.fixedItems!.find(entry => entry.id === item.id)!;
                        target.position = [...near.position];
                        target.yaw = near.yaw;
                    })
                }
            >
                {t('mapInspector.slotSnap', {count: slots.filter(slot => categories.includes(slot.category)).length})}
            </Button>
        </div>
    );
}

/** 重新取地面：不删不重加，同一个对象在 3D 里再点一次地面（或在摆放条里填坐标），身份与挂的行为都不变。 */
function RepickGround({store}: {store: MapState}) {
    return (
        <div className="grid min-w-0" data-repick-ground="">
            <Button size="sm" variant="secondary" className="w-full" data-repick-ground-3d="" onClick={() => store.beginPointPlacement()}>
                {t('map.repickGround3d')}
            </Button>
        </div>
    );
}

/** 位置在 3D 里改（抬头的「在 3D 中选位置」）：这里只在物品不在地面上时给一句不阻断的提示。
 *  敌人不传房间与位置：敌人放在哪里就在哪里生成，连提示也不给。 */
function AdjustInPlace({room, position}: {store: MapState; room?: MapRoom; position?: readonly number[]}) {
    useSyncExternalStore(subscribePlacementGround, placementGroundRevision);
    const hint = room && position && placementGround(room) ? fixedGroundProblem(room, position) : null;
    return hint ? (
        <p role="status" className="m-0 text-ui-sm text-warn" data-ground-hint="">
            {t('mapProject.' + hint)}
        </p>
    ) : null;
}

/** 数量：资源包写满包次数（池比例），消耗品写整数次数；硬边界只有游戏读得进去的那些，原版常见次数写在说明里，超出只提示。 */
function FixedItemAmount({store, room, item, rule}: {store: MapState; room: MapRoom; item: MapFixedItem; rule: FixedItemAmountRule}) {
    if (rule.kind === 'none') return null;
    const commit = (value: number): boolean => {
        if (!fixedItemAmountAllowed(rule, value)) return false;
        return store.change(next => setFixedItem(next, item.id, {amount: value}));
    };
    return (
        <MapField
            control="map-inspector.packUses"
            help={t('mapPlacement.usesUsual', {uses: fixedItemUsesText(rule)})}
            value={rule.kind === 'ratio' ? resourcePackUsesForAmount(item.amount) : item.amount}
            min={0}
            max={maximumFixedItemAmount}
            onCommit={value => commit(rule.kind === 'ratio' ? resourcePackAmountForUses(value) : value)}
        />
    );
}
/** 检查器和 Ctrl+D 只复制当前对象；区域规则与定点预览共用对象命令。 */
export function duplicateSelection(store: MapState): void {
    const selection = store.sel.selection;
    if (selection?.type === 'room') {
        store.duplicateRoom();
        return;
    }
    if (selection && store.doc.project && objectCanCopy(store.doc.project, selection)) {
        void beginObjectCopy(store, selection);
        return;
    }
    store.report(Error(t('mapShell.place.noDuplicate')));
}

function ProblemList({problems}: {problems: readonly FixedPlacementProblem[]}) {
    if (!problems.length) return null;
    return (
        <>
            {problems.map((problem, index) => (
                <PanelWarning data-placement-problem={problem.code} key={problem.code + ':' + problem.path + ':' + index}>
                    {formatIssue(problem, getLanguage())}
                </PanelWarning>
            ))}
        </>
    );
}

/** 门的设置：名字、门型、进入条件直接在页里改（门型是一个下拉，进入条件是几项随条件出现的字段，都不值得开弹窗）；
 *  下面是扫描、扫描位置、门后遭遇的摘要（写在门后那个区域的原生字段上，见 `MapDoorAlarm`，点开是门的宽弹窗）；最后一行是全部原版参数。 */
function DoorSettings({store, doorId}: {store: MapState; doorId: string}) {
    const project = store.doc.project!,
        door = project.doors.find(row => row.id === doorId);
    if (!door) return null;
    const zone = project.zones.find(row => row.id === zoneForDoor(project, door.id));
    const parent = project.zones.find(row => row.id === zone?.parentZoneId);
    const entryRoom = zone ? zoneEntryRoom(project, zone.id) : undefined,
        kind = entryRoom?.connection?.kind;
    return (
        <>
            <MapPanelSection variant="card" title={t('mapInspector.section.doorBasic')}>
                <MapField control="map-inspector.name.3" value={door.name} onCommit={value => store.command('door.rename', {door: door.id, name: value})} />
                {entryRoom && kind ? (
                    <>
                        <DoorConnectionField store={store} room={entryRoom} />
                        <ConnectionStyleField store={store} room={entryRoom} />
                    </>
                ) : null}
            </MapPanelSection>
            <MapPanelSection
                variant="card"
                title={t('mapInspector.section.doorAccess')}
                help={t('mapInspector.boundaryDoorHelp', {
                    from: zoneDisplay(project, parent?.id) || t('mapInspector.rootZone'),
                    to: zoneDisplay(project, zone?.id)
                })}
                data-door-entry={door.id}
            >
                <DoorLockFields store={store} doorId={door.id} />
            </MapPanelSection>
            <SummaryGroup>
                <DoorAlarmSections store={store} />
            </SummaryGroup>
            <DoorMoreSettings store={store} />
        </>
    );
}

/** 门·锁与谜题：进入条件、谁能解锁、钥匙与电池候选生成区域。 */
const keyRoomChoices = (project: MapProject, templates: readonly NativeRoomTemplate[], doorId: string) => {
    const zoneId = zoneForDoor(project, doorId),
        doorZone = project.zones.find(row => row.id === zoneId);
    if (!zoneId || !doorZone) return [];
    const keyId = project.doors.find(row => row.id === doorId)?.keyId;
    const gates = project.doors
        .filter(row => row.id === doorId || (keyId && row.keyId === keyId))
        .map(row => zoneForDoor(project, row.id))
        .filter((id): id is string => !!id);
    const behind = gates.map(gate => zonesBehindDoor(project, gate));
    const locatable = new Set(
        placementRoomFacts(project)
            .filter(placementRoomLocatable)
            .map(room => room.id)
    );
    return project.rooms
        .filter(
            room =>
                locatable.has(room.id) &&
                behind.every(blocked => !blocked.has(room.zoneId)) &&
                gates.every(gate => project.zones.find(zone => zone.id === gate)?.layoutId === doorZone.layoutId) &&
                project.zones.find(zone => zone.id === room.zoneId)?.layoutId === doorZone.layoutId
        )
        .map(room => ({value: room.id, label: roomTitle(project, room, templates)}));
};

function DoorLockFields({store, doorId}: {store: MapState; doorId: string}) {
    const project = store.doc.project!,
        door = project.doors.find(row => row.id === doorId);
    if (!door) return null;
    const zone = project.zones.find(row => row.id === zoneForDoor(project, door.id)),
        parent = project.zones.find(row => row.id === zone?.parentZoneId);
    const key = project.pickups.find(row => row.id === door.keyId);
    const fixed = fixedKeysForDoor(project, door.id).length > 0,
        rooms = keyRoomChoices(project, store.doc.nativeTemplates, door.id);
    // Lock conditions cover a key, power and multi-condition locks (which clear `power`).
    const open = !door.sealed && !doorLockConditions(door).length;
    const setKeyPlacement = (value: string) => {
        if (value === 'random' && fixed)
            store.change(next => {
                for (const room of next.rooms) room.fixedItems = room.fixedItems?.filter(item => item.kind !== 'door-key' || item.doorId !== door.id);
                syncFixedDoorKeyZones(next, door.id);
                const key = next.pickups.find(row => row.id === door.keyId);
                if (key && parent) key.candidateZoneIds = [parent.id];
            });
        if (value === 'fixed' && !fixed) {
            const room = rooms.find(candidate => candidate.value === store.sel.roomId) ?? rooms[0];
            if (!room) return;
            const select: {id: string; type: 'fixed-item'; roomId: string} = {id: '', type: 'fixed-item', roomId: room.value};
            const target = project.rooms.find(row => row.id === room.value);
            if (!target) return;
            // 先放进房间，随后直接进 3D 在真实地面上选点。
            const current = store.beginMoveIntent();
            void roomDropPoint(store, target)
                .then(point => {
                    if (!current()) return;
                    if (
                        store.change(
                            next => {
                                select.id = placeFixedItem(next, room.value, {kind: 'door-key', doorId: door.id}, point);
                            },
                            {select}
                        )
                    )
                        store.beginPointPlacement({created: true});
                })
                .catch(store.report);
        }
    };
    const keyPlacement = (
        <>
            <MapFieldHeading title={t('mapInspector.keyPlacement')} help={t('mapInspector.keyBehindDoorHelp')} />
            <ToggleGroup
                variant="segmented"
                aria-label={t('mapInspector.keyPlacement')}
                className="w-full"
                value={[fixed ? 'fixed' : 'random']}
                onValueChange={values => {
                    if (values[0]) setKeyPlacement(String(values[0]));
                }}
            >
                <ToggleGroupItem value="random">{t('mapShell.randomGeneration')}</ToggleGroupItem>
                <ToggleGroupItem value="fixed" disabled={!rooms.length}>
                    {t('mapShell.fixedPlacement')}
                </ToggleGroupItem>
            </ToggleGroup>
            {!rooms.length ? <p className="m-0 px-1 text-ui-sm text-fg-3">{t('mapInspector.keyFixedRoomUnavailable')}</p> : null}
        </>
    );
    return (
        <>
            <DoorConditions store={store} doorId={door.id} hideTitle />
            {door.keyRequired ? (
                key?.kind === 'key' ? (
                    <>
                        <KeyRequirementFields store={store} id={key.id} placement={keyPlacement} showZones={!fixed} />
                        <FixedKeys store={store} door={door} />
                    </>
                ) : (
                    <PanelWarning>{t('mapInspector.requirementMissing')}</PanelWarning>
                )
            ) : null}
            {door.sealed ? <DoorUnlockSources store={store} doorId={door.id} /> : null}
            {zone && !door.sealed ? <DoorProgressionText store={store} zoneId={zone.id} /> : null}
            {zone ? <DoorGateFields store={store} zone={zone} /> : null}
            {door.power ? (
                <RequirementLink
                    store={store}
                    id={door.id}
                    title={tr('powerCells')}
                    detail={[t('mapShell.powerCells', {count: door.power.cellCount}), zoneList(project, door.power.candidateZoneIds)].join(' · ')}
                />
            ) : null}
        </>
    );
}

/** 门的编号第 3–5 项（扫描、扫描位置、门后遭遇）与触发页的原版门事件。都写在门后那个区域的原生字段上。
 *  触发页里门自己的标准时机（`own`）排在同一张表里原版时机的后面。 */
export function DoorAlarmSections({
    store,
    section = 'settings',
    own,
    ownCount
}: InspectorProps & {section?: 'settings' | 'triggers'; own?: ReactNode; ownCount?: number}) {
    const project = store.doc.project,
        selection = store.sel.selection,
        native = store.doc.native;
    if (!project || selection?.type !== 'door' || !native) return null;
    const zone = project.zones.find(row => row.id === zoneForDoor(project, selection.id));
    const object = bulkheadDoorZone(project, selection.id)
        ? t('mapInspector.bulkhead.name')
        : project.doors.find(row => row.id === selection.id)?.name || tr('selectiondoor');
    return zone ? (
        <MapDoorAlarm
            store={store}
            own={own}
            ownCount={ownCount}
            object={object}
            signal={store.signal}
            project={project}
            zoneId={zone.id}
            section={section}
            loadContext={() => native.context()}
            change={store.change}
            selectRoutePoint={(id, roomId) => {
                closeSummaryDialogs();
                void store.setSelection({id, type: 'scan-point', roomId}).then(ok => {
                    if (!ok) return;
                    if (parseScanRoutePointId(id)?.index === -1) store.show3D();
                    else store.guide('scanRoute', undefined, {label: t('mapShell.guide.placeIn3d'), run: () => store.show3D()});
                });
            }}
            inspect={(layoutId, path) => inspectNativeEvent(store, 'LevelLayout', layoutId, path, zone.id)}
            guide={key => store.guide(key)}
        />
    ) : null;
}

/** 门的「全部原版参数」：设置页最后一行（和字段表是同一份数据，没有第二份）。 */
function DoorMoreSettings({store}: InspectorProps) {
    const project = store.doc.project,
        selection = store.sel.selection;
    if (!project || selection?.type !== 'door') return null;
    const zone = project.zones.find(row => row.id === zoneForDoor(project, selection.id));
    return zone ? (
        <ZoneMoreSettings
            store={store}
            zoneId={zone.id}
            only={bulkheadDoorZone(project, selection.id) ? bulkheadZoneFields : doorZoneFields}
            omit={doorOwnEditors}
        />
    ) : null;
}
/** 隔离门的原版字段：门后根区域里属于门的那几项，加上隔离门控制台扫描的随机种子。 */
const bulkheadZoneFields = [...doorZoneFields, 'BulkheadDCScanSeed'];
/** 门的各页已经有专门编辑器的字段：门型、进入条件与扫描、检查点门、血门、关警报终端和门上各时机（触发页）。「更多原版设置」不再重复列它们。 */
const doorOwnEditors = [
    'SecurityGateToEnter',
    'ProgressionPuzzleToEnter',
    'ChainedPuzzleToEnter',
    'IsCheckpointDoor',
    'ActiveEnemyWave',
    'TurnOffAlarmOnTerminal',
    'TerminalPuzzleZone',
    'EventsOnApproachDoor',
    'EventsOnUnlockDoor',
    'EventsOnOpenDoor',
    'EventsOnDoorScanStart',
    'EventsOnDoorScanDone',
    'EventsOnTerminalDeactivateAlarm'
];

/** 隔离门·基本：没有区域门记录，门就是目标层根区域的入口。去向与所在区域由层设置决定，控制台是开这扇门的那台 DC
 *  （没有时这扇门靠目标、终端命令或行为打开），这里只读并能跳过去。 */
function BulkheadDoorFields({store, zoneId}: {store: MapState; zoneId: string}) {
    const project = store.doc.project!,
        layer = zoneLayer(project, zoneId);
    if (layer !== 1 && layer !== 2) return null;
    const from = bulkheadEntranceZoneId(project, layer),
        controller = bulkheadControllerZoneFor(project, zoneId);
    const zoneRow = (label: string, id: string | null, attr: string) => (
        <SummaryRow
            label={label}
            value={id ? zoneDisplay(project, id) : t('mapInspector.bulkhead.unset')}
            data-bulkhead-link={attr}
            disabled={!id}
            onClick={() => {
                if (id) void store.setSelection({id, type: 'zone'});
            }}
        />
    );
    return (
        <>
            <PropertyRow label={t('mapInspector.bulkhead.leadsTo')} data-bulkhead-layer={layer}>
                <PropertyText>{t('mapInspector.bulkhead.layer' + layer)}</PropertyText>
            </PropertyRow>
            {zoneRow(t('mapInspector.bulkhead.from'), from, 'from')}
            {zoneRow(t('mapInspector.bulkhead.controller'), controller, 'controller')}
            {zoneRow(t('mapInspector.bulkhead.root'), zoneId, 'root')}
        </>
    );
}

/** 这扇门的定点钥匙卡：列出来、点选；创建入口由钥匙放法统一处理。随机放法时没有这一块（放法那一行已经说明了）。 */
function FixedKeys({store, door}: {store: MapState; door: MapDoor}) {
    const project = store.doc.project!,
        keys = fixedKeysForDoor(project, door.id);
    if (!door.keyRequired || !keys.length) return null;
    return (
        <>
            <MapFieldHeading title={t('mapInspector.doorFixedKeys')} />
            <div className={LIST}>
                {keys.map(({roomId, itemId}) => {
                    const room = project.rooms.find(row => row.id === roomId),
                        item = (room?.fixedItems ?? []).find(row => row.id === itemId);
                    return (
                        <ListRow
                            key={itemId}
                            icon={<KeyRound className="text-hue-mechanism" />}
                            title={item ? fixedItemTitle(store, project, item) : itemId}
                            secondary={room ? roomTitle(project, room, store.doc.nativeTemplates) : undefined}
                            trailing={<ArrowRight />}
                            selected={store.sel.selection?.type === 'fixed-item' && store.sel.selection.id === itemId}
                            onClick={() => void store.setSelection({id: itemId, type: 'fixed-item', roomId})}
                        />
                    );
                })}
            </div>
        </>
    );
}
