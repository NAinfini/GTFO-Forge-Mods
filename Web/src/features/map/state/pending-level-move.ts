import {openDraftJournal} from '../../../shared/storage/document-journal.ts';

/** A level move between two Rundowns writes two documents: the target first, then the source without the level. The move is
 *  noted in the recovery journal before the first write and cleared after the second, so a page that stops in between leaves
 *  a note the next map page finishes (`map-state` `finishInterruptedMoves`). */
export interface PendingLevelMove {
    source: string;
    target: string;
    level: string;
}
const kind = 'level-move';
async function withJournal<T>(run: (journal: Awaited<ReturnType<typeof openDraftJournal>>) => T): Promise<Awaited<T>> {
    const journal = await openDraftJournal(kind);
    try {
        const result = await run(journal);
        await journal.settled();
        return result;
    } finally {
        await journal.close();
    }
}
export const notePendingLevelMove = (move: PendingLevelMove) =>
    withJournal(journal => journal.setItem(kind + ':' + move.level, JSON.stringify({version: 1, kind, ...move})));
export const clearPendingLevelMove = (level: string) => withJournal(journal => journal.removeItem(kind + ':' + level));
export const pendingLevelMoves = () =>
    withJournal(journal =>
        [...journal.keys()].flatMap((key): PendingLevelMove[] => {
            try {
                const {source, target, level} = JSON.parse(journal.getItem(key)!);
                return [source, target, level].every(value => typeof value === 'string') ? [{source, target, level}] : [];
            } catch {
                return [];
            }
        })
    );
