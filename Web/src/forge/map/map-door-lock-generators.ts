import type {MapObjectAddressSource} from './map-object-address.ts';
import type {MapProject} from './map-types.ts';
import {nativeObjects} from './map-native-values.ts';
import {formatMapObjectAddress, generatorAuthorKey} from '../map-object-address.ts';

export const generatorPlacementSourceId = (id: string) => 'generator-placement:' + id;
export function doorLockGeneratorSources(project: Pick<MapProject, 'zones' | 'rooms'>) {
    return project.zones.flatMap(zone => {
        const rows = nativeObjects(zone.nativeFields.PowerGeneratorPlacements);
        return rows.flatMap((row, index) => {
            if (typeof row.authorId !== 'string' || generatorAuthorKey(row.authorId) === null) return [];
            const fixed = project.rooms
                .flatMap(room => room.fixedItems ?? [])
                .find(
                    item => item.kind === 'generator' && item.role.scope === 'zone' && item.role.zoneId === zone.id && item.role.placementId === row.authorId
                );
            return [
                {
                    id: fixed?.id ?? generatorPlacementSourceId(row.authorId),
                    zoneId: zone.id,
                    placementId: row.authorId,
                    index,
                    count: rows.length,
                    fixed: !!fixed
                }
            ];
        });
    });
}
export function randomGeneratorAddress(source: MapObjectAddressSource, id: string): string | null {
    const row = doorLockGeneratorSources(source.project).find(row => row.id === id && !row.fixed);
    if (!row) return null;
    const zone = source.bindings.zones[row.zoneId],
        layout = zone && source.bindings.layouts[zone.layoutId];
    if (!zone || !layout) return null;
    return formatMapObjectAddress({
        category: 'generator',
        dimension: layout.dimension,
        layer: layout.layer,
        zone: zone.index,
        group: false,
        authorId: row.placementId
    });
}
export function randomGeneratorAddresses(source: MapObjectAddressSource, zoneId: string): string[] {
    return doorLockGeneratorSources(source.project)
        .flatMap(row => (row.zoneId === zoneId && !row.fixed ? [randomGeneratorAddress(source, row.id)!] : []))
        .filter(Boolean);
}
