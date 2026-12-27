import type {MapState} from '../state/map-state.ts';
import {sameSelection} from '../state/map-selection.ts';
import {nativeProgressionSelection, type MapCheckObject} from '../level/map-native-progression-selection.ts';
import {notify} from '../../../shared/ui/toast.tsx';
import {t} from '../../../shared/i18n/i18n.ts';
export {progressionObjectForSelection, progressionObjectForProblemField} from '../level/map-native-progression-selection.ts';

/** Resolve after the dialog commits drafts, never carry a terminal ordinal across that await. */
export async function locateProgression(state: MapState, object: MapCheckObject, close?: () => void | Promise<boolean>): Promise<boolean> {
    const {documentId, expeditionId} = state.doc;
    if ((await close?.()) === false || state.closed || state.doc.documentId !== documentId || state.doc.expeditionId !== expeditionId) return false;
    const project = state.doc.project,
        selection = project && nativeProgressionSelection(project, object);
    if (!selection) {
        notify(t('mapLocate.objectUnavailable'), {id: 'map-locate-unavailable'});
        return false;
    }
    if (!(await state.setSelection(selection, {revealInspector: false}))) return false;
    const latest = state.doc.project && nativeProgressionSelection(state.doc.project, object);
    if (
        state.closed ||
        state.doc.documentId !== documentId ||
        state.doc.expeditionId !== expeditionId ||
        !sameSelection(selection, state.sel.selection) ||
        !sameSelection(selection, latest ?? null)
    )
        return false;
    state.revealViewport();
    // Doors need both sides of their opening and keys need all candidate zones visible.
    if (state.sel.scope !== 'map') state.setScope('map');
    else state.view.frameView();
    return true;
}
