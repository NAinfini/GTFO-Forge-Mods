import type {MapState, MapSelection} from '../state/map-state.ts';
import type {MapProject} from '../../../forge/map/map-types.ts';
import type {MapView} from '../../../shared/render/map-view.ts';
import type {RoomBoundary} from '../../../forge/room/room-boundaries.ts';
import {focusTargetOf, doorApproachRoomId} from './map-selection-focus.ts';
import {focusWithClearSight} from './map-focus-camera.ts';
import {notify} from '../../../shared/ui/toast.tsx';
import {t} from '../../../shared/i18n/i18n.ts';

export const exactMapSelection = (selection: MapSelection | null): boolean =>
    !!selection && ['door', 'connector', 'key', 'terminal', 'fixed-item', 'zone', 'room'].includes(selection.type);

export function noLocateGeometry(): void {
    notify(t('mapLocate.noGeometry'), {id: 'map-locate-no-geometry'});
}

/** Frame the requested object together with the room it stands in, so the view shows its surroundings.
 *  `boundaries` are the ones the 3D scene was built from. Missing geometry leaves the camera untouched.
 *  `keepZoomedView`: entering placement does not pull back a camera the author already moved into the placement room. */
export function frameMapSelection(
    current: MapView,
    selection: MapSelection | null,
    source: MapProject,
    store: MapState,
    boundaries: readonly RoomBoundary[],
    keepZoomedView = false
): void {
    const roomId = store.sel.pointPlacement?.roomId ?? (selection?.type === 'room' ? selection.id : null);
    if (roomId) {
        const room = source.rooms.find(row => row.id === roomId);
        if (!room || !store.viewPlacements(source).has(room.id)) {
            noLocateGeometry();
            return;
        }
        if (store.sel.pointPlacement) {
            if (!current.framePlacement(room, keepZoomedView)) noLocateGeometry();
        } else current.frame(room);
        return;
    }
    const target = focusTargetOf(selection, source, store.sel.zoneId, boundaries);
    if (!target) {
        if (exactMapSelection(selection)) noLocateGeometry();
        else current.frame();
        return;
    }
    if (!focusWithClearSight(current, {...target, context: true}, source, doorApproachRoomId(selection, source))) noLocateGeometry();
}
