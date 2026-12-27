import {vanillaWorldObjects, type VanillaWorldObjectKind} from './map-vanilla-world-objects.ts';
import type {LevelObjectSpec} from './map-level-objects.ts';
import {mapObjectIdentities, type MapObjectAddressSource} from './map-object-address.ts';
import {formatMapObjectReference, type MapObjectCategory} from '../map-object-address.ts';
import {bindNativeTerminals, nativeZoneCoordinates} from './map-native-authoring.ts';
import type {NativeBindings} from './map-native-codec.ts';
import {zoneOrder} from './map-zone-tree.ts';
import {zoneTitle} from './map-zone-alias.ts';
import {dimensionName} from './map-dimensions.ts';
import {parseTerminalObjectTarget} from './map-level-objects.ts';
import type {MapProject, MapRoom} from './map-types.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {authoredWeakDoorRoom} from './map-weak-door.ts';
import {interiorDoorDefinitions} from './map-interior-doors.ts';

/** Coordinates belong to the current export projection, not to saved references. */
export function authoringAddressSource(project: MapProject): MapObjectAddressSource {
    const bindings: NativeBindings = {layouts: {}, zones: {}, blocks: {}, dimensions: {}};
    for (const [zoneId, row] of nativeZoneCoordinates(project, {moduleOrder: zoneOrder(project)})) {
        const layoutId = `address:${row.dimension}:${row.layer}`;
        bindings.layouts[layoutId] = {id: 0, layer: row.layer, dimension: row.dimension};
        bindings.zones[zoneId] = {layoutId, index: row.localIndex};
    }
    bindNativeTerminals(project, bindings);
    return {bindings, project};
}

interface MapObjectChoice {
    /** Stable level/category/object reference; the saved name is only for later diagnostics. */
    address: string;
    objectId: string;
    category: MapObjectCategory;
    zone: string;
    zoneId: string;
    layer?: 0 | 1 | 2;
    dimension?: string;
    terminal?: number;
    name?: string;
    serial?: number;
    doorKind?: 'weak' | 'security';
    hasScan?: boolean;
    vanillaKind?: VanillaWorldObjectKind;
    item?: {itemId: number} | {door: string};
}

/** Labels follow the object's current location; selection follows its creation identity. */
export function mapObjectChoices(
    project: MapProject,
    {
        vanilla = false,
        roomName = room => room.name
    }: {vanilla?: boolean; /** 房间给玩家看的名字；缺省退回工程里存的房间名。 */ roomName?: (room: MapRoom) => string} = {}
): MapObjectChoice[] {
    const source = authoringAddressSource(project),
        order = zoneOrder(project),
        worldObjects = vanillaWorldObjects(project),
        interiorDoors = new Map(interiorDoorDefinitions(project).map(row => [row.objectId, row]));
    const rows = mapObjectIdentities(source)
        .filter(row => vanilla || !row.objectId.startsWith('vanilla:'))
        .sort((a, b) => order.indexOf(a.zoneId) - order.indexOf(b.zoneId));
    return rows.map(row => {
        const {category, objectId, zoneId} = row,
            zone = zoneTitle(project, zoneId);
        const owner = project.zones.find(value => value.id === zoneId),
            layout = project.native?.layouts.find(value => value.id === owner?.layoutId);
        const itemRoom = project.rooms.find(room => room.fixedItems?.some(item => item.id === objectId));
        const item = itemRoom?.fixedItems?.find(item => item.id === objectId);
        const enemyRoom = category === 'enemy' ? project.rooms.find(room => room.enemySpawns.some(enemy => enemy.id === objectId)) : undefined;
        const enemy = enemyRoom?.enemySpawns.find(enemy => enemy.id === objectId);
        // 终端按它放在哪间房区分（同一区里几台终端的号码之外，作者认得出房间名）。
        const terminalRoom =
            category === 'terminal'
                ? project.rooms.find(room =>
                      room.fixedItems?.some(value => value.kind === 'terminal' && value.role.zoneId === zoneId && value.role.placementId === objectId)
                  )
                : undefined;
        const room = itemRoom ?? enemyRoom ?? terminalRoom;
        const worldObject = worldObjects.find(object => object.objectId === objectId);
        const registered = project.levelObjects.find(value => value.category === category && (value.id === objectId || value.target === objectId));
        const terminal = category === 'terminal' ? parseTerminalObjectTarget(project, objectId) : null;
        const endpoint =
            category === 'extraction'
                ? t(objectId.startsWith('elevator:') ? 'mapPackageUi.mapObjectExtractionElevator' : 'mapPackageUi.mapObjectExtractionExit')
                : undefined;
        const weak = category === 'door' ? authoredWeakDoorRoom(project, objectId) : null;
        const interior = category === 'door' ? interiorDoors.get(objectId) : undefined;
        const weakName = weak
            ? t('mapPackageUi.mapObjectWeakDoorConnection', {from: project.rooms.find(value => value.id === weak.connection!.fromRoomId)!.name, to: weak.name})
            : null;
        const name = worldObject
            ? worldObject.name
            : category === 'door'
              ? (weakName ??
                (interior
                    ? `${interior.roomName} · ${interior.connector.name}`
                    : (project.doors.find(value => value.id === objectId)?.name ?? t('mapInspector.bulkhead.name'))))
              : category === 'trigger_zone'
                ? project.triggerZones?.find(value => value.id === objectId)?.name
                : category === 'interaction_point'
                  ? project.interactionPoints?.find(value => value.id === objectId)?.name
                  : category === 'shuttlebox' || category === 'sentry'
                    ? project.systemObjects?.find(value => value.id === objectId)?.name
                    : category === 'enemy' && enemy
                      ? `${t('map.fixedEnemy')} ${project.rooms.flatMap(value => value.enemySpawns).findIndex(value => value.id === objectId) + 1} · ${enemy.enemyId}`
                      : category === 'generator'
                        ? (registered?.name ??
                          t('mapInspector.placedGeneratorHostName') +
                              ' ' +
                              (rows.filter(value => value.category === 'generator' && value.zoneId === zoneId).findIndex(value => value.objectId === objectId) +
                                  1))
                        : (registered?.name ?? endpoint ?? (room && roomName(room)));
        const savedName = [
            zone,
            name ||
                t(
                    'mapPackageUi.mapObjectCategory' +
                        category.charAt(0).toUpperCase() +
                        category.slice(1).replace(/_(.)/, (_, letter: string) => letter.toUpperCase())
                ),
            terminal ? String(terminal.placementIndex + 1) : undefined
        ]
            .filter(Boolean)
            .join(' · ');
        return {
            address: formatMapObjectReference({levelId: project.id, category, objectId, name: savedName}),
            objectId,
            category,
            zone,
            zoneId,
            ...(category === 'door'
                ? {
                      doorKind: weak || interior ? ('weak' as const) : ('security' as const),
                      hasScan: interior ? false : !weak && !!owner?.nativeFields.ChainedPuzzleToEnter
                  }
                : {}),
            ...(layout ? {layer: layout.layer} : {}),
            ...(layout?.dimensionId ? {dimension: dimensionName(project, layout.dimensionId)} : {}),
            ...(worldObject ? {vanillaKind: worldObject.component.kind} : {}),
            ...(name ? {name} : {}),
            ...(terminal ? {terminal: terminal.placementIndex + 1} : {}),
            ...(registered?.locator ? {serial: registered.locator.serial} : {}),
            ...(item?.kind === 'item'
                ? {item: {itemId: item.itemId}}
                : item?.kind === 'door-key'
                  ? {item: {door: project.doors.find(value => value.id === item.doorId)?.name ?? item.doorId}}
                  : {})
        };
    });
}
/** 一个可选对象作为具名对象的写法：放下机关、挂行为都从它新建具名行。 */
export const mapObjectChoiceSpec = (row: MapObjectChoice): LevelObjectSpec => ({
    category: row.category as LevelObjectSpec['category'],
    target: row.objectId,
    name: [row.zone, row.name].filter(Boolean).join(' · '),
    ...(row.serial !== undefined ? {locator: {zoneId: row.zoneId, serial: row.serial}} : {})
});
