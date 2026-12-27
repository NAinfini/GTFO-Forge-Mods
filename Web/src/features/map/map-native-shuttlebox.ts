import {nativeObjects, nativeString} from '../../forge/map/map-native-values.ts';
import type {MapProject} from '../../forge/map/map-types.ts';
import type {MapSelection} from './state/map-selection.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {nativeShuttleboxSource} from '../../forge/map/map-native-zone-lists.ts';

/** Imported native requests keep their own author IDs and editor. They are not
 * fixed instances and must not be rewritten as independent system objects. */
export function nativeShuttleboxRows(project: MapProject, zoneId: string) {
    const zone = project.zones.find(row => row.id === zoneId);
    return nativeObjects(zone?.nativeFields.DumbwaiterPlacements).flatMap((entry, index) => {
        const entryId = nativeString(entry.authorId);
        if (!entryId) return [];
        const id = 'native-shuttlebox/' + JSON.stringify([zoneId, entryId]);
        const selection: MapSelection = {type: 'level-row', id, zoneId};
        return [
            {id, entryId, index, zoneId, name: t('mapShell.systemObjects.kinds.shuttlebox') + ' · ' + t('mapPlacement.list.entry', {n: index + 1}), selection}
        ];
    });
}
export function selectedNativeShuttlebox(project: MapProject, selection: MapSelection | null) {
    return selection?.type === 'level-row' && selection.zoneId
        ? nativeShuttleboxRows(project, selection.zoneId).find(row => row.id === selection.id)
        : undefined;
}

/** An explicitly empty native list still replaces the authored system-object source. */
export function hasNativeShuttleboxOverride(project: MapProject, zoneId: string): boolean {
    const zone = project.zones.find(row => row.id === zoneId);
    return !!zone && nativeShuttleboxSource(zone) === 'native';
}
export const isNativeShuttleboxSelection = (selection: MapSelection | null): boolean =>
    selection?.type === 'level-row' && selection.id.startsWith('native-shuttlebox/');
