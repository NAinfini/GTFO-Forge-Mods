// Select a read-only view. The export gate/writable producer owns its independent snapshot.
import type {MapRundown} from './map-document.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {rundownLevelSlots} from './map-rundown.ts';
export function selectRundownExport(rundown: MapRundown, expeditionId?: string) {
    const slots = rundownLevelSlots(rundown);
    const result = {...rundown, expeditions: rundown.expeditions.map(entry => ({...entry, exportSlot: slots.get(entry.id)?.index}))};
    if (!result.expeditions.length) throw Error(t('authoringMessages.mapExportSelection.add_an_expedition_before_exporting_e46199'));
    for (const entry of result.expeditions)
        if (entry.exportEnabled !== undefined && typeof entry.exportEnabled !== 'boolean') throw Error('Invalid expedition export selection');
    if (expeditionId !== undefined) {
        const entry = result.expeditions.find(e => e.id === expeditionId);
        if (!entry) throw Error(t('authoringMessages.mapExportSelection.expedition_not_found_94c961'));
        entry.exportEnabled = true;
        result.expeditions = [entry];
    } else result.expeditions = result.expeditions.filter(e => e.exportEnabled !== false);
    if (!result.expeditions.length) throw Error(t('mapExport.noLevels'));
    return result;
}
