import {t} from '../../shared/i18n/i18n.ts';
import {Checkbox} from '../../shared/ui/checkbox.tsx';
import {Collapsible, CollapsibleContent, CollapsibleTrigger} from '../../shared/ui/collapsible.tsx';
import type {ReadyGuideTerrain} from '../../forge/level-guide/guide-terrain.ts';
import type {PublicLevelLayout} from '../../forge/level-guide/guide-layout.ts';
import {layerColor, type MapLocation, type MapMarkerLayer, type MapViewProps} from './map-types.ts';
import {layoutItemKey} from '../../forge/level-guide/guide-layout.ts';
import {guideFixedMarkers, isExitLanding, zoneTitle, type GuideFixedMarker} from './map-model.ts';
import {guideDoorLabel, layoutDoorName, terrainObjectName, terrainPointName} from './map-terrain-details.tsx';
import {adviceIcon, tacticIcons} from './map-symbols.ts';
import {defensePlacements, defensePlacementTitle} from './map-defense.ts';
import {chipName} from './map-facts.ts';
import {zoneSpot} from './map-ground.ts';
import {pairLabel} from './map-dependencies.ts';

const tr = (key: string, values?: Record<string, string | number>) => t('levelGuide.levelGuideMap.' + key, values);
const markerLayers = ['zones', 'doors', 'objectives', 'facilities', 'points', 'tactics'] as const;
export const objectLayer = (object: Pick<ReadyGuideTerrain['objects'][number], 'guideRole'>): MapMarkerLayer =>
    object.guideRole === 'task' ? 'objectives' : 'facilities';
export const pointLayer = (kind: string): MapMarkerLayer => (kind === 'extractionScan' ? 'objectives' : 'points');
type SceneEntry = {id: string; layer: MapMarkerLayer; name: string; zone: string; zoneIds: string[]; dimension: number; position: readonly number[]};
/** 攻略只标推进路线上的门：区域之间的安全门（含隔离门、Apex 门）。开门条件（钥匙卡、警报、血门、电池、终端）全部挂在这些门上；
 *  同一区域里房间之间的普通门（含只能撬或砍的小锁）不标。 */
const isKeyTerrainDoor = (door: Pick<ReadyGuideTerrain['doors'][number], 'kind'>) => door.kind === 'security';
/** 清单与地图同一份固定标记（一个实物一条）；终端与箱柜照列。 */
export function sceneEntries(props: Pick<MapViewProps, 'model'> & {terrain: ReadyGuideTerrain}, visible: ReadonlySet<string>): SceneEntry[] {
    const zoneName = (id: string | null) => {
        const zone = id ? props.model.byAddress.get(id)?.zone : undefined;
        return zone ? zoneTitle(zone) : '';
    };
    const dimension = (id: string | null) => props.terrain.zones.find(zone => zone.id === id)?.dimension ?? 0;
    const fixed = guideFixedMarkers({plan: {terrain: props.terrain}}),
        layout = props.model.layout;
    const tasks = props.terrain.taskLocations,
        missing = new Set(tasks?.missing.map(row => row.itemKey));
    const taskIds = new Set(tasks?.locations.flatMap(row => (row.terrainObjectId ? [row.terrainObjectId] : [])));
    // 门锁发电机的原件由推进条目带门名列出，不再按普通设施重复一条。
    const generatorAt = (position: readonly number[]) =>
        props.model.chips.some(chip => chip.kind === 'generator' && chip.position?.every((value, index) => value === position[index]));
    return [
        ...props.terrain.doors
            .filter(door => isKeyTerrainDoor(door) && door.zoneIds.some(id => id && visible.has(id)))
            .map(door => ({
                id: door.id,
                layer: 'doors' as const,
                name: guideDoorLabel(props.model, door.guideDoor?.address ?? ''),
                zone: zoneName(door.zoneIds[1] ?? door.zoneIds[0]),
                zoneIds: door.zoneIds.filter((id): id is string => id !== null),
                dimension: dimension(door.zoneIds[0] ?? door.zoneIds[1]),
                position: door.position
            })),
        ...[
            ...props.terrain.objects.filter(
                object =>
                    (object.kind === 'terminal' || object.kind === 'container') &&
                    object.guideRole !== 'task' &&
                    object.guideRole !== 'candidate' &&
                    !taskIds.has(object.id)
            ),
            ...fixed.filter(row => 'scale' in row && !generatorAt(row.position))
        ]
            .filter(object => !object.zoneId || visible.has(object.zoneId))
            .map(object => ({
                id: object.id,
                layer: objectLayer(object as ReadyGuideTerrain['objects'][number]),
                name: fixedName(object, layout),
                zone: zoneName(object.zoneId),
                zoneIds: object.zoneId ? [object.zoneId] : [],
                dimension: dimension(object.zoneId),
                position: object.position
            })),
        ...fixed
            .filter(row => !('scale' in row) && row.zoneId && visible.has(row.zoneId))
            .map(point => ({
                id: point.id,
                layer: pointLayer(point.kind),
                name: fixedName(point, layout),
                zone: zoneName(point.zoneId),
                zoneIds: point.zoneId ? [point.zoneId] : [],
                dimension: dimension(point.zoneId),
                position: point.position
            })),
        ...props.model.chips.flatMap(chip => {
            const task = chip.taskLocation;
            if (
                !task ||
                !visible.has(chip.zone) ||
                chip.itemIndex === undefined ||
                missing.has(layoutItemKey(layout.items[chip.itemIndex]!)) ||
                props.model.plan?.terrain.generationId !== props.terrain.generationId ||
                !tasks?.locations.some(
                    row =>
                        row.target === task.target &&
                        row.nativePath === task.nativePath &&
                        row.zoneId === chip.zone &&
                        row.itemKeys.includes(layoutItemKey(layout.items[chip.itemIndex!]!)) &&
                        row.position.every((value, index) => value === task.position[index])
                )
            )
                return [];
            return [
                {
                    id: chip.address,
                    layer: 'objectives' as const,
                    name: chipName(chip, layout.items[chip.itemIndex!]),
                    zone: zoneName(chip.zone),
                    zoneIds: [chip.zone],
                    dimension: dimension(chip.zone),
                    position: task.position
                }
            ];
        }),
        ...progressionEntries(props, visible, zoneName, dimension)
    ];
}
/** 推进物品与门锁发电机：发电机有原件位置时就在原件处（替换同一原件的「发电机」设施名）；随机生成的电池与钥匙只在区域标注点写「在本区随机位置」。
 *  名字带配对编号，和门牌、方块图同一编号。 */
function progressionEntries(
    props: Pick<MapViewProps, 'model'> & {terrain: ReadyGuideTerrain},
    visible: ReadonlySet<string>,
    zoneName: (id: string | null) => string,
    dimension: (id: string | null) => number
): SceneEntry[] {
    const model = props.model,
        layout = model.layout,
        numbers = (chip: {cellNumbers?: number[]}) => (chip.cellNumbers?.length ? ' ' + chip.cellNumbers.map(pairLabel).join('') : '');
    const zoneSpots = new Map(props.terrain.zones.map(zone => [zone.id, zoneSpot(props.terrain, zone)])),
        stacked = new Map<string, number>();
    const near = (zone: string) => {
        const spot = zoneSpots.get(zone),
            order = stacked.get(zone) ?? 0;
        stacked.set(zone, order + 1);
        return spot && [spot[0] + (order + 1) * 1.4, spot[1], spot[2]];
    };
    const keys = model.bulkheadMarkers.flatMap((marker): SceneEntry[] => {
        const position = marker.kind === 'key' && visible.has(marker.zone) ? near(marker.zone) : undefined;
        return position
            ? [
                  {
                      id: marker.address,
                      layer: 'objectives',
                      name: tr('bulkheadKey') + ' · ' + tr(marker.certain ? 'randomInZone' : 'randomCandidate', {zone: zoneName(marker.zone)}),
                      zone: zoneName(marker.zone),
                      zoneIds: [marker.zone],
                      dimension: dimension(marker.zone),
                      position
                  }
              ]
            : [];
    });
    return [
        ...keys,
        ...model.chips.flatMap((chip): SceneEntry[] => {
            if (chip.taskLocation || !visible.has(chip.zone) || chip.kind === 'objective-item') return [];
            const door = chip.doorAddress ? layout.zones.find(zone => zone.door?.address === chip.doorAddress) : undefined;
            const item = chip.itemIndex === undefined ? undefined : layout.items[chip.itemIndex];
            const name =
                chip.kind === 'generator'
                    ? tr('generatorForDoor', {zone: door ? zoneTitle(door) : ''}) + numbers(chip)
                    : chipName(chip, item) +
                      (chip.keyIdentity ? ' ' + chip.keyIdentity.id : numbers(chip)) +
                      ' · ' +
                      tr(chip.certain ? 'randomInZone' : 'randomCandidate', {zone: zoneName(chip.zone)});
            // 同一区域的区域级条目在区域标注点旁沿 x 排开，不叠在一点上。
            const position = chip.position ?? near(chip.zone);
            return position
                ? [{id: chip.address, layer: 'objectives', name, zone: zoneName(chip.zone), zoneIds: [chip.zone], dimension: dimension(chip.zone), position}]
                : [];
        })
    ];
}
/** 固定标记的名字：电梯撤离时撤离区的降落电梯写「降落电梯 · 撤离」。 */
export function fixedName(row: GuideFixedMarker, layout: Pick<PublicLevelLayout, 'extraction'>): string {
    if ('scale' in row) return terrainObjectName(row.kind);
    return isExitLanding(row, layout) ? terrainPointName(row.kind) + ' · ' + terrainPointName('extractionScan') : terrainPointName(row.kind);
}
function TacticLegend({layers}: {layers: readonly string[]}) {
    const Advice = adviceIcon;
    return (
        <Collapsible className="gm-tactic-legend">
            <CollapsibleTrigger>{tr('legend')}</CollapsibleTrigger>
            <CollapsibleContent>
                <ul className="gm-layer-legend">
                    {layers.map(layer => (
                        <li key={layer} data-guide-layer={layer} style={{'--layer': layerColor(layer)} as never}>
                            <span aria-hidden="true" />
                            {tr('layer.' + layer)}
                        </li>
                    ))}
                </ul>
                <p>{tr('tacticLegend')}</p>
                <ul>
                    {(['sneak', 'clear', 'mixed'] as const).map(kind => {
                        const Glyph = tacticIcons[kind];
                        return (
                            <li key={kind} data-tactic={kind}>
                                <Glyph aria-hidden="true" />
                                {t('levelGuide.zoneTactic.' + kind)}
                            </li>
                        );
                    })}
                    <li data-tactic="advice">
                        <Advice aria-hidden="true" />
                        {t('levelGuide.zoneAdvice.sneakRecommended')}
                    </li>
                </ul>
            </CollapsibleContent>
        </Collapsible>
    );
}
export function SceneObjects({
    props,
    terrain,
    hidden,
    onToggle,
    onLocate,
    onSelect
}: {
    props: MapViewProps;
    terrain?: ReadyGuideTerrain;
    hidden: ReadonlySet<MapMarkerLayer>;
    onToggle: (layer: MapMarkerLayer) => void;
    onLocate: (location: MapLocation) => void;
    onSelect: (address: string) => void;
}) {
    const {model} = props,
        visible = new Set(
            model.zones
                .filter(row => props.layers.includes(row.zone.layer) && (props.dimension === undefined || row.zone.dimension === props.dimension))
                .map(row => row.zone.address)
        );
    const native = terrain ? sceneEntries({model, terrain}, visible) : [];
    const rows: {id: string; layer: MapMarkerLayer; name: string; zoneIds: string[]; focus?: string; locate?: MapLocation}[] = [
        ...model.zones
            .filter(row => visible.has(row.zone.address))
            .map(row => ({
                id: row.zone.address,
                layer: 'zones' as const,
                name: zoneTitle(row.zone),
                zoneIds: [row.zone.address],
                locate: terrain?.zones.some(zone => zone.id === row.zone.address)
                    ? {id: row.zone.address, dimension: row.zone.dimension, position: terrain.zones.find(zone => zone.id === row.zone.address)!.center}
                    : undefined
            })),
        // A door is listed under both of its zones, so its row also says which zone it leads into.
        ...native.map(row => {
            const door = row.layer === 'doors' ? terrain?.doors.find(entry => entry.id === row.id) : undefined;
            return {
                ...row,
                ...(door ? {name: guideDoorLabel(model, door.guideDoor?.address ?? '', true)} : {}),
                locate: {id: row.id, dimension: row.dimension, position: row.position}
            };
        }),
        ...(!terrain
            ? [
                  ...[...model.doors.values()]
                      .filter(row => visible.has(row.zone) || (!!row.parent && visible.has(row.parent)))
                      .map(row => ({
                          id: row.address,
                          layer: 'doors' as const,
                          name: layoutDoorName(model, row.address),
                          zoneIds: [row.zone, ...(row.parent ? [row.parent] : [])]
                      })),
                  ...model.mechanisms
                      .filter(row => visible.has(row.zone))
                      .map(row => ({id: row.address, layer: 'facilities' as const, name: tr('terrainObject.terminal'), zoneIds: [row.zone]}))
              ]
            : []),
        ...defensePlacements(terrain, model.layout.zones, props.defense ?? [], visible).placements.map(row => ({
            id: row.id,
            layer: 'tactics' as const,
            name: defensePlacementTitle(model, row),
            focus: row.marker.door,
            zoneIds: row.marker.side ? [row.marker.side] : model.doors.has(row.marker.door) ? [model.doors.get(row.marker.door)!.zone] : [],
            locate: {id: row.id, dimension: row.dimension, position: [-row.at.x, row.at.y, row.at.z]}
        })),
        ...unplacedRows(model, terrain, visible)
    ];
    const door = terrain?.doors.find(row => row.guideDoor?.address === props.focus);
    const focused = rows.find(row => row.id === (door?.id ?? props.focus)),
        step = props.steps.find(row => row.key === props.activeStep);
    const current = new Set(focused?.zoneIds ?? step?.zones ?? []),
        context = [...current].sort().join('|');
    const groups = [
        ...model.zones.filter(row => visible.has(row.zone.address)).map(row => ({id: row.zone.address, name: zoneTitle(row.zone)})),
        {id: '', name: t('guideScene.sharedArea')}
    ];
    return (
        <div className="gm-scene-content">
            <fieldset className="gm-scene-filters">
                <legend className="sr-only">{tr('markerLayers')}</legend>
                {markerLayers.map(layer => (
                    <label key={layer}>
                        <Checkbox checked={!hidden.has(layer)} onCheckedChange={() => onToggle(layer)} />
                        {tr('markerLayer.' + layer)}
                    </label>
                ))}
            </fieldset>
            <TacticLegend layers={[...new Set(model.zones.map(row => row.zone.layer))]} />
            {groups.map(group => {
                const entries = rows.filter(row => (group.id ? row.zoneIds.includes(group.id) : !row.zoneIds.length));
                if (!entries.length) return null;
                return (
                    <Collapsible key={context + '|' + group.id} defaultOpen={current.has(group.id)} className="gm-scene-group">
                        <CollapsibleTrigger>
                            {group.name} · {entries.length}
                        </CollapsibleTrigger>
                        <CollapsibleContent>
                            <ul>
                                {entries.map(row => (
                                    <li key={row.id}>
                                        <button
                                            type="button"
                                            data-guide-object={row.id}
                                            data-marker-layer={row.layer}
                                            disabled={hidden.has(row.layer)}
                                            title={hidden.has(row.layer) ? tr('hiddenObjectHelp') : undefined}
                                            onClick={() => {
                                                if (row.locate) onLocate(row.locate);
                                                onSelect(row.focus ?? row.locate?.id ?? row.id);
                                            }}
                                        >
                                            <span>{row.name}</span>
                                            <small>{tr('markerLayer.' + row.layer)}</small>
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        </CollapsibleContent>
                    </Collapsible>
                );
            })}
        </div>
    );
}
/** 没有实机位置的目标物件在每个候选区的分组里写「在 X 随机位置 / 候选区之一」；没有候选区的隔离钥匙写「位置随机」，归共享区。
 *  电池、钥匙卡与有候选区的隔离钥匙已由推进条目列在区域分组里。 */
function unplacedRows(model: MapViewProps['model'], terrain: ReadyGuideTerrain | undefined, visible: ReadonlySet<string>) {
    const tasks = terrain?.taskLocations,
        zoneName = (id: string) => {
            const zone = model.byAddress.get(id)?.zone;
            return zone ? zoneTitle(zone) : id;
        };
    const objectives = model.layout.items.flatMap((item, index) => {
        if (!item.target.startsWith('objective/') || item.kind === 'keycard' || item.kind === 'power-cell') return [];
        const key = layoutItemKey(item);
        if (!tasks?.missing.some(row => row.itemKey === key) && tasks?.locations.some(row => row.target === item.target && row.itemKeys.includes(key)))
            return [];
        const name = item.objectiveKind ? tr('object.' + item.objectiveKind) : item.item?.name || t('levelGuide.item.kind.' + item.kind);
        return item.zones
            .filter(zone => visible.has(zone))
            .map(zone => ({
                id: `unplaced/${index}/${zone}`,
                layer: 'objectives' as const,
                zoneIds: [zone],
                name: name + ' · ' + tr(item.zones.length === 1 ? 'randomInZone' : 'randomCandidate', {zone: zoneName(zone)})
            }));
    });
    const keys = model.layout.bulkheads.keys.flatMap((key, index) =>
        key.zones.length
            ? []
            : [{id: `unplaced/bulkhead/${index}`, layer: 'objectives' as const, zoneIds: [], name: tr('bulkheadKey') + ' · ' + tr('randomSpot')}]
    );
    return [...objectives, ...keys];
}
