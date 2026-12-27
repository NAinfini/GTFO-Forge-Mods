import {zoneTitle} from '../../../forge/map/map-zone-alias.ts';
import type {MapState} from './map-state.ts';

/** The zone menu and terminal list share one creation command (`terminal.add`) and selection. */
export async function addTerminalToZone(store: MapState, zoneId: string): Promise<boolean> {
    const result = await store.commandBatch([{command: 'terminal.add', args: {zone: zoneId}}], {
        select: value => ({id: String((value as {index: number}).index), type: 'terminal', roomId: zoneId})
    });
    if (result.ok && store.doc.project) store.guide('terminal', {zone: zoneTitle(store.doc.project, zoneId)});
    return result.ok;
}
