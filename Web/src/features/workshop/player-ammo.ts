/** 备弹按「发」换算用的玩家基础数值：原版 PlayerDataBlock 里每种弹药的备弹上限与一个满弹药包补给的量，
 *  与 Rundown 设置「玩家基础数值」读同一份原版块。 */
import * as React from 'react';
import {loadVanillaPlayerBlock} from '../../forge/map/editor-game-data.ts';
import {vanillaPlayerValue} from '../../forge/map/rundown-player.ts';

export interface AmmoSupply {
    max: number;
    pack: number;
}
export type AmmoSupplies = Partial<Record<'GearStandard' | 'GearSpecial' | 'GearClass', AmmoSupply>>;
const ammoNames = {GearStandard: 'Standard', GearSpecial: 'Special', GearClass: 'Class'} as const;

export async function loadVanillaAmmo(signal: AbortSignal): Promise<AmmoSupplies> {
    const block = await loadVanillaPlayerBlock(signal),
        result: AmmoSupplies = {};
    for (const [slot, name] of Object.entries(ammoNames) as [keyof AmmoSupplies, string][]) {
        const max = vanillaPlayerValue(block, `Ammo${name}MaxCap`),
            pack = vanillaPlayerValue(block, `Ammo${name}ResourcePackMaxCap`);
        if (typeof max === 'number' && typeof pack === 'number') result[slot] = {max, pack};
    }
    return result;
}
/** 读原版玩家块；读不到时是 null，界面就不显示发数换算，不猜数。 */
export function useVanillaAmmo(signal: AbortSignal): AmmoSupplies | null {
    const [supplies, setSupplies] = React.useState<AmmoSupplies | null>(null);
    React.useEffect(() => {
        void loadVanillaAmmo(signal)
            .then(result => {
                if (!signal.aborted) setSupplies(result);
            })
            .catch(error => {
                if (!signal.aborted) console.error('Vanilla player ammo unavailable:', error);
            });
    }, [signal]);
    return supplies;
}

/** 这一发的消耗下能带多少发备弹、一个弹药包补几发；消耗为 0 或非法时没有答案。 */
export function ammoRounds(supply: AmmoSupply, cost: unknown): {reserve: number; pack: number} | null {
    if (typeof cost !== 'number' || !Number.isFinite(cost) || cost <= 0) return null;
    return {reserve: Math.floor(supply.max / cost), pack: Math.floor(supply.pack / cost)};
}
/** 按「备弹 N 发」反算每发消耗：取恰好还能带 N 发的那个消耗。 */
export function costForRounds(supply: AmmoSupply, rounds: number): number | null {
    if (!Number.isInteger(rounds) || rounds < 1 || supply.max <= 0) return null;
    let cost = supply.max / rounds;
    if (Math.floor(supply.max / cost) < rounds) cost *= 1 - 1e-9;
    return cost;
}
