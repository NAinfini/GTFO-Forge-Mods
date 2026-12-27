import {t} from '../../shared/i18n/i18n.ts';
import {nativeNumberProblem, weaponField, type FieldChecks} from './weapon-fields.ts';
import {usualRange, usualRangeHint} from '../usual-range.ts';
import {vanillaWeaponField} from '../vanilla-values.ts';

/** 枪声噪声半径：一把枪开火时惊动敌人的范围，由 ForgeWeapon 在这把枪的开火点用游戏自己的噪声（哨戒炮开火用的同一种）替换原版枪声。
 *
 *  块 id 与字段 path 逐字取自 `catalog/authoring/object-fields.json`（`weapon.forge.fireNoise.*`），与模组
 *  `WeaponDefinitionFields.Blocks` 同一份拼写。原版的枪声没有半径：开火只把持枪人的噪声状态记成「开火」，醒不醒由
 *  每种敌人自己的侦测数据决定。编辑器用检测表端点作自定义初值，修改后存完整的一对；没有这一块时保留原版枪声。
 *  NoiseManager.ProcessNode 用 radiusMin / radiusMax 归一化距离；当前 Forge 的 InstaDetect 不按该距离区分唤醒强度。 */
export const fireNoiseBlock = 'forge.fireNoise';
export type FireNoisePath = 'radiusMax' | 'radiusMin';
/** 显示、标签、改动记录共用左小右大的字段顺序，不依赖目录的排列。 */
export const fireNoisePaths: readonly FireNoisePath[] = ['radiusMin', 'radiusMax'];
type FireNoiseValues = Partial<Record<FireNoisePath, number>>;

/** 游戏检测表与代码共同确定的共享端点；缺失时必须修复数据，不能猜一个半径。 */
export function originalFireNoise(templateId: number): Record<FireNoisePath, number> {
    return Object.fromEntries(
        fireNoisePaths.map(path => {
            const value = vanillaWeaponField(templateId, 'weapon.' + fireNoiseBlock + '.' + path)?.value;
            if (typeof value !== 'number' || !Number.isFinite(value)) throw Error('Missing official gunfire baseline: ' + templateId + ' ' + path);
            return [path, value];
        })
    ) as Record<FireNoisePath, number>;
}

/** 输入与写回使用相同的完整端点，未改过的另一端也参与校验；清空一格恢复该格的参考值。 */
export function fireNoiseDefaultProblem(
    templateId: number,
    values: FireNoiseValues | undefined,
    path: FireNoisePath,
    value: number | undefined
): string | null {
    const original = originalFireNoise(templateId);
    return fireNoiseValueProblem({...original, ...values}, path, value ?? original[path]);
}

/** 显式编辑一端仍保留成对的有效半径；非法数值明确拒绝；改动页的单项还原若破坏顺序则还原整对。 */
export function withFireNoiseDefault(
    templateId: number,
    values: FireNoiseValues | undefined,
    path: FireNoisePath,
    value: number | undefined
): FireNoiseValues | undefined {
    const original = originalFireNoise(templateId),
        next = {...original, ...values, [path]: value ?? original[path]};
    const problem = fireNoiseDefaultProblem(templateId, values, path, value);
    if (problem) {
        if (value === undefined) return undefined;
        throw Error(problem);
    }
    return fireNoisePaths.every(key => next[key] === original[key]) ? undefined : next;
}

/** 只有玩家手持开火的枪有这一项：哨戒炮、工具、近战与消耗品的开火不走玩家的开火点。 */
export const hasFireNoise = (templateKind: string, equipmentType: string) =>
    templateKind === 'weapon' && (equipmentType === 'main' || equipmentType === 'special');

/** 输入框里的一个值能不能写进工程：Single 存得下，且两端不相等。`NoiseManager.ProcessNode`（RVA 0x16FFBB0）先算
 *  `1 / (radiusMax - radiusMin)`，两端相等时这个倒数是无穷大，乘上 `max(0, d - radiusMin)` 得到 NaN 噪声，所以只拒绝相等；
 *  起点大于上限时倒数是有限的负数，游戏照样运行，只提示（见 `fireNoiseHints`）。返回问题文案，能写就是 null。 */
function fireNoiseValueProblem(values: FireNoiseValues | undefined, path: FireNoisePath, value: number): string | null {
    const problem = nativeNumberProblem(t(`workshop.fireNoise.${path}`), 'number', value);
    if (problem) return problem;
    const min = path === 'radiusMin' ? value : values?.radiusMin,
        max = path === 'radiusMax' ? value : values?.radiusMax;
    return min !== undefined && max !== undefined && min === max ? t('workshop.fireNoise.equalEnds') : null;
}

/** 已存设置的提示：低于原版常见下限、衰减起点大于传播上限。 */
export function fireNoiseHints(values: FireNoiseValues | undefined): string[] {
    if (!values) return [];
    const hints: string[] = [];
    for (const path of fireNoisePaths) {
        const hint = usualRangeHint(t(`workshop.fireNoise.${path}`), usualRange(weaponField('weapon.' + fireNoiseBlock + '.' + path)), values[path]);
        if (hint) hints.push(hint);
    }
    if (values.radiusMin !== undefined && values.radiusMax !== undefined && values.radiusMin > values.radiusMax)
        hints.push(t('workshop.fireNoise.innerAboveOuter'));
    return hints;
}

/** 一个工程的枪声噪声设置：挡住导出的问题与只提示的说明。 */
export function fireNoiseChecks(values: FireNoiseValues | undefined, allowed: boolean): FieldChecks {
    if (values === undefined) return {errors: [], warnings: []};
    if (!allowed) return {errors: [t('workshop.fireNoise.notWeapon')], warnings: []};
    const errors: string[] = [];
    for (const path of fireNoisePaths) {
        const value = values[path];
        const problem = value === undefined ? undefined : nativeNumberProblem(t(`workshop.fireNoise.${path}`), 'number', value);
        if (problem) errors.push(problem);
    }
    if (values.radiusMin !== undefined && values.radiusMax === undefined) errors.push(t('workshop.fireNoise.needsOuter'));
    else if (values.radiusMin !== undefined && values.radiusMin === values.radiusMax) errors.push(t('workshop.fireNoise.equalEnds'));
    return {errors, warnings: errors.length ? [] : fireNoiseHints(values)};
}

/** 这把枪在 Forge 武器文档里的 `forge.fireNoise` 块：path 按字母排序，逐次导出逐字相同；没有设置就是 null。 */
export function fireNoiseExportBlock(values: FireNoiseValues | undefined): Record<string, number> | null {
    if (!values || values.radiusMax === undefined) return null;
    const block: Record<string, number> = {};
    for (const path of [...fireNoisePaths].sort()) {
        const value = values[path];
        if (value !== undefined) block[path] = value;
    }
    return block;
}
