import type {GraphDocument} from '../../forge/graph-document.ts';
import {t} from '../../shared/i18n/i18n.ts';

/** Canvas drop and the behavior pickers take the one behavior a `.behavior.forge` backup holds, read by the site's
 *  single backup reader. It is copied into the current work; it never restores another package identity. */
export async function readLogicFile(file: File): Promise<GraphDocument> {
    const {readBackupFile} = await import('../../shared/storage/all-backup.ts');
    const backup = await readBackupFile(file);
    if (backup.behaviors.length !== 1) throw Error(t('logic.file.oneBehavior'));
    return structuredClone(backup.behaviors[0]!);
}
