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
