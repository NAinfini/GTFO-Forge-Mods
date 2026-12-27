import {useState, type ReactNode} from 'react';
import {
    Box,
    Cpu,
    Crosshair,
    Orbit,
    DoorOpen,
    Flag,
    Globe,
    Hand,
    ImageOff,
    KeyRound,
    Layers3,
    MapPin,
    Package,
    PackageX,
    Scan,
    SquareDashed,
    Terminal,
    Type,
    UsersRound,
    type LucideIcon
} from 'lucide-react';
import {getLanguage, t, localized} from '../../../shared/i18n/i18n.ts';
import {removedResourceLine, useRemovedResources} from '../../../shared/ui/removed-resources.tsx';
import {nativeObjects, nativeString} from '../../../forge/map/map-native-values.ts';
import type {NativeGameData} from '../../../forge/map/map-native-types.ts';
import {dimensionName, dimensionZones} from '../../../forge/map/map-dimensions.ts';
import {bulkheadDoorId, bulkheadDoorZone} from '../../../forge/map/map-zone-tree.ts';
import {zoneLayer} from '../../../forge/map/map-objective-layers.ts';
import {isFixedTaskObject} from '../../../forge/map/map-fixed-task-objects.ts';
import {fixedItemName} from '../../../forge/map/map-fixed-placement.ts';
import type {MapFixedItem, MapProject, MapRoom, MapZone} from '../../../forge/map/map-types.ts';
import {enemyFamilyNames} from '../../../forge/map/map-enemy-candidates.ts';
import type {MapState} from '../state/map-state.ts';
import type {MapSelection} from '../state/map-selection.ts';
import {enemyTitle, authoredEnemyTitle, fixedItemTitle, fixedEnemyIntentChoices} from '../map-object-labels.ts';
import {zoneTitle} from '../../../forge/map/map-zone-alias.ts';
import {systemObjectsOfZone} from '../../../forge/map/map-system-objects.ts';
import {nativeShuttleboxRows, hasNativeShuttleboxOverride} from '../map-native-shuttlebox.ts';
import {mapProblemRows} from '../review/map-problems.ts';
import {mapCarryItemIds} from '../../../forge/map/map-carry-items.ts';
import {mapExportIssueTarget} from '../review/map-export-issues.ts';
import {planObjectives, type PlanObjective} from '../../../forge/map/map-objective-zones.ts';
import {isMissionItem, randomItemRows} from '../../../forge/map/map-spawn-lists.ts';
import {roomTitle} from '../../../forge/map/map-room-title.ts';
import {outlineObjectiveRows} from './map-outline-objectives.ts';
import {randomItemOutlineTarget} from './map-outline-identities.ts';
import {customImageKey, imageDataUrl} from '../../../forge/custom-image.ts';
import type {MapPlacedModel} from '../../../forge/map/map-placed-model.ts';
import {previewImageSource} from '../../../forge/map/map-preview-image.ts';
import {landingTitle} from '../../../forge/map/map-dimension-landings.ts';
import {extractionPoint} from '../../../forge/map/map-extraction.ts';
import {respawnSackCount} from '../../../forge/map/map-respawn-sacks.ts';
import {MapEnemyIcon, MapItemIcon, keycardArtForLabel} from '../map-object-icons.tsx';
import {placedModelPrototypes} from '../../../forge/map/map-placed-model.ts';
import {interactionAppearance} from '../../../forge/map/map-place-objects.ts';
import {openGeneratorPlacementEntry} from '../map-creation-entry-targets.ts';
import {primaryLayerLayout} from '../../../forge/map/map-objective-layers.ts';

type OutlineKind =
    | 'dimension'
    | 'layer'
    | 'zone'
    | 'door'
    | 'room'
    | 'terminal'
    | 'enemy'
    | 'supply'
    | 'mission-item'
    | 'task-object'
    | 'model'
    | 'trigger-zone'
    | 'interaction-point'
    | 'objective'
    | 'objective-location'
    | 'landing'
    | 'sack'
    | 'rule';
/** 树上的一个节点。`id` 在整棵树里唯一；同一对象出现在几处时（任务在几个区域各承担一个角色）`selectionId` 是它们共用的选中身份。 */
export interface OutlineNode {
    id: string;
    kind: OutlineKind;
    label: string;
    icon: ReactNode;
    meta?: string;
    problem?: boolean;
    selectionId?: string;
    dimension?: string | null;
    layer?: 0 | 1 | 2;
    selection?: MapSelection;
    roomId?: string;
    inactive?: boolean;
    navigate?: () => void;
    children?: OutlineNode[];
}

const tr = (key: string, params?: Record<string, unknown>) => t('map.' + key, params as never);
const ts = (key: string, params?: Record<string, unknown>) => t('mapShell.' + key, params as never);
const REALITY = 'dimension:reality';
const KIND_ICON = {
    dimension: Globe,
    layer: Layers3,
    zone: Layers3,
    door: DoorOpen,
    room: Box,
    terminal: Terminal,
    enemy: UsersRound,
    supply: Package,
    'mission-item': KeyRound,
    'task-object': Cpu,
    model: Box,
    'trigger-zone': SquareDashed,
    'interaction-point': Hand,
    objective: Flag,
    'objective-location': Hand,
    landing: MapPin,
    sack: MapPin,
    rule: Scan
} as const;
/** 图标颜色说对象种类（门琥珀、终端青、敌人粉、房间与区域用房间色）；其余种类是中性灰。 */
const KIND_INK: Partial<Record<OutlineKind, string>> = {
    zone: 'text-hue-room',
    room: 'text-hue-room',
    door: 'text-accent-ink',
    terminal: 'text-hue-map',
    enemy: 'text-hue-enemy',
    objective: 'text-objective-main',
    'trigger-zone': 'text-hue-behavior',
    'interaction-point': 'text-hue-behavior',
    supply: 'text-hue-mechanism',
    'mission-item': 'text-hue-mechanism'
};
const icon = (kind: OutlineKind, Icon: LucideIcon = KIND_ICON[kind]) => <Icon className={KIND_INK[kind]} />;
const LAYER_DOT = ['bg-objective-main', 'bg-objective-secondary', 'bg-objective-overload'] as const;
const layerIcon = (layer: 0 | 1 | 2) => <span className={'size-2 rounded-full ' + LAYER_DOT[layer]} />;
const enemyFamilyLabel = (family: string, fallback: string): string => {
    const name = enemyFamilyNames()[family];
    return name ? localized(name) : fallback;
};

function PlacedImageIcon({src}: {src: string}) {
    const [broken, setBroken] = useState(false);
    if (broken) return <ImageOff aria-label={t('mapOutline.brokenImage')} data-placed-image-broken="" />;
    return <img src={src} alt="" className="size-4 rounded-[2px] object-cover" onError={() => setBroken(true)} />;
}

const art = (kind: string) => <MapItemIcon kind={kind} />;
/** 定点物品的预览图：发电机、终端、钥匙卡、物品；没有预览图的类型返回 undefined，沿用类型图标。 */
function fixedItemIcon(project: MapProject, item: MapFixedItem): ReactNode | undefined {
    switch (item.kind) {
        case 'generator':
        case 'generator-cluster':
            return art('generator');
        case 'hsu':
            return art('hsu');
        case 'terminal':
        case 'uplink-terminal':
        case 'download-terminal':
            return art('terminal');
        case 'item':
            return <MapItemIcon itemId={item.itemId} />;
        case 'door-key':
            return art(keycardArtForLabel(project.doors.find(door => door.id === item.doorId)?.name ?? ''));
        default:
            return undefined;
    }
}

export function placedModelIcon(project: MapProject, model: MapPlacedModel) {
    if (model.image?.preview) {
        const src = previewImageSource(model.image.preview);
        return <PlacedImageIcon key={src} src={src} />;
    }
    if (model.image) {
        const image = (project.images ?? []).find(row => customImageKey(row.reference) === customImageKey(model.image!.reference));
        if (image)
            try {
                const src = imageDataUrl(image);
                return <PlacedImageIcon key={src} src={src} />;
            } catch {
                return <ImageOff aria-label={t('mapOutline.brokenImage')} data-placed-image-broken="" />;
            }
        return <ImageOff aria-label={t('mapOutline.brokenImage')} data-placed-image-broken="" />;
    }
    const prototype = model.model
        ? placedModelPrototypes.find(row => row.sourcePath === model.model!.sourcePath)?.id
        : model.source?.kind === 'native'
          ? model.source.resource.id
          : undefined;
    if (prototype) return art(prototype);
    return model.sign ? <Type /> : <PlacedModelSourceIcon model={model} />;
}
/** 模型已被移除时图标换掉，悬停写明。 */
function PlacedModelSourceIcon({model}: {model: MapPlacedModel}) {
    const removed = useRemovedResources(model.source);
    return removed.length ? (
        <PackageX data-placed-model-removed="" role="img" aria-label={removedResourceLine(removed[0]!)}>
            <title>{removedResourceLine(removed[0]!)}</title>
        </PackageX>
    ) : (
        icon('model')
    );
}

function problemNodes(project: MapProject, objectIds: readonly (string | null)[]): Set<string> {
    const marked = new Set<string>();
    for (const objectId of objectIds) {
        const target = mapExportIssueTarget(project, objectId);
        if (!target) continue;
        marked.add(`${target.type}:${target.id}`);
        if (target.zoneId) marked.add(`zone:${target.zoneId}`);
        const room = target.roomId ? project.rooms.find(row => row.id === target.roomId) : undefined;
        if (room) {
            marked.add(`room:${room.id}`);
            marked.add(`zone:${room.zoneId}`);
        }
    }
    return marked;
}
function markProblems(node: OutlineNode, marked: Set<string>): boolean {
    const child = (node.children ?? []).map(row => markProblems(row, marked)).some(Boolean);
    node.problem = !!node.problem || marked.has(node.id) || child;
    return node.problem;
}

function roomNodes(store: MapState, room: MapRoom): OutlineNode[] {
    const project = store.doc.project!,
        children: OutlineNode[] = [];
    const zone = project.zones.find(row => row.id === room.zoneId),
        terminals = nativeObjects(zone?.nativeFields.TerminalPlacements);
    const uses = new Map<string, number>();
    for (const point of project.interactionPoints ?? [])
        if (point.appearance) {
            const id = point.appearance.placedModelId;
            uses.set(id, (uses.get(id) ?? 0) + 1);
        }
    const linkedModels = new Set([...uses].filter(([, count]) => count === 1).map(([id]) => id));
    room.enemySpawns.forEach(enemy =>
        children.push({
            id: `enemy:${enemy.id}`,
            kind: 'enemy',
            icon: <MapEnemyIcon family={enemy.enemyId} />,
            label: enemyTitle(store, enemy),
            meta: fixedEnemyIntentChoices().find(choice => choice.value === enemy.intent)?.label,
            selection: {id: enemy.id, type: 'enemy', roomId: room.id}
        })
    );
    (room.fixedItems ?? [])
        .filter(item => item.kind !== 'terminal' || !terminals.some(entry => entry.authorId === item.role.placementId))
        .forEach(item => {
            const catalog = item.kind === 'item' ? store.doc.itemCatalog?.find(row => row.itemId === item.itemId) : undefined;
            const kind: OutlineKind = isFixedTaskObject(item) ? 'task-object' : catalog && !isMissionItem(catalog) ? 'supply' : 'mission-item';
            children.push({
                id: `fixed-item:${item.id}`,
                kind,
                icon: fixedItemIcon(project, item) ?? icon(kind),
                label: fixedItemTitle(store, project, item),
                selection: {id: item.id, type: 'fixed-item', roomId: room.id}
            });
        });
    terminals.forEach((terminal, index) => {
        if (!(room.fixedItems ?? []).some(item => item.kind === 'terminal' && item.role.placementId === terminal.authorId)) return;
        children.push({
            id: `terminal:${room.zoneId}:${index}`,
            kind: 'terminal',
            icon: art('terminal'),
            label: nativeString(terminal.name) || tr('terminalLabel', {n: index + 1}),
            selection: {id: String(index), type: 'terminal', roomId: room.zoneId}
        });
    });
    (project.placedModels ?? [])
        .filter(model => model.roomId === room.id && !linkedModels.has(model.id))
        .forEach(model =>
            children.push({
                id: `model:${model.id}`,
                kind: 'model',
                icon: placedModelIcon(project, model),
                label: model.name,
                meta: t(model.image ? 'mapPlacedModel.imageBoard' : model.sign ? 'mapOutline.placedTextSign' : 'mapOutline.placedModel'),
                selection: {id: model.id, type: 'model', roomId: room.id}
            })
        );
    (project.triggerZones ?? [])
        .filter(zone => zone.roomId === room.id)
        .forEach(zone =>
            children.push({
                id: `trigger-zone:${zone.id}`,
                kind: 'trigger-zone',
                icon: icon('trigger-zone'),
                label: zone.name,
                selection: {id: zone.id, type: 'trigger-zone', roomId: room.id}
            })
        );
    (project.interactionPoints ?? [])
        .filter(point => (interactionAppearance(project, point.id)?.roomId ?? point.roomId) === room.id)
        .forEach(point => {
            const appearance = interactionAppearance(project, point.id);
            children.push({
                id: `interaction-point:${point.id}`,
                kind: 'interaction-point',
                icon: art('station-control'),
                label: point.name,
                meta: appearance ? t('mapOutline.interactionDevice') : t('mapOutline.missingAppearance'),
                problem: !appearance,
                selection: {id: point.id, type: 'interaction-point', roomId: appearance?.roomId ?? room.id}
            });
        });
    if (extractionPoint(project)?.roomId === room.id)
        children.push({
            id: 'extraction-point:extraction',
            kind: 'landing',
            icon: icon('landing'),
            label: t('mapExtraction.pointName'),
            selection: {id: 'extraction', type: 'extraction-point', roomId: room.id}
        });
    for (const landing of room.dimensionLandings ?? [])
        children.push({
            id: `dimension-landing:${landing.id}`,
            kind: 'landing',
            icon: icon('landing', Orbit),
            label: landingTitle(landing),
            selection: {id: landing.id, type: 'dimension-landing', roomId: room.id}
        });
    for (const sack of room.respawnSacks ?? [])
        children.push({
            id: `sack:${sack.id}`,
            kind: 'sack',
            icon: icon('sack'),
            label: t('mapOutline.respawnSack'),
            meta: sack.variant,
            selection: {id: room.id, type: 'room', roomId: room.id}
        });
    (project.systemObjects ?? [])
        .filter(object => object.roomId === room.id)
        .forEach(object =>
            children.push({
                id: `system-object:${object.id}`,
                kind: 'task-object',
                icon: object.kind === 'shuttlebox' ? art('shuttlebox') : icon('task-object', Crosshair),
                label: object.name,
                meta: ts('systemObjects.kinds.' + object.kind),
                selection: {id: object.id, type: 'system-object', roomId: room.id}
            })
        );
    return children;
}

function zoneNode(store: MapState, zone: MapZone, objectives: readonly PlanObjective[], data: NativeGameData | null): OutlineNode {
    const project = store.doc.project!,
        children: OutlineNode[] = [];
    for (const row of outlineObjectiveRows(objectives, zone.id)) {
        const kind = row.primary ? 'objective' : 'objective-location';
        children.push({
            id: row.id,
            selectionId: row.selectionId,
            kind,
            icon: row.primary
                ? icon('objective')
                : row.role === 'verification-code'
                  ? icon('terminal')
                  : row.role === 'power-cell'
                    ? icon('mission-item')
                    : icon(kind),
            label: row.label,
            selection: {id: row.key, type: 'objective'}
        });
    }
    zone.enemies.forEach(enemy =>
        children.push({
            id: `enemy-budget:${enemy.id}`,
            kind: 'enemy',
            icon: <MapEnemyIcon family={enemy.enemyId} />,
            label:
                authoredEnemyTitle(project, enemy.typeId) ??
                enemyFamilyLabel(enemy.enemyId, store.doc.catalog.find(model => model.familyId === enemy.enemyId)?.name ?? enemy.enemyId),
            meta: t('mapInspector.randomRuleSummary', {count: enemy.count}),
            selection: {id: enemy.id, type: 'enemy-budget', zoneId: zone.id}
        })
    );
    if (respawnSackCount(zone) > 0)
        children.push({
            id: `respawn-rule:${zone.id}`,
            kind: 'rule',
            icon: icon('rule'),
            label: t('mapOutline.randomRespawnSack'),
            meta: t('mapOutline.requestedCount', {count: respawnSackCount(zone)}),
            selection: {id: zone.id, type: 'zone'}
        });
    nativeObjects(zone.nativeFields.PowerGeneratorPlacements).forEach((entry, index) => {
        const placementId = entry.authorId;
        if (typeof placementId !== 'string') return;
        const fixed = project.rooms.some(room =>
            room.fixedItems?.some(
                item => item.kind === 'generator' && item.role.scope === 'zone' && item.role.zoneId === zone.id && item.role.placementId === placementId
            )
        );
        if (fixed) return;
        const id = `generator-placement/${zone.id}/${placementId}`;
        children.push({
            id: `level-row:${id}`,
            kind: 'task-object',
            icon: art('generator'),
            label: t('mapPlacement.generatorRule', {n: index + 1}),
            meta: t('mapOutline.randomMeta'),
            selection: {type: 'level-row', id, zoneId: zone.id},
            navigate: () => void openGeneratorPlacementEntry(store, zone.id, placementId)
        });
    });
    for (const key of project.pickups.filter(row => row.candidateZoneIds.includes(zone.id))) {
        const doors = project.doors.filter(door => door.keyId === key.id).map(door => door.id);
        if (project.rooms.some(room => room.fixedItems?.some(item => item.kind === 'door-key' && doors.includes(item.doorId)))) continue;
        children.push({
            id: `key:${key.id}:${zone.id}`,
            selectionId: `key:${key.id}`,
            kind: 'mission-item',
            icon: art(keycardArtForLabel(key.name)),
            label: key.name,
            meta: ts('randomTaskItem'),
            selection: {type: 'key', id: key.id, zoneId: zone.id}
        });
    }
    for (const door of project.doors.filter(row => row.power?.cellCount && row.power.candidateZoneIds.includes(zone.id))) {
        children.push({
            id: `power:${door.id}:${zone.id}`,
            selectionId: `power:${door.id}`,
            kind: 'mission-item',
            icon: <MapItemIcon itemId={131} />,
            label: t('mapProgression.doorBattery'),
            meta: ts('powerCells', {count: door.power!.cellCount}),
            selection: {type: 'power', id: door.id, zoneId: zone.id}
        });
    }
    if (data)
        randomItemRows(project, zone, data).forEach(item => {
            const catalog = store.doc.itemCatalog?.find(row => row.itemId === item.itemId),
                kind: OutlineKind = catalog && isMissionItem(catalog) ? 'mission-item' : 'supply';
            children.push({
                ...randomItemOutlineTarget(zone.id, item.id),
                kind,
                icon: <MapItemIcon itemId={item.itemId} />,
                label: catalog ? fixedItemName(catalog) : t('mapOutline.unknownItem'),
                meta: t('mapOutline.randomMeta')
            });
        });
    nativeShuttleboxRows(project, zone.id).forEach(row =>
        children.push({
            id: 'level-row:' + row.id,
            kind: 'task-object',
            icon: art('shuttlebox'),
            label: row.name,
            meta: ts('randomGeneration'),
            selection: row.selection
        })
    );
    systemObjectsOfZone(project, zone.id)
        .filter(object => !object.roomId)
        .forEach(object => {
            const inactive = object.kind === 'shuttlebox' && hasNativeShuttleboxOverride(project, zone.id);
            children.push({
                id: `system-object:${object.id}`,
                kind: 'task-object',
                icon: object.kind === 'shuttlebox' ? art('shuttlebox') : icon('task-object', Crosshair),
                inactive,
                label: inactive ? t('mapInspector.shuttleboxInactiveName', {name: object.name}) : object.name,
                meta: ts('systemObjects.kinds.' + object.kind),
                selection: {id: object.id, type: 'system-object', zoneId: zone.id}
            });
        });
    const door = zone.entryDoorId && project.doors.find(row => row.id === zone.entryDoorId);
    if (door)
        children.push({
            id: `door:${door.id}`,
            kind: 'door',
            icon: icon('door'),
            label: door.name || tr('selectiondoor'),
            meta: door.sealed ? tr('sealed') : door.keyRequired ? tr('key') : door.power ? tr('powered') : tr('open'),
            selection: {id: door.id, type: 'door'}
        });
    const bulkheadId = bulkheadDoorId(zone.id);
    if (!door && bulkheadDoorZone(project, bulkheadId))
        children.push({
            id: `door:${bulkheadId}`,
            kind: 'door',
            icon: icon('door'),
            label: t('mapInspector.bulkhead.name'),
            selection: {id: bulkheadId, type: 'door'}
        });
    nativeObjects(zone.nativeFields.TerminalPlacements).forEach((terminal, index) => {
        const fixed = project.rooms
            .filter(room => room.zoneId === zone.id)
            .find(room => (room.fixedItems ?? []).some(item => item.kind === 'terminal' && item.role.placementId === terminal.authorId));
        const node: OutlineNode = {
            id: `terminal:${zone.id}:${index}`,
            kind: 'terminal',
            icon: art('terminal'),
            label: nativeString(terminal?.name) || tr('terminalLabel', {n: index + 1}),
            meta: fixed ? undefined : t('mapOutline.randomMeta'),
            selection: {id: String(index), type: 'terminal', roomId: zone.id}
        };
        if (!fixed) children.push(node);
    });
    nativeObjects(zone.nativeFields.WorldEventChainedPuzzleDatas).forEach((scan, index) => {
        const id = nativeString(scan.authorId);
        if (!id) return;
        children.push({
            id: 'scene-scan:' + id,
            kind: 'task-object',
            icon: <Scan />,
            label: t('mapInspector.resourceBehaviorScanNumber', {n: index + 1}),
            selection: {id: 'scans/' + id, type: 'level-row', zoneId: zone.id}
        });
    });
    // 区域下面先是房间（房间里的东西是房间的下一级），再是属于整个区域的东西（目标、门、随机物、规则）。
    const rooms = project.rooms
        .filter(room => room.zoneId === zone.id)
        .map((room): OutlineNode => {
            const objects = roomNodes(store, room).map(object => ({...object, roomId: object.roomId ?? room.id}));
            return {
                id: `room:${room.id}`,
                kind: 'room',
                icon: icon('room'),
                label: roomTitle(project, room, store.doc.nativeTemplates),
                roomId: room.id,
                meta: objects.length ? String(objects.length) : undefined,
                selection: {id: room.id, type: 'room', roomId: room.id},
                children: objects.length ? objects : undefined
            };
        });
    return {
        id: `zone:${zone.id}`,
        kind: 'zone',
        icon: icon('zone'),
        label: zoneTitle(project, zone.id),
        meta: String(rooms.length),
        selection: {id: zone.id, type: 'zone'},
        children: [...rooms, ...children]
    };
}

const layerNames = ['mapOutline.objectiveLayerMain', 'mapOutline.objectiveLayerSecondary', 'mapOutline.objectiveLayerOverload'] as const;
/** 次要、附加层建好了：关卡打开了这一层，而且这一层有自己的布局。 */
const layerBuilt = (project: MapProject, layer: 0 | 1 | 2) =>
    layer === 0 || (project.native?.levelFields[layer === 1 ? 'SecondaryLayerEnabled' : 'ThirdLayerEnabled'] === true && !!primaryLayerLayout(project, layer));
/** 一个维度里的三层：有区域的层列出它的区域；现实维度里还没建的次要、附加层也列一行「还没建」，点了去「目标与撤离」建。 */
function layerNodes(store: MapState, dimension: string | null, objectives: readonly PlanObjective[], data: NativeGameData | null): OutlineNode[] {
    const project = store.doc.project!,
        zones = dimensionZones(project, dimension),
        key = dimension ?? 'reality';
    return ([0, 1, 2] as const).flatMap((layer): OutlineNode[] => {
        const own = zones.filter(zone => zoneLayer(project, zone.id) === layer);
        if (own.length)
            return [
                {
                    id: `layer:${key}:${layer}`,
                    kind: 'layer',
                    layer,
                    icon: layerIcon(layer),
                    label: t(layerNames[layer]),
                    meta: ts('rooms.zoneCount', {count: own.length}),
                    children: own.map(zone => zoneNode(store, zone, objectives, data))
                }
            ];
        if (dimension || layerBuilt(project, layer)) return [];
        return [
            {
                id: `layer:${key}:${layer}`,
                kind: 'layer',
                layer,
                icon: layerIcon(layer),
                label: t(layerNames[layer]),
                meta: ts('rooms.layerNotBuilt'),
                navigate: () => void store.openLibrary('objectives')
            }
        ];
    });
}

/** 整棵树：维度（只有关卡里另有维度时才分）→ 层 → 区域 → 房间与物件。 */
export function outlineNodes(store: MapState, language: string, data: NativeGameData | null): OutlineNode[] {
    const project = store.doc.project!,
        objectives = planObjectives(project);
    const tree: OutlineNode[] = project.native?.dimensions.length
        ? [
              {id: null as string | null, name: ts('realityDimension')},
              ...project.native.dimensions.map(row => ({id: row.id as string | null, name: dimensionName(project, row.id)}))
          ].map(({id, name}): OutlineNode => {
              const zones = dimensionZones(project, id),
                  rooms = project.rooms.filter(room => zones.some(zone => zone.id === room.zoneId)).length;
              return {
                  id: id ? `dimension:${id}` : REALITY,
                  kind: 'dimension',
                  icon: icon('dimension'),
                  label: name,
                  dimension: id,
                  meta: t('mapOutline.dimensionRooms', {zones: zones.length, count: rooms}),
                  children: layerNodes(store, id, objectives, data)
              };
          })
        : layerNodes(store, null, objectives, data);
    const marked = problemNodes(
        project,
        mapProblemRows(
            project,
            store.doc.nativeTemplates,
            language,
            store.doc.rundown?.roomLibrary,
            undefined,
            undefined,
            undefined,
            undefined,
            mapCarryItemIds(store.doc.rundown?.carryItems)
        ).map(row => row.objectId)
    );
    for (const point of project.interactionPoints ?? [])
        if (point.appearance && marked.has(`model:${point.appearance.placedModelId}`)) marked.add(`interaction-point:${point.id}`);
    for (const node of tree) markProblems(node, marked);
    return tree;
}
