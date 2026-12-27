import {t} from '../../shared/i18n/i18n.ts';
import {defineDataResource} from '../lib/data-resource.ts';
import {sha256Text} from '../lib/hash.ts';
const evidenceResource = defineDataResource(
    'data/catalogs/map-vanilla-world-object-data.json',
    value => value as {templates: {sourcePrefab: string; objects: VanillaWorldObjectEvidence[]}[]}
);
import {placementRoomLocatable} from './map-room-locators.ts';
import type {MapProject} from './map-types.ts';
import type {NativeBindings} from './map-native-codec.ts';

export type VanillaWorldObjectKind = 'world_event' | 'interact' | 'lookat' | 'animation';
interface VanillaWorldObjectEvidence {
    id: string;
    kind: VanillaWorldObjectKind;
    name: string;
    path: [string, number][];
    component: {file: string; pathId: string};
    ordinal: number;
}
interface VanillaWorldObject {
    objectId: string;
    roomId: string;
    zoneId: string;
    name: string;
    sourcePrefab: string;
    component: VanillaWorldObjectEvidence;
}
interface VanillaWorldObjectAddress {
    category: 'world_event';
    dimension: number;
    layer: number;
    zone: number;
    instanceId: string | null;
    sourcePrefab: string;
    path: [string, number][];
    kind: VanillaWorldObjectKind;
    ordinal: number;
}
/** Serialized component evidence, never a guess from a renderer or prefab name. */
export function vanillaWorldObjects(project: MapProject): VanillaWorldObject[] {
    return project.rooms.flatMap(room => {
        if (room.sourceArea || !room.sourcePrefab) return [];
        const template = evidenceResource.get().templates.find(row => row.sourcePrefab === room.sourcePrefab);
        if (!template) return [];
        return (template.objects as unknown as VanillaWorldObjectEvidence[]).map(component => ({
            objectId: `vanilla:${room.id}:${component.id}`,
            roomId: room.id,
            zoneId: room.zoneId,
            name: `${room.name} · ${t('mapNativeChecks.vanillaObject.' + component.kind)} ${template.objects.filter(row => row.kind === component.kind).findIndex(row => row.id === component.id) + 1}`,
            sourcePrefab: room.sourcePrefab!,
            component
        }));
    });
}
/** Author identity survives room moves; native coordinates are an export projection. */
export function vanillaWorldObjectAddress(project: MapProject, bindings: NativeBindings, objectId: string): string | null {
    const object = vanillaWorldObjects(project).find(row => row.objectId === objectId);
    if (!object) return null;
    const room = project.rooms.find(row => row.id === object.roomId)!,
        binding = bindings.zones[room.zoneId];
    const layout = binding && bindings.layouts[binding.layoutId];
    if (!layout || !binding || !placementRoomLocatable({...room, nativeZone: {dimension: layout.dimension, layer: layout.layer, localIndex: binding.index}}))
        return null;
    const authored = project.native?.layouts.some(row => row.id === project.zones.find(zone => zone.id === room.zoneId)?.layoutId) === true;
    if (!authored && project.rooms.filter(row => row.zoneId === room.zoneId && row.sourcePrefab === room.sourcePrefab).length !== 1) return null;
    return formatVanillaWorldObjectAddress({
        category: 'world_event',
        dimension: layout.dimension,
        layer: layout.layer,
        zone: binding.index,
        instanceId: authored ? room.id : null,
        sourcePrefab: object.sourcePrefab,
        path: object.component.path,
        kind: object.component.kind,
        ordinal: object.component.ordinal
    });
}
/** The first 128 bits of SHA-256 over the identity tuple, the same hash the game computes (VanillaWorldObjects.Encode): short
 *  enough for a log entity however deep the object sits; nothing decodes it, both sides recompute and compare it. */
function formatVanillaWorldObjectAddress(row: VanillaWorldObjectAddress): string {
    const payload = JSON.stringify([row.instanceId, row.sourcePrefab.toUpperCase(), row.path, row.kind, row.ordinal]);
    return `world_event/${row.dimension}/${row.layer}/${row.zone}/v2.${sha256Text(payload).slice(0, 32)}`;
}
/** Whether a literal has the vanilla world object address shape; whether it names an object is decided by recomputing it. */
export function isVanillaWorldObjectAddress(value: unknown): value is string {
    if (typeof value !== 'string') return false;
    const match = /^world_event\/(0|[1-9]\d*)\/([0-2])\/(0|[1-9]\d*)\/v2\.[0-9a-f]{32}$/.exec(value);
    return !!match && [match[1], match[3]].every(n => Number.isSafeInteger(Number(n)) && Number(n) <= 2147483647);
}
