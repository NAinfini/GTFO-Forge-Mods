// 本地地图工坊的 Rundown 作品库（workStorage().rundowns 的工坊实现，FORGE-FRAMEWORK §3.7「作品存储」）：每件作品是工坊数据目录里
// 以作品名命名的一个文件，经 window.forgeHost.works 读写。写入按上次读到或写下的文件哈希比较，文件在外面被改过或删掉就是冲突
// （WORK_CONFLICT），什么都不写。读出、核对与解析和浏览器实现（map-storage.ts）一样；最近一次导出的快照是派生数据，照旧放在
// 浏览器存储里。
import {prepareCoordinateMigration} from '../../forge/map/map-coordinate-migration.ts';
import {parseRundown, serializeRundown} from '../../forge/map/map-rundown.ts';
import type {MapRundown} from '../../forge/map/map-document.ts';
import {preloadDataResources} from '../../forge/lib/data-resource.ts';
import {mapEditorFirstScreenDataResources} from '../../forge/lib/data-resource-paths.ts';
import {workConflict} from '../../forge/storage/database.ts';
import {isRecord} from '../../forge/json.ts';
import {t} from '../i18n/i18n.ts';
import type {RundownLibrary, RundownListRow} from '../host-ports.ts';
import type {WorkFiles, WorkWriteResult} from '../desktop-host.ts';
import {cardFields, unreadableRecord} from './map-storage.ts';
import {EXPORT_SNAPSHOT_STORE, openRundownDatabase, PROJECT_ID, type RundownHead} from './rundown-heads.ts';

const KIND = 'rundown';

function validProjectId(id: string) {
    if (typeof id !== 'string' || !PROJECT_ID.test(id)) throw new TypeError('Project id must be a stable 1–64 character identifier');
}
const conflict = () => workConflict(t('mapStorage.thisRundownWasChangedOrDeletedInAnotherTabYourDr'));
const checked = (result: WorkWriteResult) => {
    if (!result.ok) throw conflict();
    return result;
};

/** 名字、时间与保存过的卡片字段，不解析作品（首页、「我的作品」）。读不出来的文件不列。 */
export async function listDesktopRundownHeads(works: WorkFiles): Promise<RundownHead[]> {
    return (await works.list(KIND)).flatMap(row => (row.error ? [] : [{id: row.id, name: row.name, updatedAt: row.updatedAt}]));
}

/** 每份 Rundown 文件的 id、名字与字节数，不打开完整作品库。 */
export async function listDesktopRundownSizes(works: WorkFiles): Promise<{id: string; name: string; bytes: number}[]> {
    return (await works.list(KIND)).map(row => ({id: row.id, name: row.name, bytes: row.bytes ?? 0}));
}

export async function openDesktopRundowns(works: WorkFiles): Promise<RundownLibrary> {
    let closed = false;
    const open = () => {
        if (closed) throw Error(t('documents.storeClosed'));
    };
    // 每件作品上次读到或写下的文件哈希：下一次保存的比较基准。没读到过的作品只能新建。
    const observed = new Map<string, string | null>();

    async function readText(id: string): Promise<string | null> {
        validProjectId(id);
        open();
        const found = await works.read(KIND, id);
        observed.set(id, found?.hash ?? null);
        if (!found) return null;
        if (found.text === undefined) throw Error(t('map.damagedRundownUnreadable') + (found.error ? '\n' + found.error : ''));
        return found.text;
    }
    async function write(id: string, rundown: MapRundown, json: string) {
        open();
        const result = checked(await works.write(KIND, id, observed.get(id) ?? null, rundown.name, cardFields(rundown), json));
        observed.set(id, result.hash);
        return {id, name: rundown.name, updatedAt: result.updatedAt};
    }
    // 读不出来的文件按整份原文进回收区，再按原文放回。
    const rawRow = async (id: string) => {
        open();
        const found = await works.raw(KIND, id);
        return found && {id, name: found.name, hash: found.hash, raw: found.raw};
    };
    const isRawRow = (value: unknown): value is {id: string; name: string; hash: string; raw: string} =>
        isRecord(value) && typeof value.id === 'string' && typeof value.name === 'string' && typeof value.hash === 'string' && typeof value.raw === 'string';

    const library: RundownLibrary = {
        async list() {
            open();
            const rows = await works.list(KIND);
            return rows
                .map((row): RundownListRow => {
                    if (!observed.has(row.id)) observed.set(row.id, row.hash);
                    if (row.error)
                        return {id: row.id, name: row.name || t('map.unreadableRundownName'), updatedAt: row.updatedAt, bytes: row.bytes, error: row.error};
                    const card = row.card ?? {};
                    return {
                        id: row.id,
                        name: row.name,
                        updatedAt: row.updatedAt,
                        bytes: row.bytes,
                        ...(Number.isInteger(card.levels) ? {levels: card.levels as number} : {}),
                        ...(isRecord(card.community) ? {community: card.community as MapRundown['community']} : {}),
                        ...(Number.isInteger(card.menuSlot) ? {menuSlot: card.menuSlot as number} : {})
                    };
                })
                .sort((left, right) => right.updatedAt - left.updatedAt || left.name.localeCompare(right.name) || left.id.localeCompare(right.id));
        },
        async get(id) {
            const json = await readText(id);
            if (json === null) return null;
            await Promise.all([preloadDataResources(mapEditorFirstScreenDataResources), prepareCoordinateMigration(json)]);
            try {
                return parseRundown(json);
            } catch (error) {
                throw unreadableRecord(id, error, true);
            }
        },
        text: readText,
        async put(id, rundown, json) {
            validProjectId(id);
            return write(id, rundown, json);
        },
        async remove(id) {
            validProjectId(id);
            open();
            checked(await works.remove(KIND, id, observed.get(id) ?? null));
            observed.set(id, null);
        },
        rows: {
            async get(id) {
                const row = await rawRow(id);
                return row ? {row, name: row.name} : undefined;
            },
            async remove(id, row) {
                if (!isRawRow(row)) throw conflict();
                open();
                checked(await works.remove(KIND, id, row.hash));
            },
            async restore(row) {
                if (!isRawRow(row)) throw Error(t('map.damagedRundownUnreadable'));
                open();
                await works.restoreRaw(KIND, row.raw, row.name);
                return row.id;
            }
        },
        /** 整库备份：读得出来的按浏览器存的行的形状（id、名字、时间、版本、正文），读不出来的按原文。 */
        async snapshotRows() {
            open();
            const out: unknown[] = [];
            for (const row of await works.list(KIND)) {
                if (row.error) {
                    out.push(await rawRow(row.id));
                    continue;
                }
                const found = await works.read(KIND, row.id);
                if (found?.text !== undefined) out.push({id: row.id, name: row.name, updatedAt: row.updatedAt, revision: found.hash, json: found.text});
            }
            return out;
        },
        async restore(rundown) {
            await preloadDataResources(mapEditorFirstScreenDataResources);
            open();
            const id = 'rundown-' + crypto.randomUUID();
            checked(await works.write(KIND, id, null, rundown.name, cardFields(rundown), serializeRundown(rundown)));
            return id;
        },
        getUnreadableRecord: async id => (await rawRow(id)) ?? null,
        async removeUnreadableRecord(id, expected, signal) {
            signal?.throwIfAborted();
            const current = await rawRow(id);
            if (!current) {
                if (expected === undefined || expected === null) return;
                throw conflict();
            }
            if (!isRawRow(expected) || expected.hash !== current.hash) throw conflict();
            signal?.throwIfAborted();
            checked(await works.remove(KIND, id, current.hash));
            observed.delete(id);
        },
        async restoreUnreadableRecord(value) {
            if (!isRawRow(value)) throw Error(t('map.damagedRundownUnreadable'));
            open();
            await works.restoreRaw(KIND, value.raw, value.name);
            return value.id;
        },
        exportSnapshot: {
            async get(id) {
                open();
                const database = await openRundownDatabase();
                try {
                    return await database.get(EXPORT_SNAPSHOT_STORE, id);
                } finally {
                    database.close();
                }
            },
            async put(id, snapshot) {
                validProjectId(id);
                open();
                const database = await openRundownDatabase();
                try {
                    await database.put(EXPORT_SNAPSHOT_STORE, snapshot, id);
                } finally {
                    database.close();
                }
            }
        },
        close() {
            closed = true;
        }
    };
    return library;
}
