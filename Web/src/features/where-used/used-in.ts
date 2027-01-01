import {hitText} from './where-used-button.tsx';
import {loadWhereUsed, type UseTarget} from './where-used.ts';

/** The Rundowns and levels on this computer that use the open work, for the page commands. */
export async function usedIn(target: UseTarget) {
    const {hits, unreadable, incompleteEquipment} = await loadWhereUsed(target);
    return {
        total: hits.length,
        items: hits.map(hit => {
            const {where, detail} = hitText(hit);
            return {rundown: hit.rundownName, where, ...(detail ? {detail} : {})};
        }),
        ...(unreadable.length ? {unreadable} : {}),
        ...(incompleteEquipment ? {incomplete: 'The item could not be read whole, so some uses may be missing'} : {})
    };
}
