import {waveRoles, wavePlan} from '../../../forge/survival-wave.ts';

import {t} from '../../../shared/i18n/i18n.ts';
import {nativeNumber} from '../../../forge/map/map-native-values.ts';
import {type NativeDataBlock, type NativeEditingDocument, type NativeGameData} from '../../../forge/map/map-native-types.ts';
import {scoutResource} from '../map-native-shared-resources.ts';

/** 预算模式的只数与节奏都由 `survival-wave.ts`（原版生存波算法）推出；这里只排成文字。 */
function scoutState(game: NativeEditingDocument, data: NativeGameData) {
    const wave = scoutResource(game, data, 'wave'),
        population = scoutResource(game, data, 'population');
    if (!wave || !population) return null;
    // 名单里实际填了敌人、并且原版会刷的档位。
    return {wave, active: waveRoles(wave, population).filter(role => (nativeNumber(population['WaveRole' + role.name]) ?? 0) > 0)};
}
const budgetText = (wave: NativeDataBlock) =>
    wave.m_populationPointsTotal === -1
        ? t('mapLevel.scoutUnlimited')
        : t('mapLevel.scoutBudgetValue', {points: nativeNumber(wave.m_populationPointsTotal) ?? 0});
const rangeText = ({min, max}: {min: number; max: number}) => (min === max ? String(min) : `${min}–${max}`);
/** 按原版算法推一遍：每组几只、一波几组、总共几只几波；写了却永远刷不出的档位单独说明。 */
export function wavePlanText(wave: NativeDataBlock): string {
    const plan = wavePlan(wave);
    const blocked = plan.blockedRoles.length
        ? ' ' + t('mapLevel.scoutRoleNever', {roles: plan.blockedRoles.map(role => t('mapWaves.list.role.' + role)).join('、')})
        : '';
    if (plan.event?.enemies.max === 0) return t('mapLevel.scoutPlanEmpty');
    const group = rangeText(plan.perGroup),
        groups = plan.groupsPerWave ? rangeText(plan.groupsPerWave) : '';
    if (!plan.event) return t(plan.groupsPerWave ? 'mapLevel.scoutPlanUnlimited' : 'mapLevel.scoutPlanContinuous', {group, groups}) + blocked;
    return (
        t('mapLevel.scoutPlanLimited', {
            group,
            groups,
            enemies: rangeText(plan.event.enemies),
            waves: rangeText(plan.event.waves),
            count: plan.event.enemies.max
        }) + blocked
    );
}
/** 估算只数：原版算法推出的整个事件范围（每次抽哪一档由游戏现场随机）。不设总点数的一直刷，没有总只数，单独数出来。 */
export type WavePair = {settings: NativeDataBlock | undefined; population: NativeDataBlock | undefined};
export type WaveEstimate = {min: number; max: number; unlimited: number};
export function waveEstimate(pairs: readonly WavePair[]): WaveEstimate {
    let min = 0,
        max = 0,
        unlimited = 0;
    for (const {settings, population} of pairs) {
        if (!settings || !population) continue;
        const plan = wavePlan(settings, population);
        if (!plan.event) {
            unlimited++;
            continue;
        }
        min += plan.event.enemies.min;
        max += plan.event.enemies.max;
    }
    return {min, max, unlimited};
}
/** “12” 或 “8–16”；数量用于英文单复数。 */
function countRange(min: number, max: number): {range: string; count: number} {
    return {range: rangeText({min, max}), count: max};
}
/** 波次标题旁的一小段：“估算约 N 只”，有不限量的组时补上几组不限量；什么都不刷时为空。 */
export function waveEstimateText({min, max, unlimited}: WaveEstimate): string {
    const {range, count} = countRange(min, max);
    if (count > 0 && unlimited) return t('mapLevel.waveEstimateMixed', {range, count, unlimited});
    if (count > 0) return t('mapLevel.waveEstimate', {range, count});
    return unlimited ? t('mapLevel.waveEstimateUnlimited', {unlimited}) : '';
}
/** 列表里那一行的第二行：读不到、名单为空，或者总点数。 */
export function scoutRowText(game: NativeEditingDocument, data: NativeGameData): string {
    const state = scoutState(game, data);
    return !state ? t('mapLevel.scoutUnavailable') : !state.active.length ? t('mapLevel.scoutOff') : budgetText(state.wave);
}
