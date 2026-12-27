import {formatVersion} from '../../../forge/forge-version.ts';
import type {MapProject} from '../../../forge/map/map-types.ts';
import {assertForgeJson, canonicalResourceJson, isRecord} from '../../../forge/json.ts';
import type {JsonValue} from '../../../forge/contracts.ts';
import {createListeners} from '../../../forge/lib/listeners.ts';

type ExportProject = MapProject | ReturnType<typeof import('../../../forge/map/map-room-references.ts').persistMapProject>;

// 「上次导出」的快照：存在本机 Rundown 库里，每份 Rundown 只留最近一次，删作品时一起删；不上云、不进工程文档。

/** 本机 Rundown 库里放快照的那张表（`openProjectStore().exportSnapshot`）。 */
export interface ExportSnapshotStore {
    get(id: string): Promise<unknown>;
    put(id: string, snapshot: unknown): Promise<void>;
}
/** 一次导出记下的各关工程：按关卡 id，值是规范化后的工程文字（去掉房间档案与发布信息）。 */
interface ExportSnapshot {
    version: string;
    takenAt: number;
    expeditions: Record<string, string>;
}

/** 规范化：键排序、去掉房间档案与发布信息（它们不是这次导出写出的关卡数据，也不该进本地快照）。 */
const canonical = (value: JsonValue): string =>
    canonicalResourceJson(JSON.parse(JSON.stringify(value ?? null, (key, child) => (key === 'roomLibrary' || key === 'publication' ? undefined : child))));
function projectJson(project: ExportProject): JsonValue {
    const value: unknown = project;
    assertForgeJson(value, 'map export snapshot');
    return value;
}

const changed = createListeners();
let revision = 0;
/** 快照写入后通知：「改动」页据此重读。 */
export const subscribeExportSnapshots = changed.subscribe;
export const exportSnapshotsRevision = (): number => revision;
/** 已读出并解析的上次导出，按「Rundown id + 关卡 id」；一份 Rundown 重新导出时清掉它的那几条。 */
const baselines = new Map<string, Promise<Doc | null>>();

/** 一次导出之后记下快照（替换这份 Rundown 上一次的）；导出流程调它。 */
export async function recordExportSnapshot(
    store: ExportSnapshotStore,
    rundownId: string,
    expeditions: readonly {id: string; project: ExportProject}[]
): Promise<void> {
    const snapshot: ExportSnapshot = {
        version: formatVersion,
        takenAt: Date.now(),
        expeditions: Object.fromEntries(expeditions.map(entry => [entry.id, canonical(projectJson(entry.project))]))
    };
    await store.put(rundownId, snapshot);
    // 以前快照放在 localStorage（`infini-gtfo-export-snapshot:` 开头），占着整站配额：不再读，清掉。
    try {
        for (const name of Object.keys(localStorage)) if (name.startsWith('infini-gtfo-export-snapshot:')) localStorage.removeItem(name);
    } catch (error) {
        // 浏览器不给读 localStorage（禁用了站点存储）：旧快照留着，新快照已经存进本机库，导出照常。
        console.warn('Old export snapshots in localStorage were not cleared:', error);
    }
    for (const key of baselines.keys()) if (key.startsWith(rundownId + '\u0000')) baselines.delete(key);
    revision++;
    changed.emit();
}
/** 这一关上次导出的工程；没导出过或读不出来就是 null。只解析这一关。 */
export function readExportBaseline(store: ExportSnapshotStore, rundownId: string, expeditionId: string): Promise<Doc | null> {
    const key = rundownId + '\u0000' + expeditionId;
    let baseline = baselines.get(key);
    if (!baseline) {
        baseline = store.get(rundownId).then(
            value => {
                const text = isRecord(value) && isRecord(value.expeditions) ? value.expeditions[expeditionId] : undefined;
                return typeof text === 'string' ? (JSON.parse(text) as Doc) : null;
            },
            () => null
        );
        baselines.set(key, baseline);
    }
    return baseline;
}

/** 这次导出相对上次导出的差别：房间、区域、波次逐条按稳定身份比，其余设置合成一行。 */
export interface ExportChange {
    id: string;
    group: 'rooms' | 'zones' | 'waves' | 'settings';
    kind: 'added' | 'removed' | 'changed';
    name: string;
}
type Item = {id: string; name?: string};
export type Doc = Record<string, unknown> & Record<'rooms' | 'zones' | 'waves', Item[] | undefined>;
const collectionKeys = ['rooms', 'zones', 'waves'] as const;

/** `before` 是 `readExportBaseline` 读出的上次导出，`project` 是这一关现在的落盘形状；两边都不改。 */
export function exportChanges(before: Doc, project: ExportProject, zoneName: (project: MapProject, id: string) => string): ExportChange[] {
    const now = project as unknown as Doc;
    const result: ExportChange[] = [];
    for (const group of collectionKeys) {
        const old = new Map((before[group] ?? []).map((item): [string, Item] => [item.id, item])),
            current = new Map((now[group] ?? []).map((item): [string, Item] => [item.id, item]));
        const name = (item: Item, owner: Doc) => (group === 'zones' ? zoneName(owner as unknown as MapProject, item.id) : (item.name ?? item.id));
        for (const [id, item] of current) {
            const prior = old.get(id);
            if (!prior) result.push({id: group + ':' + id, group, kind: 'added', name: name(item, now)});
            else if (canonical(prior as unknown as JsonValue) !== canonical(item as unknown as JsonValue))
                result.push({id: group + ':' + id, group, kind: 'changed', name: name(item, now)});
        }
        for (const [id, item] of old) if (!current.has(id)) result.push({id: group + ':' + id, group, kind: 'removed', name: name(item, before)});
    }
    const rest = (value: Doc) => {
        const copy: Doc = {...value};
        for (const key of collectionKeys) delete copy[key];
        return canonical(copy as unknown as JsonValue);
    };
    if (rest(before) !== rest(now)) result.push({id: 'settings', group: 'settings', kind: 'changed', name: ''});
    return result;
}
