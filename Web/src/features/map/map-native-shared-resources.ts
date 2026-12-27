import {blockFor} from '../../forge/map/map-native-lookup.ts';
import {nativeObject} from '../../forge/map/map-native-values.ts';
import {type NativeDataBlock, type NativeGameDocument, type NativeGameData} from '../../forge/map/map-native-types.ts';

/** 关卡还没写自己的侦察字段时，游戏用的是编译底稿那一关（`presetId`，`<Rundown>:<Tier>:<下标>`）的值：
 *  原版 109 关里 98 关是侦察设置 3「Scout SSpM」（总 12 点）+ 敌人池 1「Baseline」。 */
function scoutId(game: NativeGameDocument, data: NativeGameData, field: string): number {
    const own = Number(nativeObject(game.level.Expedition)?.[field] ?? 0);
    if (own) return own;
    const [rundown, tier, index] = String(game.presetId).split(':');
    const tierRows = data.Rundown?.Blocks.find(block => block.persistentID === Number(rundown))?.['Tier' + tier];
    const level = Array.isArray(tierRows) ? nativeObject(tierRows[Number(index)]) : undefined;
    return Number(nativeObject(level?.Expedition)?.[field] ?? 0);
}

/** Customize this expedition's scout response without editing a door or the source catalog. */
export function scoutResource(game: NativeGameDocument, data: NativeGameData, part: 'wave' | 'population'): NativeDataBlock | undefined {
    const field = part === 'wave' ? 'ScoutWaveSettings' : 'ScoutWavePopulation',
        type = part === 'wave' ? 'SurvivalWaveSettings' : 'SurvivalWavePopulation';
    const id = scoutId(game, data, field);
    return id ? blockFor(game, data, type, id) : undefined;
}
