import {openDocumentStore, type DocumentKind, type DocumentStore, type LocalDocuments} from './document-store.ts';
import type {EquipmentProject, WorkshopCatalog} from '../../forge/equipment/workshop-data.ts';
import type {MapRundown} from '../../forge/map/map-document.ts';
import type {EnemyPreset} from '../../forge/enemy/enemy-presets.ts';
import {workStorage} from '../host-ports.ts';
// Catalog readers and their checks read vanilla equipment values synchronously, so the projection is loaded first.
// The catalog is parsed once per page (`workshopCatalogResource`); every caller shares that read.
export async function loadEquipmentCatalog(signal?: AbortSignal): Promise<WorkshopCatalog> {
    const [{workshopCatalogResource, workshopCatalogInputs}, {loadVanillaValues}, {preloadDataResources}] = await Promise.all([
        import('../../forge/equipment/workshop-data.ts'),
        import('../../forge/vanilla-values.ts'),
        import('../../forge/lib/data-resource.ts')
    ]);
    await Promise.all([loadVanillaValues('equipment'), preloadDataResources(workshopCatalogInputs, signal)]);
    return workshopCatalogResource.load(signal);
}
async function open<T>(kind: DocumentKind, local: LocalDocuments, read: (data: unknown) => T): Promise<DocumentStore<T>> {
    try {
        return await openDocumentStore(kind, local, read);
    } catch (error) {
        local.close?.();
        throw error;
    }
}
export function openLibraryDocuments(kind: 'weapon', catalog?: WorkshopCatalog): Promise<DocumentStore<EquipmentProject>>;
export function openLibraryDocuments(kind: 'rundown'): Promise<DocumentStore<MapRundown>>;
export function openLibraryDocuments(kind: 'enemy-preset'): Promise<DocumentStore<EnemyPreset>>;
export async function openLibraryDocuments(kind: DocumentKind, catalog?: WorkshopCatalog | undefined) {
    if (kind === 'weapon') {
        const [{equipmentDocuments, openEquipmentRecords}, {equipmentProjectSchema, validateState}] = await Promise.all([
            import('./workshop-projects.ts'),
            import('../../forge/equipment/workshop-data.ts')
        ]);
        const equipmentCatalog = catalog ?? (await loadEquipmentCatalog());
        return open(kind, equipmentDocuments(equipmentCatalog, await openEquipmentRecords()), data => {
            const state = equipmentProjectSchema.parse(data);
            const result = validateState(equipmentCatalog, state);
            if (!result.valid) throw Error(result.errors.join('; '));
            return state;
        });
    }
    if (kind === 'rundown') {
        // 和地图工坊打开 Rundown 同一个读取：设备记录由 map-storage 解析并展开房间，`read` 校验的是展开后的这一份，不再按落盘形状重读。
        const {validateRundown} = await import('../../forge/map/map-rundown.ts');
        return open(kind, await workStorage().rundowns.open(), data => validateRundown(data, {incremental: true}));
    }
    const [{enemyPresetDocuments, openEnemyPresetRecords}, {validateEnemyPreset}] = await Promise.all([
        import('./enemy-documents.ts'),
        import('../../forge/enemy/enemy-presets.ts')
    ]);
    return open(kind, enemyPresetDocuments(await openEnemyPresetRecords()), validateEnemyPreset);
}

export interface SavedRundown {
    key: string;
    name: string;
    updatedAt: number;
    rundown: MapRundown;
}
let lastSaved: readonly SavedRundown[] = [];
/** 这台设备上每一件 Rundown，一次并行读完：打得开的按作品库的顺序给出；打不开的另列，库列表已判坏或已经没有的不带 `error`，
 *  打开时被拒的带拒绝原因。`previous` 是上一次读到的（不给就用本页上一次读到的）：保存时间没变的那件直接沿用，不再打开。 */
export async function readSavedRundowns(
    previous: readonly SavedRundown[] = lastSaved
): Promise<{saved: SavedRundown[]; unreadable: {key: string; name: string; error?: unknown}[]}> {
    const store = await openLibraryDocuments('rundown'),
        known = new Map(previous.map(row => [row.key, row]));
    try {
        const rows = await Promise.all(
            (await store.list()).map(async row => {
                const base = {key: row.key, name: typeof row.name === 'string' ? row.name : '', updatedAt: row.updatedAt ?? 0};
                if (row.valid === false || row.error) return {...base};
                const reused = known.get(row.key);
                if (reused && reused.updatedAt === base.updatedAt) return {...base, rundown: reused.rundown};
                try {
                    const rundown = await store.get(row.key);
                    return rundown ? {...base, rundown} : {...base};
                } catch (error) {
                    return {...base, error};
                }
            })
        );
        const saved = rows.flatMap(row =>
            'rundown' in row && row.rundown ? [{key: row.key, name: row.name, updatedAt: row.updatedAt, rundown: row.rundown}] : []
        );
        lastSaved = saved;
        return {saved, unreadable: rows.filter(row => !('rundown' in row))};
    } finally {
        store.close();
    }
}
