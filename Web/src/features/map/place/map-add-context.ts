import {dismiss} from '../../../shared/ui/toast.tsx';
import {closeSummaryDialogs} from '../map-summary-dialog.ts';
import type {MapState} from '../state/map-state.ts';
import type {PaletteEntry, PlaceMode} from './map-place-actions.tsx';
import type {PlaceCategory} from './map-place-category.ts';

/** Navigation and uncommitted choices only; confirmation owns the transaction. */
export interface MapAddContext {
    zoneId?: string;
    roomId?: string;
    category?: PlaceCategory;
    entry?: PaletteEntry;
    mode?: PlaceMode;
    position?: number[];
    taskRoleKey?: string;
    journey?: {dimensionId: string | null; initialEntryZoneId?: string; selectCreated?: boolean};
    specialPoint?: {kind: 'dimension-landing'; dimensionId: string} | {kind: 'teleport-area'} | {kind: 'respawn-sack'; zoneId: string};
}
export interface MapAddRequest extends MapAddContext {
    token: number;
    documentId: string | null;
    expeditionId: string | null;
}
/** Preserve explicit context. An unselected room never becomes the first room. */
function addContext(store: MapState, context: MapAddContext): MapAddContext {
    const selected = store.sel.selection;
    const selectedRoom = selected?.type === 'room' ? selected.id : selected?.roomId;
    const roomId = context.roomId ?? (context.zoneId ? undefined : selectedRoom);
    const room = store.doc.project?.rooms.find(row => row.id === roomId);
    return {...context, roomId: room?.id, zoneId: context.zoneId ?? room?.zoneId ?? (selected?.type === 'zone' ? selected.id : selected?.zoneId)};
}
export function openAdd(store: MapState, context: MapAddContext = {}): void {
    // 从「整关」或检查器的摘要弹窗里加东西：先关掉那个弹窗，添加对话框不叠在它上面。
    closeSummaryDialogs();
    const {documentId, expeditionId} = store.doc,
        token = ++store.view.addToken;
    void store
        .prepareContextChange()
        .then(ok => {
            if (
                !ok ||
                store.signal.aborted ||
                token !== store.view.addToken ||
                store.doc.documentId !== documentId ||
                store.doc.expeditionId !== expeditionId ||
                !store.doc.project
            )
                return;
            dismiss('map-place-result');
            store.cancelPointPlacement();
            store.revealViewport();
            store.view.addRequest = {...addContext(store, context), token, documentId, expeditionId};
            store.emit();
        })
        .catch(store.report);
}
export function closeAdd(store: MapState): void {
    store.view.addToken++;
    store.view.addRequest = null;
    store.emit();
}
export function addRequestCurrent(store: MapState, request: MapAddRequest): boolean {
    return (
        !store.signal.aborted &&
        store.view.addRequest === request &&
        store.doc.documentId === request.documentId &&
        store.doc.expeditionId === request.expeditionId
    );
}
