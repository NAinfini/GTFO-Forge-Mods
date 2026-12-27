import {isRecord} from '../json.ts';
import {hasMessage, t} from '../../shared/i18n/i18n.ts';
import type {NativeGameData} from './map-native-types.ts';
import {nativeNumber, nativeObject, nativeObjects} from './map-native-values.ts';

/** 原版关卡的正式编号（R6B1、R6AX）：游戏描述里的前缀加关卡序号，`SkipExpNumberInName` 的关卡只用前缀；不是正式编号的返回 null。 */
export function officialLevelCode(entry: unknown, index: number): string | null {
    if (!isRecord(entry) || !isRecord(entry.Descriptive)) return null;
    const prefix = entry.Descriptive.Prefix;
    if (typeof prefix !== 'string') return null;
    const code = entry.Descriptive.SkipExpNumberInName === true ? prefix : prefix + (index + 1);
    return /^R\d+[A-E](?:X|\d+)$/.test(code) ? code : null;
}

/** 能直接引用的一个原版维度：原版关卡里用过的现成异界场地（静态维度）。`levels` 是用过它的正式关卡编号。 */
export interface VanillaDimensionChoice {
    id: number;
    levels: string[];
    outside: boolean;
    sandstorm: boolean;
}

/** 原版关卡用过的静态维度，按块号排。原生生成的原版维度不列：它们的布局连着原来那一关的区域，换到别的关卡里不成立。 */
export function vanillaDimensionChoices(data: NativeGameData): VanillaDimensionChoice[] {
    const levels = new Map<number, Set<string>>();
    for (const rundown of data.Rundown.Blocks)
        for (const tier of ['A', 'B', 'C', 'D', 'E']) {
            const entries = rundown['Tier' + tier];
            if (!Array.isArray(entries)) continue;
            entries.forEach((entry, index) => {
                const code = officialLevelCode(entry, index);
                if (!code || !isRecord(entry)) return;
                for (const row of nativeObjects(entry.DimensionDatas)) {
                    const id = nativeNumber(row.DimensionData);
                    if (id !== undefined && row.Enabled !== false) levels.set(id, (levels.get(id) ?? new Set()).add(code));
                }
            });
        }
    return (data.Dimension?.Blocks ?? [])
        .flatMap(block => {
            const settings = nativeObject(block.DimensionData),
                codes = levels.get(block.persistentID);
            if (!settings || settings.IsStaticDimension !== true || !codes) return [];
            return [{id: block.persistentID, levels: [...codes].sort(), outside: settings.IsOutside === true, sandstorm: settings.Sandstorm === true}];
        })
        .sort((a, b) => a.id - b.id);
}

/** 一句话简述：出自哪几关、露天还是室内、有没有沙暴。 */
export const vanillaDimensionSummary = (row: VanillaDimensionChoice): string =>
    [
        t('mapShell.vanillaDimension.from', {levels: row.levels.join(t('mapShell.vanillaDimension.levelJoiner'))}),
        t(row.outside ? 'mapShell.vanillaDimension.outside' : 'mapShell.vanillaDimension.indoor'),
        ...(row.sandstorm ? [t('mapShell.vanillaDimension.sandstorm')] : [])
    ].join(' · ');

/** 原版维度在编辑器里的名字；没有起名的原版块写成「原版维度」加这一关里的维度序号。 */
export const vanillaDimensionName = (id: number, index: number): string =>
    hasMessage('mapShell.vanillaDimensions.' + id) ? t('mapShell.vanillaDimensions.' + id) : t('mapShell.vanillaDimensionFallback', {n: index});
