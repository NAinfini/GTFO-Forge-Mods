import {preloadDataResources} from '../../forge/lib/data-resource.ts';
import {coreDataResources} from '../../forge/lib/data-resource-paths.ts';
import {downloadBlob} from '../../shared/lib/download-blob.ts';
import {saveForCommand} from '../../shared/lib/command-saves.ts';
import {recordBackup} from '../../shared/storage/backup-record.ts';

/** Every work on this computer as one backup file: the page's backup button and settings_backupAll. Returns
 *  the name of the file. */
export async function saveAllBackup() {
    await preloadDataResources(coreDataResources);
    const {backupAll} = await import('../../shared/storage/all-backup.ts'),
        {file, counts} = await backupAll(),
        name = 'gtfo-forge-local-backup-' + new Date().toLocaleDateString('sv-SE') + '.zip';
    if (!(await saveForCommand(file, name))) downloadBlob(file, name);
    recordBackup('all');
    return {file: name, bytes: file.size, counts};
}

// The equipment store pulls in the workshop catalogue and the behavior compiler, so the
// settings page loads it only when a data action or the equipment query actually runs.
const equipmentBackup = () => import('../../shared/storage/equipment-backup.ts');
/** Local equipment records; each unreadable record carries the sentence that describes it. */
export async function readEquipment() {
    const backup = await equipmentBackup(),
        data = await backup.readEquipment();
    return {...data, broken: data.broken.map(row => ({...row, text: backup.brokenEquipmentText(row)}))};
}
export const deleteEquipment = async (expected: string, options: {onlyBroken?: boolean}) =>
    (await equipmentBackup()).deleteEquipment(expected, undefined, options);
