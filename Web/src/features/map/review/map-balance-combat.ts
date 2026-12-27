import {calculateWeapon} from '../../workshop/weapon-calculator.ts';
import {weaponCalculationContext} from '../../workshop/weapon-context.ts';
import {effectiveStats, equipmentType, validateState} from '../../../forge/equipment/workshop-data.ts';
import type {WorkshopCatalog, WorkshopState} from '../../../forge/equipment/workshop-data.ts';
import type {EnemyPreset} from '../../../forge/enemy/enemy-presets.ts';

import {defaultPartShares} from '../../../forge/map/map-balance-settings.ts';
import {weakspotHitPreset} from '../../../forge/combat/weakspot-assumption.ts';

export {nativeBalanceEnemy, nativeBalanceEnemyProblem, authoredBalanceEnemy, authoredBalanceEnemyProblem} from './map-balance-enemy.ts';

export type BalancePool = 'standard' | 'special' | 'tool';
export interface BalanceWeaponUse {
    pool: BalancePool | null;
    sentry: boolean;
    problem: string | null;
}
/** 这件装备在平衡里怎么用：主武器吃标准弹药，副武器吃特殊弹药，哨戒枪吃工具弹药；其余工具与近战不参与算弹药。 */
export function balanceWeaponUse(catalog: WorkshopCatalog, state: WorkshopState, official = false): BalanceWeaponUse {
    const template = catalog.templates.find(candidate => candidate.id === state.templateId);
    if (!template) return {pool: null, sentry: false, problem: 'missingTemplate'};
    // 官方装备已在目录入口核对；原版 ID 不受装备工坊给自创装备保留的编号范围约束。
    if (!official && !validateState(catalog, state).valid) return {pool: null, sentry: false, problem: 'invalidWeapon'};
    const kind = equipmentType(state).key;
    if (template.kind === 'sentry') return {pool: 'tool', sentry: true, problem: null};
    if (template.kind !== 'weapon') return {pool: null, sentry: false, problem: null};
    return kind === 'main'
        ? {pool: 'standard', sentry: false, problem: null}
        : kind === 'special'
          ? {pool: 'special', sentry: false, problem: null}
          : {pool: null, sentry: false, problem: 'wrongEquipmentSlot'};
}

/** 全部命中时，按各部位份额杀一只的弹药与发数。 */
export interface BalanceKillCost {
    ammo: number | null;
    shots: number | null;
    reason: string | null;
}
export function balanceKillCost(
    catalog: WorkshopCatalog,
    state: WorkshopState,
    preset: EnemyPreset,
    distance: number,
    shares = defaultPartShares(preset)
): BalanceKillCost {
    const template = catalog.templates.find(candidate => candidate.id === state.templateId);
    if (!template) return {ammo: null, shots: null, reason: 'missingTemplate'};
    if (
        Object.keys(shares).length !== preset.parts.length ||
        preset.parts.some(part => !Object.hasOwn(shares, part.id)) ||
        Object.values(shares).some(value => !Number.isFinite(value) || value < 0 || value > 1) ||
        Math.abs(Object.values(shares).reduce((a, b) => a + b, 0) - 1) > 1e-9
    )
        return {ammo: null, shots: null, reason: 'invalidHitShares'};
    const stats = effectiveStats(template, state.stats),
        context = weaponCalculationContext(catalog, state, template);
    const target = {...preset, parts: preset.parts.map(part => ({...part, weight: shares[part.id]!}))};
    // Sample at 10% weak-spot steps and interpolate between them, so rates between sample points are predicted too.
    // Within each sample, every individual part keeps the author's relative share.
    const rate = target.parts.reduce((sum, part) => sum + (part.weakspot ? part.weight : 0), 0),
        rawPosition = rate * 10;
    const position = Math.abs(rawPosition - Math.round(rawPosition)) < 1e-9 ? Math.round(rawPosition) : rawPosition;
    const low = Math.floor(position),
        high = Math.ceil(position),
        fraction = position - low;
    const sample = (step: number) =>
        calculateWeapon(stats, weakspotHitPreset(target, step / 10), {mode: 'custom', partId: '', distance, accuracy: 100}, template.kind, context);
    const left = sample(low),
        right = high === low ? left : sample(high);
    const failure = (result: ReturnType<typeof calculateWeapon>) =>
        !result.kill
            ? (result.error ?? result.killReason ?? 'noKill')
            : !Number.isFinite(result.kill.resource) || !Number.isFinite(result.kill.shots)
              ? 'numericLimit'
              : null;
    const reason = failure(left) ?? failure(right);
    if (reason || !left.kill || !right.kill) return {ammo: null, shots: null, reason};
    return {
        ammo: left.kill.resource + (right.kill.resource - left.kill.resource) * fraction,
        shots: left.kill.shots + (right.kill.shots - left.kill.shots) * fraction,
        reason: null
    };
}
