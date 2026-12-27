import type {LibraryProject} from '../../shared/storage/project-library.ts';
import type {PackIdentity} from '../../shared/editor/content-pack-draft.ts';
import type {EquipmentProject} from '../../forge/equipment/workshop-data.ts';
import type {EnemyDraft} from '../../forge/enemy/enemy-editor-model.ts';
import {readGraphDocument} from '../../forge/graph-document.ts';
import {getLanguage} from '../../shared/i18n/i18n.ts';

/** The community author form delegates preview checks to each domain's production exporter. */
export async function authorContentPack(item: LibraryProject, identity: PackIdentity, signal: AbortSignal) {
    const language = getLanguage();
    if (item.kind === 'weapon') {
        const [{loadEquipmentCatalog}, {exportWeaponContentPack}, {preloadDataResources}, {workshopEditorDataResources}] = await Promise.all([
            import('../../shared/storage/document-library.ts'),
            import('../workshop/weapon-content-pack.ts'),
            import('../../forge/lib/data-resource.ts'),
            import('../../forge/lib/data-resource-paths.ts')
        ]);
        // 社区页只预载核心资源；武器导出和工坊一样要先备齐装备编辑器的数据。
        await preloadDataResources(workshopEditorDataResources, signal);
        return exportWeaponContentPack({...identity, state: item.project as EquipmentProject, catalog: await loadEquipmentCatalog(signal), language});
    }
    if (item.kind === 'enemy') {
        const {exportEnemyContentPack} = await import('../enemy-editor/enemy-content-pack.ts');
        return exportEnemyContentPack({...identity, draft: item.project as EnemyDraft, language, signal});
    }
    const {exportBehaviorContentPack} = await import('../logic/behavior-content-pack.ts');
    return exportBehaviorContentPack({...identity, document: readGraphDocument(item.project), language});
}
