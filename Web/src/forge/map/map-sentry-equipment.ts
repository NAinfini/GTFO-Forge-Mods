import {equipmentBehavior, equipmentProjectSchema, isConsumableProject, type WorkshopCatalog, type WorkshopState} from '../equipment/workshop-data.ts';
import {
    equipmentReferenceKey,
    resolveRundownEquipment,
    validateWeaponReferences,
    type RundownEquipmentReference,
    type WorkshopEquipmentItem
} from '../rundown-equipment-reference.ts';
import {isRecord, deepCopyForgeJson} from '../json.ts';
import {t} from '../../shared/i18n/i18n.ts';
import type {MapRundown} from './map-document.ts';
import {catalogSummary, type CatalogEntry} from '../lib/catalog-entry.ts';

/** 哨戒炮用的工坊作品；随使用它的地图打进地图包。 */
export interface SentryToolLock {
    reference: RundownEquipmentReference;
    name: string;
}
export interface ResolvedSentryTool {
    lock: SentryToolLock;
    state: WorkshopState;
    objects: string[];
}

export function sentryToolLockValid(value: unknown): value is SentryToolLock {
    if (
        !isRecord(value) ||
        !isRecord(value.reference) ||
        Object.keys(value).sort().join(',') !== 'name,reference' ||
        typeof value.name !== 'string' ||
        !value.name.trim()
    )
        return false;
    try {
        validateWeaponReferences([value.reference]);
        return true;
    } catch {
        return false;
    }
}

export function isSentryTool(state: unknown, catalog: WorkshopCatalog): state is WorkshopState {
    const parsed = equipmentProjectSchema.safeParse(state);
    if (!parsed.success) return false;
    const work = parsed.data;
    if (isConsumableProject(work) || work.equipmentType !== 'tool') return false;
    const template = catalog.templates.find(row => row.id === work.templateId);
    try {
        return !!template && equipmentBehavior(template).key === 'sentry';
    } catch {
        return false;
    }
}

export async function lockSentryTool(item: WorkshopEquipmentItem, catalog: WorkshopCatalog): Promise<SentryToolLock> {
    const state = resolveRundownEquipment({weapons: [item.reference]}, [item])[0];
    if (!isSentryTool(state, catalog)) throw Error(t('mapShell.systemObjects.problem.sentry_tool_kind', {name: item.name}));
    const lock: SentryToolLock = {reference: deepCopyForgeJson(item.reference), name: state.name};
    if (!sentryToolLockValid(lock)) throw Error(t('mapShell.systemObjects.problem.sentry_tool_lock'));
    return lock;
}

/** 按作品去重；找不到这件作品就拒绝，绝不尝试同名作品或原版型号。 */
export async function resolveSentryTools(
    rundown: Pick<MapRundown, 'expeditions'>,
    items: readonly WorkshopEquipmentItem[],
    catalog: WorkshopCatalog | null
): Promise<ResolvedSentryTool[]> {
    const tools = new Map<string, ResolvedSentryTool>(),
        gearIds = new Set<number>();
    for (const level of rundown.expeditions)
        for (const object of level.project.systemObjects ?? []) {
            if (!object.tool) continue;
            const lock = object.tool;
            if (object.kind !== 'sentry' || !sentryToolLockValid(lock)) throw Error(t('mapShell.systemObjects.problem.sentry_tool_lock'));
            const key = equipmentReferenceKey(lock.reference),
                existing = tools.get(key);
            if (existing) {
                existing.objects.push(object.id);
                continue;
            }
            let state;
            try {
                state = resolveRundownEquipment({weapons: [lock.reference]}, items)[0];
            } catch {
                throw Error(t('mapShell.systemObjects.problem.sentry_tool_missing', {name: lock.name}));
            }
            if (!catalog || !isSentryTool(state, catalog)) throw Error(t('mapShell.systemObjects.problem.sentry_tool_kind', {name: lock.name}));
            if (gearIds.has(state.blockId)) throw Error(t('mapShell.systemObjects.problem.sentry_tool_collision', {name: lock.name}));
            gearIds.add(state.blockId);
            tools.set(key, {lock: deepCopyForgeJson(lock), state, objects: [object.id]});
        }
    return [...tools.values()];
}

/** 原版关卡哨戒炮的装备模板：编号与名字。放置面板、助手目录和 `sentry.add` 都读这一份。 */
export function vanillaSentryGear(catalog: WorkshopCatalog): {id: number; name: string}[] {
    return sentryTemplates(catalog).map(row => ({id: row.id, name: String(row.name)}));
}
function sentryTemplates(catalog: WorkshopCatalog) {
    return catalog.templates
        .filter(row => {
            try {
                return equipmentBehavior(row).key === 'sentry';
            } catch {
                return false;
            }
        })
        .filter(row => Number.isSafeInteger(row.id) && row.id > 0);
}
/** The archetype fields a level sentry fires with, as they stand in the vanilla gear. */
const sentryFacts = [
    'FireMode',
    'Damage',
    'DamageFalloff',
    'StaggerDamageMulti',
    'PrecisionDamageMulti',
    'DefaultClipSize',
    'DefaultReloadTime',
    'ShotDelay',
    'BurstShotCount',
    'BurstDelay',
    'ShotgunBulletCount',
    'PiercingBullets',
    'Sentry_StartFireDelay',
    'Sentry_RotationSpeed',
    'Sentry_DetectionMaxRange',
    'Sentry_DetectionMaxAngle'
] as const;
/** 内容库的原版关卡哨戒炮（`sentry_add` 的 `gear`）：编号、名字、一句说明和原版射击数值；玩家自己的哨戒炮工具标 `source:mine`。 */
export function sentryCatalogEntries(catalog: WorkshopCatalog, mine: readonly {key: string; name: string}[]): CatalogEntry[] {
    return [
        ...sentryTemplates(catalog).map(row => ({
            kind: 'sentries',
            id: String(row.id),
            name: {zh: String(row.name), en: String(row.name)},
            ...catalogSummary('sentry', String(row.id)),
            tags: ['source:vanilla', ...(typeof row.archetype?.FireMode === 'string' ? ['fire:' + row.archetype.FireMode.toLowerCase()] : [])],
            aliases: [row.internalName],
            facts: Object.fromEntries(
                sentryFacts.flatMap(field => (row.archetype && row.archetype[field] !== undefined ? [[field, row.archetype[field]]] : []))
            ),
            use: 'sentry_add gear'
        })),
        ...mine.map(row => ({kind: 'sentries', id: row.key, name: {zh: row.name, en: row.name}, tags: ['source:mine'], use: 'sentry_add tool'}))
    ];
}
