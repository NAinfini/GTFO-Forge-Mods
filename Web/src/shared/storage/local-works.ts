// 本机作品的一份只读名单：每一类只读它自己那个库的元数据（名字、时间），不解析内容，合在一起按最近保存排序。
// 一个库读不出来只报它那一类，不挡住别的类。各类的读取按需加载，不让名单带上房间模型、行为图解析器或模型校验。
import {readKeyedRows, roomLibraryEntries} from '../../forge/room/room-library-heads.ts';
import {isRecord} from '../../forge/json.ts';
import {t} from '../i18n/i18n.ts';
import {listAudioRows} from './audio-library.ts';
import {behaviorHeads} from './behavior-heads.ts';
import {listEquipmentHeads} from './equipment-heads.ts';
import {listLocalRecords, logicalBytes} from './local-records.ts';
import {newestFirst, recentKinds, workKinds, type RecentKind, type WorkCategory} from './work-kinds.ts';
import {workStorage} from '../host-ports.ts';

export interface LocalWorkHead {
    kind: RecentKind;
    /** 作品在它自己那个库里的 id。 */
    id: string;
    name: string;
    updatedAt: number;
    /** 读不出来的原因（当前语言）；只有列表本身就判得出的类别（房间、模型、音频）才带。 */
    unreadable?: string;
}

const readers: Record<RecentKind, () => Promise<Omit<LocalWorkHead, 'kind'>[]>> = {
    rundown: () => workStorage().rundowns.heads(),
    weapon: listEquipmentHeads,
    room: () => workStorage().rooms.heads(),
    // 读不出来的音频也列出来，不让一行坏数据拖垮整个「音频」类别。
    audio: listAudioRows,
    enemy: async () => {
        const local = await workStorage().enemies.open();
        try {
            return await local.list();
        } finally {
            local.close?.();
        }
    },
    behavior: async () => {
        const rows = behaviorHeads(await workStorage().behaviors.rows());
        if (!rows.length) return [];
        const {behaviorDisplayName} = await import('../../forge/behavior-name.ts');
        return rows.map(row => ({id: row.id, name: behaviorDisplayName(row), updatedAt: row.updatedAt}));
    },
    // 读不出来的模型也列出来（用它的身份删除）。
    model: async () => {
        const rows = await listLocalRecords('model');
        if (!rows.length) return [];
        const {verifyComposedModelRows} = await import('./composed-models.ts');
        const library = await verifyComposedModelRows(rows);
        return [...library.models.map(({model, updatedAt}) => ({id: model.reference.id, name: model.name, updatedAt})), ...library.unreadable];
    }
};

export interface LocalWorkSize {
    key: string;
    kind: RecentKind;
    name: string;
    bytes: number;
}
export type WorkUsage = Record<WorkCategory, {count: number; bytes: number}>;
const rowName = (value: unknown) => (isRecord(value) && typeof value.name === 'string' ? value.name : t('site.homeUntitled'));
const rowSize = (kind: RecentKind, value: unknown, bytes = logicalBytes(value)): LocalWorkSize => ({
    key: kind + ':' + String(isRecord(value) ? value.id : ''),
    kind,
    name: rowName(value),
    bytes
});
/** 每一类作品的每一行和它占的字节，读不出来的行也算；`shared` 是这一类里不属于单件作品的字节（房间共用的零件）。 */
const sizeReaders: Record<RecentKind, () => Promise<{rows: LocalWorkSize[]; shared?: number}>> = {
    // 作品库列表带着每件作品的字节数（浏览器：头里记的正文字节，更早的单行存档和损坏的行按它本身算；工坊：作品文件的大小）。
    rundown: async () => ({
        rows: (await workStorage().rundowns.sizes()).map(row => ({
            key: 'rundown:' + row.id,
            kind: 'rundown' as const,
            name: row.name || t('site.homeUntitled'),
            bytes: row.bytes
        }))
    }),
    // 只读房间库的原始行，不打开房间、不带房间目录：每间房是它固定下来的各版本（键 `id@revision`）加草稿，其余（零件库）是共用的。
    room: async () => {
        const database = await workStorage().rooms.database();
        try {
            const [heads, draftHeads, rooms, drafts, resources] = await readKeyedRows(database, ['heads', 'draftHeads', 'rooms', 'drafts', 'resources']);
            const bytes = new Map<string, number>();
            let total = resources.reduce((sum, [, value]) => sum + logicalBytes(value), 0);
            for (const [key, value] of [...rooms.map(([key, value]): [string, unknown] => [key.slice(0, key.lastIndexOf('@')), value]), ...drafts]) {
                const size = logicalBytes(value);
                total += size;
                bytes.set(key, (bytes.get(key) ?? 0) + size);
            }
            const rows = roomLibraryEntries(heads, draftHeads).map(
                (entry): LocalWorkSize => ({key: 'room:' + entry.id, kind: 'room', name: entry.name, bytes: bytes.get(entry.id) ?? 0})
            );
            return {rows, shared: total - rows.reduce((sum, row) => sum + row.bytes, 0)};
        } finally {
            database.close();
        }
    },
    enemy: async () => {
        const store = await workStorage().enemies.open();
        try {
            // 原始行：格式不认的草稿照样占地方，照样算。
            return {rows: (await store.snapshotRows()).map(row => rowSize('enemy', row))};
        } finally {
            store.close?.();
        }
    },
    behavior: async () => ({rows: (await workStorage().behaviors.rows()).map(row => rowSize('behavior', row))}),
    weapon: () => recordSizes('weapon'),
    model: () => recordSizes('model'),
    audio: () => recordSizes('audio')
};
async function recordSizes(kind: 'weapon' | 'model' | 'audio') {
    return {rows: (await listLocalRecords(kind)).map(row => ({key: kind + ':' + row.id, kind, name: rowName(row.data), bytes: logicalBytes(row)}))};
}

/** 本机每件作品占多少字节（大的在前），以及按类别的件数与字节；只读各库存好的行，不打开、不改任何作品。一类读不出来只让 `failed` 为真。 */
export async function localWorkSizes(): Promise<{works: LocalWorkSize[]; usage: WorkUsage; failed: boolean}> {
    const settled = await Promise.allSettled(recentKinds.map(kind => sizeReaders[kind]()));
    const works: LocalWorkSize[] = [],
        usage = Object.fromEntries(workKinds.map(row => [row.category, {count: 0, bytes: 0}])) as WorkUsage;
    settled.forEach((result, index) => {
        if (result.status === 'rejected') return;
        const total = usage[workKinds.find(row => row.kind === recentKinds[index])!.category];
        total.bytes += result.value.shared ?? 0;
        for (const row of result.value.rows) {
            works.push(row);
            total.count++;
            total.bytes += row.bytes;
        }
    });
    return {
        works: works.sort((a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name)),
        usage,
        failed: settled.some(result => result.status === 'rejected')
    };
}

/** 这台设备上每一类作品的元数据，最近保存的在前；读不出来的库按类别列在 `failures` 里。 */
export async function listLocalWorks(): Promise<{works: LocalWorkHead[]; failures: RecentKind[]}> {
    const settled = await Promise.allSettled(recentKinds.map(kind => readers[kind]()));
    const works: LocalWorkHead[] = [],
        failures: RecentKind[] = [];
    settled.forEach((result, index) => {
        const kind = recentKinds[index]!;
        if (result.status === 'rejected') failures.push(kind);
        else
            for (const {id, name, updatedAt, unreadable} of result.value)
                works.push({kind, id, name, updatedAt, ...(unreadable === undefined ? {} : {unreadable})});
    });
    return {works: works.sort(newestFirst), failures};
}
