import {readyLanguage} from '../../shared/i18n/i18n.ts';
import {catalogSummary, type CatalogEntry, type CatalogTagNames} from '../../forge/lib/catalog-entry.ts';
import type {SiteCatalogKind} from '../../forge/assistant/site-assistant-tools.ts';
import type {NativeGameData} from '../../forge/map/map-native-types.ts';
import {logicHomeDataResources, workshopHomeDataResources} from '../../forge/lib/data-resource-paths.ts';

// 内容库的装配：每一类读它自己的数据，交给数据主人旁的派生（map-enemy-candidates.ts、map-waves.ts、map-fixed-placement.ts……），
// 不在这里另算一遍。站点工具 site_catalog（任何页面）和地图的 map_read catalog/* 都从这里取。读过的类在本页记住，数据本身不变。

/** The copy the derivations read in both languages (tag names, item and scan names, sound names, template words). */
const copy = [
    'assistant',
    'mapWaves',
    'logic',
    'mapLevelObjects',
    'audioName',
    'roomEditorPage',
    'mapPlacement',
    'mapDoorInspector',
    'mapNativeLibrary',
    'mapProject',
    'mapInspector'
];
export interface ContentCatalog {
    entries: CatalogEntry[];
    tagNames?: CatalogTagNames;
}

const tables = async (types: readonly string[], signal?: AbortSignal) => {
    const {loadNativeTables} = await import('../../forge/map/editor-game-data.ts');
    return (await loadNativeTables(types, signal)) as unknown as NativeGameData;
};
const enemyRoster = async (signal?: AbortSignal) => {
    const {preloadDataResources} = await import('../../forge/lib/data-resource.ts');
    await preloadDataResources(['data/authoring/enemy-types.json', 'data/catalogs/map-enemy-names.json'], signal);
};

const loaders: Record<SiteCatalogKind, (signal?: AbortSignal) => Promise<ContentCatalog>> = {
    async enemies(signal) {
        const [, data, {enemyCatalogEntries}] = await Promise.all([
            enemyRoster(signal),
            tables(['Enemy', 'EnemyBalancing', 'EnemyMovement', 'EnemyBehavior'], signal),
            import('../../forge/map/map-enemy-candidates.ts')
        ]);
        return enemyCatalogEntries(data);
    },
    async waveRhythms(signal) {
        const [data, {waveRhythmCatalogEntries}] = await Promise.all([
            tables(['SurvivalWaveSettings', 'SurvivalWavePopulation'], signal),
            import('../../forge/map/map-waves.ts')
        ]);
        return waveRhythmCatalogEntries(data);
    },
    async wavePopulations(signal) {
        const [, data, {wavePopulationCatalogEntries}, {officialEnemyName, enemyFamilyNames}, {officialEnemyType}] = await Promise.all([
            enemyRoster(signal),
            tables(['SurvivalWavePopulation'], signal),
            import('../../forge/map/map-waves.ts'),
            import('../../forge/map/map-enemy-candidates.ts'),
            import('../../forge/map/map-enemy-mounts.ts')
        ]);
        const entries = wavePopulationCatalogEntries(data, enemyId => {
            const name = officialEnemyName(enemyId),
                family = officialEnemyType(enemyId)?.family ?? undefined;
            return {...(name ? {zh: name.zh, en: name.en} : {zh: String(enemyId), en: String(enemyId)}), ...(family ? {family} : {})};
        });
        return {entries, tagNames: new Map(Object.entries(enemyFamilyNames()).map(([family, name]) => ['family:' + family, name] as const))};
    },
    async items(signal) {
        const [, data, resources, {itemCatalogEntries}, {consumableCatalogEntries, mapConsumables}, {loadRundownEquipmentCatalog, loadWorkshopEquipment}] =
            await Promise.all([
                import('../../forge/lib/data-resource.ts').then(module => module.preloadDataResources(workshopHomeDataResources, signal)),
                tables(['Item'], signal),
                import('../logic/resource-data.ts').then(module => module.loadResourceCatalog()),
                import('../../forge/map/map-fixed-placement.ts'),
                import('../../forge/map/map-consumables.ts'),
                import('../../shared/storage/rundown-equipment.ts')
            ]);
        const names = new Map((resources.kinds.find(row => row.kind === 'item')?.entries ?? []).map(row => [row.id, row] as const));
        let mine: CatalogEntry[] = [];
        try {
            mine = consumableCatalogEntries(mapConsumables(await loadWorkshopEquipment(await loadRundownEquipmentCatalog(signal)), data));
        } catch (error) {
            console.info('content-catalog-own-consumables-skipped', error);
        }
        return {entries: [...itemCatalogEntries(data.Item?.Blocks, names), ...mine]};
    },
    async scans(signal) {
        const [data, {scanCatalogEntries}, {nativeScanFacts}] = await Promise.all([
            tables(['ChainedPuzzle'], signal),
            import('../../forge/map/map-scan-names.ts'),
            import('../../forge/map/map-scan-preview.ts')
        ]);
        await nativeScanFacts.load(signal);
        return {entries: scanCatalogEntries(data.ChainedPuzzle?.Blocks ?? [])};
    },
    async sentries(signal) {
        const [, {loadSentryGear}, {sentryCatalogEntries}, {equipmentReferenceKey}] = await Promise.all([
            import('../../forge/lib/data-resource.ts').then(module => module.preloadDataResources(workshopHomeDataResources, signal)),
            import('../map/inspector/map-system-objects.tsx'),
            import('../../forge/map/map-sentry-equipment.ts'),
            import('../../forge/rundown-equipment-reference.ts')
        ]);
        const gear = await loadSentryGear();
        return {
            entries: sentryCatalogEntries(
                gear.catalog,
                gear.tools.map(({item}) => ({key: equipmentReferenceKey(item.reference), name: item.name}))
            )
        };
    },
    async containers() {
        const {t} = await import('../../shared/i18n/i18n.ts');
        return {
            entries: (['box', 'locker'] as const).map(id => ({
                kind: 'containers',
                id,
                name: {zh: t('mapPlacement.container.' + id, {}, 'zh'), en: t('mapPlacement.container.' + id, {}, 'en')},
                ...catalogSummary('container', id),
                tags: [],
                use: 'container_add type'
            }))
        };
    },
    async devices() {
        const [{t}, {taskDeviceKinds}] = await Promise.all([import('../../shared/i18n/i18n.ts'), import('../../forge/map/map-task-roles.ts')]);
        return {
            entries: taskDeviceKinds.map(device => {
                const key = 'mapProject.fixed_object_label_' + device.replace('-', '_');
                return {
                    kind: 'devices',
                    id: device,
                    name: {zh: t(key, {}, 'zh'), en: t(key, {}, 'en')},
                    ...catalogSummary('device', device),
                    tags: [],
                    use: "missionDevice_add with a role key of the open level's tasks (map_read catalog/devices)"
                };
            })
        };
    },
    async looks() {
        const [{t}, {placedModelPrototypes}] = await Promise.all([import('../../shared/i18n/i18n.ts'), import('../../forge/map/map-placed-model.ts')]);
        return {
            entries: placedModelPrototypes.map(row => {
                const key = 'mapInspector.placedModel.prototype.' + row.id;
                return {
                    kind: 'looks',
                    id: row.id,
                    name: {zh: t(key, {}, 'zh'), en: t(key, {}, 'en')},
                    ...catalogSummary('look', row.id),
                    tags: [],
                    use: 'interaction_add model; model_place model'
                };
            })
        };
    },
    async templates(signal) {
        const [{preloadDataResources}, {templateCatalogEntries}] = await Promise.all([
            import('../../forge/lib/data-resource.ts'),
            import('../../forge/template-library.ts')
        ]);
        await preloadDataResources(logicHomeDataResources, signal);
        const {forgeTemplates} = await import('../logic/template-catalog.ts');
        return templateCatalogEntries(forgeTemplates());
    },
    async mechanisms(signal) {
        const [{preloadDataResources}, {mechanismCatalogEntries}] = await Promise.all([
            import('../../forge/lib/data-resource.ts'),
            import('../../forge/mechanism-library.ts')
        ]);
        await preloadDataResources([...logicHomeDataResources, 'data/authoring/mechanisms.json'], signal);
        const {mechanismCatalog} = await import('../map/mechanism-catalog.ts');
        return mechanismCatalogEntries(mechanismCatalog().mechanisms);
    },
    async models(signal) {
        const [{loadModelPartsLibrary}, {loadModelPartNames, modelPartSourceName}, {modelEntryPlacementReason}, {modelCatalogEntries}] = await Promise.all([
            import('../../forge/model-parts-library.ts'),
            import('../../shared/render/model-attachment/model-part-copy.ts'),
            import('../../shared/editor/model-source-availability.ts'),
            import('../../shared/editor/add-taxonomy.ts')
        ]);
        const [library] = await Promise.all([loadModelPartsLibrary(signal), loadModelPartNames(signal)]);
        return modelCatalogEntries(library, entry => (entry.source ? modelPartSourceName(entry.source) : entry.name), modelEntryPlacementReason);
    },
    async sounds() {
        const {loadAudioCatalog, soundCatalogEntries} = await import('../audio/audio-data.ts');
        return soundCatalogEntries(await loadAudioCatalog());
    }
};

const loaded = new Map<SiteCatalogKind, Promise<ContentCatalog>>();
/** One kind of the content catalog, read once per page; a failed read is forgotten so the next call tries again. */
export function contentCatalog(kind: SiteCatalogKind, signal?: AbortSignal): Promise<ContentCatalog> {
    let request = loaded.get(kind);
    if (!request) {
        request = Promise.all([readyLanguage('zh', copy), readyLanguage('en', copy)])
            .then(() => loaders[kind](signal))
            .catch(error => {
                loaded.delete(kind);
                throw error;
            });
        loaded.set(kind, request);
    }
    return request;
}
