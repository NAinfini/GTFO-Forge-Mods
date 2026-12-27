import {effectiveStats, equipmentType, type WorkshopTemplate, type WorkshopCatalog, type WorkshopState} from '../../forge/equipment/workshop-data.ts';
import {isRecord, errorMessage, isFiniteNumber} from '../../forge/json.ts';
import {finiteSingle} from '../../forge/map/map-room-point.ts';
import {type ReloadTrigger} from './weapon-timing.ts';
import {gameClipSize} from './weapon-calculator.ts';

export interface WeaponCalculationContext {
    clipMultiplier: number;
    reloadMultiplier: number;
    reloadSequence?: ReloadTrigger[];
    ammoCapacity?: number;
    error?: string;
    /** Item.ClassAmmoCostFactor from this sentry's native Item row (including authored overrides). */
    classAmmoCostFactor?: number;
    /** Native aiming direction, not a probability of hitting a weakspot. */
    sentryAimTarget?: 'head' | 'body';
}
const finiteNonnegative = (value: unknown): value is number => isFiniteNumber(value) && value >= 0;

/** 作者按游戏里看到的容量填：换回最小的基础容量，使游戏里至少有这么多发（能恰好相等时就相等，否则向上取整）。
 *  即大于 (容量 − 1) / 倍率 的最小整数。倍率为 0 时原样存。 */
export const baseClipSize = (shown: number, multiplier: number) =>
    multiplier > 0 ? (shown <= 0 ? 0 : Math.floor(Math.round(((shown - 1) / multiplier) * 1e6) / 1e6) + 1) : shown;
/** 换弹时间同理，只是不取整。 */
export const baseReloadTime = (shown: number, multiplier: number) => (multiplier > 0 ? shown / multiplier : shown);

/** 换了弹匣（或随机外观、恢复部件）之后，游戏里的弹匣容量与换弹时间保持不变：按新弹匣的倍率把基础值换算回去。 */
export function keepMagazineValues(catalog: WorkshopCatalog, template: WorkshopTemplate, before: WorkshopState, after: WorkshopState): WorkshopState {
    if (template.kind !== 'weapon' || before.parts.mag === after.parts.mag) return after;
    const was = weaponCalculationContext(catalog, before, template),
        now = weaponCalculationContext(catalog, after, template);
    const clip = before.stats.DefaultClipSize,
        reload = before.stats.DefaultReloadTime;
    if (was.error || now.error || typeof clip !== 'number' || typeof reload !== 'number') return after;
    return {
        ...after,
        stats: {
            ...after.stats,
            DefaultClipSize: baseClipSize(gameClipSize(clip, was.clipMultiplier), now.clipMultiplier),
            DefaultReloadTime: baseReloadTime(reload * was.reloadMultiplier, now.reloadMultiplier)
        }
    };
}
const reloadRow = (value: unknown): value is {Type: string | number; TriggerTime: number} =>
    isRecord(value) && finiteNonnegative(value.TriggerTime) && (typeof value.Type === 'string' || typeof value.Type === 'number');

// The editable archetype remains raw. Resolve selected native parts per render
// so modifiers are neither accumulated nor written back into shared templates.
export function weaponCalculationContext(catalog: WorkshopCatalog, state: WorkshopState, template: WorkshopTemplate): WeaponCalculationContext {
    const result: WeaponCalculationContext = {clipMultiplier: 1, reloadMultiplier: 1};
    if (template.kind === 'sentry') {
        const aim = effectiveStats(template, state.stats).Sentry_ForceAimTowardsBody;
        if (typeof aim === 'boolean') result.sentryAimTarget = aim ? 'body' : 'head';
        const item = state.nativeTables?.Item;
        const factor = item && Object.hasOwn(item, 'ClassAmmoCostFactor') ? item.ClassAmmoCostFactor : template.baseItem.ClassAmmoCostFactor;
        if (!finiteSingle(factor) || factor < 0) result.error = 'invalidCalculationContext';
        else result.classAmmoCostFactor = factor;
        return result;
    }
    if (template.kind !== 'weapon') return result;
    function part(slot: string): unknown {
        const key = state.parts[slot];
        if (!key) return undefined;
        const selected = catalog.parts.find(candidate => candidate.key === key);
        const block = selected && catalog.partBlocks[selected.component]?.find(candidate => candidate.persistentID === selected.id);
        if (!block) throw Error('partDataUnavailable');
        return block;
    }
    try {
        const mag = part('mag'),
            front = part('front'),
            stock = part('stock');
        if (mag !== undefined) {
            if (!isRecord(mag) || !finiteNonnegative(mag.ClipSizeMultiplier) || !finiteNonnegative(mag.ReloadTimeMultiplier)) throw Error('invalidModifiers');
            result.clipMultiplier = mag.ClipSizeMultiplier;
            result.reloadMultiplier = mag.ReloadTimeMultiplier;
        }
        const sequence =
            isRecord(front) && Array.isArray(front.ReloadSequence) && front.ReloadSequence.length
                ? front.ReloadSequence
                : isRecord(stock) && Array.isArray(stock.ReloadSequence)
                  ? stock.ReloadSequence
                  : undefined;
        // The pinned JSON represents the same enum as names; only DoUpdateAmmo
        // changes fill timing. All other events still contribute TriggerTime.
        if (sequence !== undefined) {
            if (sequence.some(trigger => !reloadRow(trigger))) throw Error('invalidReload');
            result.reloadSequence = sequence.filter(reloadRow).map(trigger => ({
                Type: trigger.Type === 'DoUpdateAmmo' ? 6 : typeof trigger.Type === 'number' ? trigger.Type : 0,
                TriggerTime: trigger.TriggerTime
            }));
        }
        // 弹药容量跟工程分类走：同一把枪改成 special 就吃次要武器的弹药预算。
        const slot = equipmentType(state).inventorySlot;
        const capacity = slot === 'GearStandard' ? catalog.ammoCapacities?.standard : slot === 'GearSpecial' ? catalog.ammoCapacities?.special : undefined;
        if (capacity !== undefined) {
            if (!finiteNonnegative(capacity)) throw Error('invalidAmmoCapacity');
            result.ammoCapacity = capacity;
        }
    } catch (error) {
        result.error = errorMessage(error);
    }
    return result;
}
