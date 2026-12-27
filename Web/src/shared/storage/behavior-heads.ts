// 行为库的库定义（库名、版本、建表）、记录形状和只读元数据读取。行为图的读写（features/logic/logic-store.ts）
// 从这里打开同一个库；只要列表的地方（首页「继续工作」）只引这个文件，不连带行为图解析器与运行时清单。
import {openDatabase, type TableOpener} from '../../forge/storage/database.ts';
import {isRecord} from '../../forge/json.ts';
import {readBehaviorNameSource} from '../../forge/behavior-name-source.ts';
import type {BehaviorName} from '../../forge/behavior-name.ts';
import {t} from '../i18n/i18n.ts';
import {StoredRowError, storedRowHead, storedRowProblem} from '../../forge/storage/stored-row.ts';
import {newestFirst} from './work-kinds.ts';

export const BEHAVIOR_STORE = 'documents';
export interface LocalGraphRecord {
    id: string;
    name: string;
    updatedAt: number;
    revision: string;
    json: string;
}
export type BehaviorHead = Omit<LocalGraphRecord, 'json'> & BehaviorName & {[key: string]: unknown};

export const graphRecord = (value: unknown): LocalGraphRecord => {
    const problem = storedRowProblem(value, {id: 'string', name: 'string', updatedAt: 'number', revision: 'string', json: 'string'});
    if (problem !== null) throw new StoredRowError(problem);
    const row = value as LocalGraphRecord;
    return {id: row.id, name: row.name, updatedAt: row.updatedAt, revision: row.revision, json: row.json};
};

function behaviorHead({json, ...metadata}: LocalGraphRecord): BehaviorHead {
    const document: unknown = JSON.parse(json);
    if (!isRecord(document)) throw Error(t('authoringMessages.englisherrors.behaviorStorage'));
    const nameSource = document.nameSource === undefined ? undefined : readBehaviorNameSource(document.nameSource);
    const host = isRecord(document.layout) && isRecord(document.layout.host) ? document.layout.host : undefined;
    if (host && (typeof host.kind !== 'string' || typeof host.ref !== 'string')) throw Error(t('authoringMessages.englisherrors.behaviorStorage'));
    // 未起名的行为按内容起默认名（「关卡开始 → 显示提示」）：带上卡片图与作者给卡片起的名字，列表与行为工坊读出同一个名字。
    const graph = isRecord(document.graph) ? document.graph : undefined;
    const nodeNames = isRecord(document.layout) && isRecord(document.layout.nodeNames) ? document.layout.nodeNames : undefined;
    const layout = {
        ...(host ? {host: {kind: String(host.kind), ref: String(host.ref)}} : {}),
        ...(nodeNames
            ? {nodeNames: Object.fromEntries(Object.entries(nodeNames).filter((entry): entry is [string, string] => typeof entry[1] === 'string'))}
            : {})
    };
    return {
        ...metadata,
        ...(nameSource ? {nameSource} : {}),
        ...(graph ? {graph: graph as unknown as NonNullable<BehaviorName['graph']>} : {}),
        ...(host || nodeNames ? {layout} : {})
    };
}

/** 每一行的元数据，最近保存的在前。读不出来的一行（外壳缺项、内容不是 JSON……）带着 `error` 留在列表里，
 *  照样能按 id 删除，不连累别的行。 */
export const behaviorHeads = (rows: readonly unknown[]): BehaviorHead[] =>
    rows
        .flatMap((raw): BehaviorHead[] => {
            try {
                return [behaviorHead(graphRecord(raw))];
            } catch (error) {
                if (!isRecord(raw) || typeof raw.id !== 'string' || !raw.id) return [];
                return [{...storedRowHead(raw, raw.id), revision: typeof raw.revision === 'string' ? raw.revision : '', error}];
            }
        })
        .sort((a, b) => newestFirst(a, b) || a.id.localeCompare(b.id));
export function openBehaviorDatabase(onVersionChange?: () => void) {
    return openDatabase('gtfo-forge-behaviors', 1, {
        upgrade: next => {
            if (!next.objectStoreNames.contains(BEHAVIOR_STORE)) next.createObjectStore(BEHAVIOR_STORE, {keyPath: 'id'});
        },
        blocked: t('authoringMessages.englisherrors.behaviorStorageBlocked'),
        unavailable: t('authoringMessages.englisherrors.storageUnavailable'),
        onVersionChange
    });
}

/** The stored behavior rows as they are, readable or not. */
export async function readBehaviorRows(open: TableOpener = openBehaviorDatabase): Promise<unknown[]> {
    const database = await open();
    try {
        return await database.getAll(BEHAVIOR_STORE);
    } finally {
        database.close();
    }
}
