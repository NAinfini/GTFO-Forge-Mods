import {mapFixedItemEquipmentName} from '../../forge/map/map-consumables.ts';
import {fixedEnemyIntents, fixedEnemyIsScout, fixedEnemyTypeLabel, fixedItemName} from '../../forge/map/map-fixed-placement.ts';
import {isFixedTaskObject} from '../../forge/map/map-fixed-task-objects.ts';
import {authoredEnemyReference, officialEnemyType} from '../../forge/map/map-enemy-mounts.ts';
import type {MapProject, MapFixedEnemy, MapFixedItem} from '../../forge/map/map-types.ts';
import {getLanguage, t, localized} from '../../shared/i18n/i18n.ts';
import type {MapState} from './state/map-state.ts';
import {taskObjectRole} from '../../forge/map/map-task-roles.ts';
import {enemyFamilyNames} from '../../forge/map/map-enemy-candidates.ts';

const tr = (key: string, params?: Record<string, unknown>) => t('map.' + key, params as never);

/** Shared object labels; reading a title never imports or mounts an inspector. */
export const intentKey = (intent: string): string => 'fixedIntent' + intent[0].toUpperCase() + intent.slice(1);
export const fixedEnemyIntentChoices = (enemy?: MapFixedEnemy, project?: MapProject): {value: string; label: string}[] =>
    (!enemy
        ? fixedEnemyIntents
        : fixedEnemyIsScout(enemy.typeId, project)
          ? ['scout', 'aggressive']
          : fixedEnemyIntents.filter(intent => intent !== 'scout')
    ).map(intent => ({
        value: intent,
        label: tr(intentKey(intent))
    }));
/** Copied Enemy blocks own their authored names; a missing copy is never its prototype. */
export function authoredEnemyTitle(project: MapProject | null, reference: unknown): string | null {
    const variant = authoredEnemyReference(reference);
    if (!variant) return null;
    const block = project?.native?.blocks.find(row => row.id === variant.id && row.type === 'Enemy');
    if (!block) return t('mapWaves.enemyMissing');
    return typeof block.fields.name === 'string' && block.fields.name.trim() ? block.fields.name : t('mapWaves.unnamedEnemy');
}
export function enemyTitle(store: MapState, enemy: MapFixedEnemy): string {
    // 自制敌人显示作品名；原版用官方中文名，同一种敌人有几种原版类型时加类型后缀（白皮 · 刷怪）。初始状态由调用方另列。
    const authored = authoredEnemyTitle(store.doc.project, enemy.typeId);
    if (authored !== null) return authored;
    const common = enemyFamilyNames()[enemy.enemyId];
    return officialEnemyType(enemy.typeId)
        ? fixedEnemyTypeLabel(enemy.typeId)
        : common
          ? localized(common)
          : store.doc.catalog.find(row => row.familyId === enemy.enemyId)?.name || enemy.enemyId;
}
export function fixedItemTitle(store: MapState, project: MapProject, item: MapFixedItem): string {
    // 任务设备带上它在任务里是哪一台（「发电机 · 第 2 台发电机」），大纲、检查器抬头和关系标签都读这一句。
    if (isFixedTaskObject(item)) {
        const role = taskObjectRole(project, item);
        return t('mapProject.fixed_object_label_' + item.kind.replace('-', '_')) + (role ? ' · ' + role.title : '');
    }
    if (item.kind === 'door-key') return tr('fixedDoorKeyLabel', {door: project.doors.find(row => row.id === item.doorId)?.name ?? item.doorId});
    if (item.kind === 'bulkhead-controller') return tr('fixedBulkheadController');
    if (item.kind === 'container') return t('mapPlacement.container.' + item.containerType);
    if (item.reference) return mapFixedItemEquipmentName(item, store.doc.consumables) ?? t('mapInspector.itemSource.missing');
    const entry = store.doc.itemCatalog?.find(row => row.itemId === item.itemId);
    if (entry) return fixedItemName(entry);
    return store.doc.itemCatalog ? fixedItemName({itemId: item.itemId}) : t('mapInspector.itemCatalogLoading');
}
