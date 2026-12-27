import {equipmentRows, openEquipmentRecords, type BrokenEquipment} from './workshop-projects.ts';
import {t} from '../i18n/i18n.ts';
import type {LocalRecords} from './local-records.ts';
import {notifyWorkshopSaved} from '../lib/workshop-change.ts';
async function withRecords<T>(records: LocalRecords | undefined, work: (records: LocalRecords) => Promise<T>): Promise<T> {
    if (records) return work(records);
    const opened = await openEquipmentRecords();
    try {
        return await work(opened);
    } finally {
        opened.close();
    }
}
/** 本机全部装备记录：library 是能打开的工程（形状同备份文件），broken 是读不成工程的记录；
 *  raw 是两者的 JSON（用来算占用和做删除前的比对）。 */
async function readEquipmentSnapshot(records: LocalRecords) {
    const snapshot = await records.list(),
        rows = equipmentRows(snapshot),
        projects = rows.projects.map(({id, state}) => ({id, state}));
    const library = {activeId: projects[0]?.id ?? null, projects};
    return {raw: JSON.stringify({library, broken: rows.broken}), library, broken: rows.broken, snapshot};
}
export async function readEquipment(records?: LocalRecords) {
    return withRecords(records, async opened => {
        const {snapshot: _snapshot, ...equipment} = await readEquipmentSnapshot(opened);
        return equipment;
    });
}
/** 界面上说明一条读不成工程的记录：哪件装备，哪个字段不合格式。 */
export function brokenEquipmentText(row: BrokenEquipment) {
    return row.field ? t('workshop.library.brokenRecordField', {name: row.name, field: row.field}) : t('workshop.library.brokenRecord', {name: row.name});
}
/** 删掉全部装备记录，或只删读不成工程的那些；读完之后库又变过（别的标签页存了）就拒绝，免得删掉用户没看到的内容。 */
export async function deleteEquipment(expected: string, records?: LocalRecords, {onlyBroken = false} = {}) {
    await withRecords(records, async opened => {
        const {raw, library, broken, snapshot} = await readEquipmentSnapshot(opened);
        if (raw !== expected) throw Error('EQUIPMENT_CHANGED');
        const ids = (onlyBroken ? broken : [...library.projects, ...broken]).map(row => row.id);
        try {
            await opened.compareAndDelete(snapshot, ids);
        } catch (error) {
            if ((error as {code?: string})?.code === 'DOCUMENT_CONFLICT') throw Error('EQUIPMENT_CHANGED', {cause: error});
            throw error;
        }
    });
    notifyWorkshopSaved();
}
