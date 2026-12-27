// Read-only balance inventory: stable author identities and usable configured values for the
// analysis workspace. It compiles nothing, writes nothing into its inputs and never turns an
// author budget into a verified enemy count or a multiplier into a resource amount.
// `missing[].path` is a JSON path into the input project; a path containing `[]`, such as
// `zones[].enemies[].count`, describes a class of rows instead of one row.
// Missing and invalid are different from explicitly off: an absent field is null and reported,
// a value the editor cannot use is null and reported, while 0 is an author switch that is kept
// as 0 without a report. Nothing unusable is ever returned as a configured value.
import type {MapProject, NativeBlock} from '../../../forge/map/map-types.ts';
import {nativeObject} from '../../../forge/map/map-native-values.ts';
import type {NativeGameData} from '../../../forge/map/map-native-types.ts';
import {mapProjectConstraints} from '../../../forge/map/map-project-base.ts';
import {budgetEnemyTarget} from '../../../forge/map/map-enemy-mounts.ts';
import {t} from '../../../shared/i18n/i18n.ts';
import {assertForgeJson, isRecord, isFiniteNumber} from '../../../forge/json.ts';
import {zoneTitle} from '../../../forge/map/map-zone-alias.ts';

// Native field names belong to map-native-supplies.ts. The parity test keeps these tuples
// equal to its canonical lists, so no second field vocabulary can drift in here.
export const balanceSupplyKinds = ['Health', 'WeaponAmmo', 'ToolAmmo', 'Disinfection'] as const;
const balanceDistributionTypes = ['ConsumableDistribution', 'BigPickupDistribution'] as const;
export type BalanceSupplyKind = (typeof balanceSupplyKinds)[number];
type BalanceDistributionType = (typeof balanceDistributionTypes)[number];
/** An untouched author expression such as `{$ref:'block',id}` or the native DataBlock id it stands for. */
type BalanceInventoryReference = number | NativeBlock | null;
interface BalanceInventoryZone {
    id: string | null;
    name: string | null;
    layoutId: string | null;
}
/** `budget` is the configured random count (a single value: the native zone population has no range).
 *  `variantBlockId` names the authored Enemy block a variant row spawns; `typeId` is then the official
 *  type that variant copies. */
interface BalanceInventoryEnemy {
    zoneId: string | null;
    budgetId: string | null;
    enemyId: string | null;
    typeId: string | null;
    variantBlockId: string | null;
    budget: number | null;
    unit: 'author-count';
    evidence: 'configured';
}
interface BalanceInventorySupplies {
    zoneId: string | null;
    multipliers: Record<BalanceSupplyKind, number | null>;
    distributionRefs: Record<BalanceDistributionType, BalanceInventoryReference>;
}
interface BalanceInventoryFog {
    environment: NativeBlock | null;
    initial: {reference: BalanceInventoryReference; sourceId: number | null; block: NativeBlock | null} | null;
}
interface BalanceInventoryMissing {
    path: string;
    reason: string;
}
export interface BalanceInventory {
    zones: BalanceInventoryZone[];
    enemies: BalanceInventoryEnemy[];
    supplies: BalanceInventorySupplies[];
    fog: BalanceInventoryFog;
    missing: BalanceInventoryMissing[];
}

const clone = <T>(value: T): T => structuredClone(value);

/** `data` is the loaded DataBlock document (`data[Type].Blocks`), not a compiled native view. */
export function collectBalanceInventory(project: MapProject, data?: NativeGameData): BalanceInventory {
    if (!isRecord(project)) throw new TypeError(t('mapBalanceInventory.mapProjectRequired'));
    const missing: BalanceInventoryMissing[] = [],
        zones: BalanceInventoryZone[] = [],
        enemies: BalanceInventoryEnemy[] = [],
        supplies: BalanceInventorySupplies[] = [];
    const note = (path: string, reason: string) => {
        missing.push({path, reason});
    };
    const native = project.native ?? null;
    const layouts = native && Array.isArray(native.layouts) ? native.layouts : [];
    const blocks = native && Array.isArray(native.blocks) ? native.blocks : [];
    if (!native) note('native', t('mapBalanceInventory.noNativeAuthoringData'));
    else if (!Array.isArray(native.layouts)) note('native.layouts', t('mapBalanceInventory.nativeLayoutListNotArray'));
    const sourceZones = Array.isArray(project.zones) ? project.zones : [];
    if (!Array.isArray(project.zones)) note('zones', t('mapBalanceInventory.projectZonesNotArray'));
    // A distribution field is either a native DataBlock id or a reference to an authored block.
    // Both are kept as written; neither is resolved into item rows or spawn counts here.
    const distributionReference = (value: unknown, type: BalanceDistributionType, path: string): BalanceInventoryReference => {
        const what = t('mapBalanceInventory.distribution.' + type);
        if (value === undefined || value === null) {
            note(path, t('mapBalanceInventory.zoneHasNoDistributionField', {type: what}));
            return null;
        }
        if (value === 0) return 0;
        if (typeof value === 'number') {
            if (!Number.isSafeInteger(value) || value < 0) {
                note(path, t('mapBalanceInventory.distributionReferenceNotId', {type: what}));
                return null;
            }
            const table = data?.[type];
            if (Array.isArray(table?.Blocks) && !table.Blocks.some(block => block.persistentID === value))
                note(path, t('mapBalanceInventory.nativeDataHasNoDistributionId', {type: what, value}));
            return value;
        }
        if (isRecord(value) && value.$ref === 'block' && typeof value.id === 'string') {
            if (!blocks.some(block => block.id === value.id && block.type === type))
                note(path, t('mapBalanceInventory.authoredBlockMissing', {type: what, id: value.id}));
            return {$ref: 'block', id: value.id};
        }
        note(path, t('mapBalanceInventory.unsupportedAuthorExpression', {type: what}));
        return null;
    };
    sourceZones.forEach((zone, index) => {
        const zonePath = `zones[${index}]`;
        const id = typeof zone?.id === 'string' && zone.id ? zone.id : null,
            name = id ? zoneTitle(project, id) : null,
            layoutId = typeof zone?.layoutId === 'string' && zone.layoutId ? zone.layoutId : null;
        if (!id) note(`${zonePath}.id`, t('mapBalanceInventory.zoneHasNoStableId'));
        const layout = layoutId ? layouts.find(row => row.id === layoutId) : undefined;
        if (!layoutId) note(`${zonePath}.layoutId`, t('mapBalanceInventory.zoneHasNoLayoutId'));
        else if (!layout) note(`${zonePath}.layoutId`, t('mapBalanceInventory.layoutMissing', {layoutId}));
        zones.push({id, name, layoutId});
        // Author budgets are editor counts. Compilation turns each row into a native spawn score,
        // so the raw count is preserved as an author value and never presented as a spawn count.
        const budgets = Array.isArray(zone?.enemies) ? zone.enemies : [];
        if (zone && zone.enemies !== undefined && !Array.isArray(zone.enemies)) note(`${zonePath}.enemies`, t('mapBalanceInventory.enemyBudgetsNotArray'));
        budgets.forEach((budget, budgetIndex: number) => {
            const budgetPath = `${zonePath}.enemies[${budgetIndex}]`;
            const budgetId = typeof budget?.id === 'string' && budget.id ? budget.id : null,
                enemyId = typeof budget?.enemyId === 'string' && budget.enemyId ? budget.enemyId : null;
            // 预算行可以指名官方类型，也可以指向作者变体：分析必须用实际会生成的那一块 Enemy 的原版来源
            // （变体复制了来源块的 balancing/movement，成本也按来源类型算，见 `budgetEnemyTarget`）。
            const resolution = budgetEnemyTarget(project, budget?.typeId, budget?.enemyId);
            const typeId = resolution.target ? resolution.target.source.enemyId : typeof budget?.typeId === 'string' && budget.typeId ? budget.typeId : null;
            if (budget?.typeId !== undefined && !resolution.target) {
                const reference = isRecord(budget.typeId) && budget.typeId.$ref ? budget.typeId.id : budget.typeId;
                note(`${budgetPath}.typeId`, t('mapBalanceInventory.enemyBudgetTypeUnusable', {typeId: String(reference)}));
            }
            const raw = budget?.count,
                limit = mapProjectConstraints.maxEnemyBudget;
            // Any finite, non-negative number the project accepts is a configured count (native EnemyGroup.MaxScore
            // is a Single, so fractional budgets are real); every other value is reported by path and returned as null.
            const usable = isFiniteNumber(raw) && raw >= 0 && raw <= limit;
            if (!budgetId) note(`${budgetPath}.id`, t('mapBalanceInventory.enemyBudgetHasNoStableId'));
            if (!enemyId) note(`${budgetPath}.enemyId`, t('mapBalanceInventory.enemyBudgetHasNoEnemyType'));
            if (raw === undefined || raw === null) note(`${budgetPath}.count`, t('mapBalanceInventory.enemyBudgetHasNoCount'));
            else if (typeof raw !== 'number') note(`${budgetPath}.count`, t('mapBalanceInventory.enemyBudgetCountNotNumber'));
            else if (!Number.isFinite(raw)) note(`${budgetPath}.count`, t('mapBalanceInventory.enemyBudgetCountNotFinite'));
            else if (raw < 0) note(`${budgetPath}.count`, t('mapBalanceInventory.enemyBudgetCountNegative'));
            else if (raw > limit) note(`${budgetPath}.count`, t('mapBalanceInventory.enemyBudgetCountOverLimit', {limit}));
            enemies.push({
                zoneId: id,
                budgetId,
                enemyId,
                typeId,
                variantBlockId: resolution.target?.blockId ?? null,
                budget: usable ? raw : null,
                unit: 'author-count',
                evidence: 'configured'
            });
        });
        const fields = nativeObject(zone?.nativeFields);
        if (!fields) note(`${zonePath}.nativeFields`, t('mapBalanceInventory.zoneHasNoNativeFields'));
        const multipliers: Record<BalanceSupplyKind, number | null> = {Health: null, WeaponAmmo: null, ToolAmmo: null, Disinfection: null};
        const distributionRefs: Record<BalanceDistributionType, BalanceInventoryReference> = {ConsumableDistribution: null, BigPickupDistribution: null};
        for (const kind of balanceSupplyKinds) {
            const field = `${kind}Multi`,
                value = fields ? fields[field] : undefined,
                fieldPath = `${zonePath}.nativeFields.${field}`,
                what = t('mapBalanceUi.helper.supply.' + kind);
            multipliers[kind] = isFiniteNumber(value) && value >= 0 ? value : null;
            if (!fields) continue;
            if (value === undefined || value === null) note(fieldPath, t('mapBalanceInventory.multiplierNotConfigured', {kind: what}));
            else if (typeof value !== 'number') note(fieldPath, t('mapBalanceInventory.multiplierNotNumber', {kind: what}));
            else if (!Number.isFinite(value)) note(fieldPath, t('mapBalanceInventory.multiplierNotFinite', {kind: what}));
            else if (value < 0) note(fieldPath, t('mapBalanceInventory.multiplierNegative', {kind: what}));
        }
        for (const type of balanceDistributionTypes) {
            const field = `${type}InZone`;
            distributionRefs[type] = fields ? distributionReference(fields[field], type, `${zonePath}.nativeFields.${field}`) : null;
        }
        supplies.push({zoneId: id, multipliers, distributionRefs});
    });
    let environment: NativeBlock | null = null;
    if (isRecord(project.environment)) {
        assertForgeJson(project.environment, 'balance environment');
        const parsed = nativeObject(project.environment);
        environment = parsed ? clone(parsed) : null;
    }
    if (!environment) note('environment', t('mapBalanceInventory.noEnvironmentObject'));
    // The initial fog reference is a per-expedition field. Authored fog is read from the author
    // block's current fields; `sourceId` only records which native block it came from and never
    // supplies values. The native fields hold DensityHeightAltitude/Range/MaxBoost and Infection,
    // which are altitude thresholds rather than a walkable fog area.
    const levelFields = native?.levelFields ?? null;
    const expedition = nativeObject(levelFields?.Expedition) ?? null;
    const fogPath = 'native.levelFields.Expedition.FogSettings',
        rawFog = expedition ? expedition.FogSettings : undefined;
    const fogTable = data?.FogSettings,
        fogBlocks = fogTable?.Blocks ?? null;
    const fogBlock = (id: number) => fogBlocks?.find(block => block.persistentID === id) ?? null;
    const fogUnavailable = (id: number) =>
        fogBlocks ? t('mapBalanceInventory.fogBlockMissingInLoadedData', {id}) : t('mapBalanceInventory.fogBlockMissingWithoutData', {id});
    let initial: BalanceInventoryFog['initial'] = null;
    if (rawFog === undefined || rawFog === null) note(fogPath, t('mapBalanceInventory.noInitialFogReference'));
    else if (rawFog === 0) initial = {reference: 0, sourceId: null, block: null};
    else if (typeof rawFog === 'number') {
        if (!Number.isSafeInteger(rawFog) || rawFog < 0) note(fogPath, t('mapBalanceInventory.fogReferenceNotId'));
        else {
            const block = fogBlock(rawFog);
            initial = {reference: rawFog, sourceId: rawFog, block: block ? clone(block) : null};
            if (!block) note(fogPath, fogUnavailable(rawFog));
        }
    } else if (isRecord(rawFog) && rawFog.$ref === 'block' && typeof rawFog.id === 'string') {
        const owner = blocks.find(block => block.id === rawFog.id && block.type === 'FogSettings');
        const sourceId = owner && typeof owner.sourceId === 'number' ? owner.sourceId : null,
            fields = owner?.fields ?? null;
        initial = {reference: {$ref: 'block', id: rawFog.id}, sourceId, block: fields ? clone(fields) : null};
        if (!owner) note(fogPath, t('mapBalanceInventory.authoredFogBlockMissing', {id: rawFog.id}));
        else if (!fields) note(fogPath, t('mapBalanceInventory.authoredFogBlockHasNoFields', {id: rawFog.id}));
    } else note(fogPath, t('mapBalanceInventory.unsupportedFogReference'));
    if (enemies.length) missing.push({path: 'zones[].enemies[].count', reason: t('mapBalanceInventory.authorBudgetsAreNotSpawnScores')});
    return {zones, enemies, supplies, fog: {environment, initial}, missing};
}
