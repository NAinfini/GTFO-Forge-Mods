// 敌人编辑器的本地草稿存储：复用项目既有 document-store（同一套去抖、恢复日志与保存状态机），
// 草稿表是 shared/storage/enemy-drafts.ts 的 IndexedDB 表，只接上本页自己的校验函数。
//
// 工程只保存在此设备，刷新与切换都保持。完整工程使用 'enemy'；每次确认保存时同时投影一份
// 严格的 'enemy-preset' 给装备工坊读取。两种记录共用工程 id，但恢复日志仍按种类隔离。
import {openDocumentStore, type DocumentStore} from '../../shared/storage/document-store.ts';
import {documentStoreSource, type EditorDocumentSource} from '../../shared/editor/document.ts';
import {openEnemyPresetRecords} from '../../shared/storage/enemy-documents.ts';
import {enemyPartIds, enemyPresetFromDraft, prototypeById, readEnemyDraft} from '../../forge/enemy/enemy-editor-model.ts';
import type {EnemyDraft, EnemyPartId, EnemyProfile, ProfilePrototype} from '../../forge/enemy/enemy-editor-model.ts';
import type {ForgeContentCatalog} from '../../forge/model-library-catalog.ts';
import {notifyWorkshopSaved} from '../../shared/lib/workshop-change.ts';
import {workStorage} from '../../shared/host-ports.ts';

interface DraftRow {
    key: string;
    id: string;
    name: string;
    updatedAt: number;
}
interface DraftStatus {
    status: string;
    valid: boolean;
    draftSaved: boolean;
    error: Error | null;
}

export interface EnemyEditorStore
    extends Pick<DocumentStore<EnemyDraft>, 'edit' | 'remove' | 'listTrash' | 'restoreTrash' | 'purgeTrash' | 'setCapture' | 'close'> {
    rows(): Promise<DraftRow[]>;
    load(key: string): Promise<EnemyDraft | null>;
    create(draft: EnemyDraft): Promise<string>;
    status(key: string): DraftStatus;
    subscribe(listener: () => void): () => void;
    flush(key: string): Promise<void>;
    /** 编辑器外壳的读写：一份草稿读出来、每笔改动交给存储、Ctrl+S 落盘（同时写好装备工坊读的那份）。 */
    source(key: string): EditorDocumentSource<EnemyDraft>;
}

export async function openEnemyEditorStore(
    profile: EnemyProfile,
    options: {catalog?: ForgeContentCatalog; partIds?: (prototype: ProfilePrototype) => EnemyPartId[]} = {}
): Promise<EnemyEditorStore> {
    const local = await workStorage().enemies.open();
    let presets: Awaited<ReturnType<typeof openEnemyPresetRecords>>;
    try {
        presets = await openEnemyPresetRecords();
    } catch (error) {
        local.close?.();
        throw error;
    }
    const presetOf = (draft: EnemyDraft) => {
        const prototype = prototypeById(profile, draft.prototypeId);
        if (!prototype) throw Error('DRAFT_UNKNOWN_PROTOTYPE:' + draft.prototypeId);
        return enemyPresetFromDraft(draft, prototype, options.partIds?.(prototype) ?? enemyPartIds(prototype.id));
    };
    const documents = {
        ...local,
        // 每次写草稿都经过这里（编辑落盘与从回收区放回），装备工坊读的那份投影随之写好。
        // 两条路都先经过文档库的 read（readEnemyDraft）才会写，这里拿到的已是校验过的草稿。
        async put(id: string, data: unknown, json: string) {
            const draft = data as EnemyDraft,
                preset = presetOf(draft);
            await local.put(id, draft, json);
            await presets.put({id, data: preset, updatedAt: draft.updatedAt});
            notifyWorkshopSaved();
        },
        async remove(id: string) {
            // 先删草稿本体：它没删成时，装备工坊仍能看到这只敌人。
            await local.remove(id);
            await presets.remove(id);
            notifyWorkshopSaved();
        },
        // 读不出来的草稿：装备工坊读的那份投影跟着一起去掉；放回时只放回草稿，投影等它能读、再保存时才重写。
        rows: local.rows && {
            ...local.rows,
            async remove(id: string, row: unknown) {
                await local.rows!.remove(id, row);
                await presets.remove(id);
                notifyWorkshopSaved();
            }
        },
        close() {
            presets.close();
            local.close?.();
        }
    };
    let store: DocumentStore<EnemyDraft>;
    try {
        store = await openDocumentStore('enemy', documents, data => readEnemyDraft(data, profile, options.catalog));
    } catch (error) {
        documents.close();
        throw error;
    }
    const statusOf = (key: string): DraftStatus => {
        const entry = store.entry(key);
        return entry
            ? {status: entry.status, valid: entry.valid, draftSaved: entry.draftSaved === true, error: entry.error || null}
            : {status: 'saved', valid: true, draftSaved: true, error: null};
    };
    const flush = (key: string) => store.flush(key);
    return {
        rows: async () => (await store.list()).map(row => ({key: row.key, id: row.id, name: row.name || '', updatedAt: row.updatedAt || 0})),
        load: (key: string) => store.get(key),
        create: (draft: EnemyDraft) => store.create(draft),
        edit: (key: string, draft: EnemyDraft) => store.edit(key, draft),
        status: statusOf,
        subscribe: listener => {
            const stop = store.subscribe(() => listener());
            return () => {
                stop();
            };
        },
        flush,
        remove: (key: string) => store.remove(key),
        listTrash: () => store.listTrash(),
        restoreTrash: (trashId: string) => store.restoreTrash(trashId),
        purgeTrash: (trashId: string) => store.purgeTrash(trashId),
        setCapture: (key, capture) => store.setCapture(key, capture),
        source: key => ({...documentStoreSource(store, key), save: () => flush(key)}),
        close: () => store.close()
    };
}
