import {t as authoringText} from '../../shared/i18n/i18n.ts';
import {nativeNumberProblem, pairEqualProblem, pairReversedHint, weaponFields, weaponField, weaponFieldText, type FieldChecks} from './weapon-fields.ts';
import {usualRange, usualRangeHint} from '../usual-range.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {isRecord} from '../json.ts';
import {vanillaToolField} from '../vanilla-values.ts';
import {formatVersion} from '../forge-version.ts';

/** 工具的 Forge 块字段：地雷、哨戒炮、追踪器、排雾器、熔锁器与骇入工具在游戏里的数值，原版没有表承载，由 ForgeWeapon 写进它们的成员。
 *
 *  块 id 与字段 path 逐字取自 `catalog/authoring/object-fields.json`（host=weapon），与模组 `WeaponDefinitionFields.Blocks`
 *  同一份拼写：`Tests/Viewer/weapon-tool-fields.test.ts` 拿字段表对照这张声明。ForgeWeapon 按作品的装备编号
 *  （`PlayerOfflineGearDataBlock.persistentID`）找这些块，同一种工具的不同作品分别读取自己的设置；
 *  扫描器的静态成员在玩家或机器人使用该作品的原版调用内临时应用，调用结束恢复。
 *  物品表工程导出的是自己的物品行（编号就是工程的块 id），设置只作用于这一件作品。
 *  没写的字段就是游戏自己的值：这张表只收作者改过的。 */
export interface WeaponToolField {
    path: string;
    type: 'number' | 'integer' | 'color';
    /** 字段表写的原版常见范围：超出只提示；硬边界是原生类型（`weaponToolValueProblem`）。 */
    warnMin?: number;
    warnMax?: number;
    unit?: 's' | 'm' | 'deg';
    /** 原生值是扫描锥的点积下限（-1 到 1）；作者按整个扫描张角填度数，存与导出的是 cos(张角 / 2)。 */
    coneAngle?: true;
    /** 无法按作品隔离的原生字段才显示共享提示。 */
    shared?: true;
}
/** 界面上显示的数：扫描张角字段把点积下限换成度数（保留三位小数），其余原样。 */
export function toolFieldShown(field: WeaponToolField, value: number | string): number | string {
    if (!field.coneAngle || typeof value !== 'number') return value;
    return Math.round(((2 * Math.acos(Math.min(1, Math.max(-1, value))) * 180) / Math.PI) * 1000) / 1000;
}
/** 扫描张角（0–360 度）换回点积下限；无效张角返回 NaN，交由同一数值校验拒绝。 */
export function toolFieldStored(field: WeaponToolField, value: number | string): number | string {
    if (!field.coneAngle || typeof value !== 'number') return value;
    if (!Number.isFinite(value) || value < 0 || value > 360) return NaN;
    return Math.cos(((value / 2) * Math.PI) / 180);
}
interface WeaponToolBlock {
    block: string;
    fields: readonly WeaponToolField[];
}
/** 工具行为（`equipmentBehaviors` 的 key）或消耗品的底（`consumableToolBehavior`）→ 可写的块。 */
let toolBlocks: Readonly<Partial<Record<string, readonly WeaponToolBlock[]>>> | undefined;
function weaponToolBlocks(): Readonly<Partial<Record<string, readonly WeaponToolBlock[]>>> {
    if (toolBlocks) return toolBlocks;
    const toolFields = weaponFields().filter(field => field.editor.surface === 'tool');
    return (toolBlocks = Object.fromEntries(
        [...new Set(toolFields.map(field => field.editor.behavior!))].map(behavior => [
            behavior,
            [...new Set(toolFields.filter(field => field.editor.behavior === behavior).map(field => field.block))].map(block => ({
                block,
                fields: toolFields
                    .filter(field => field.editor.behavior === behavior && field.block === block)
                    .map(field => ({
                        path: field.path,
                        type: field.editor.controlType === 'color' ? 'color' : (field.type as 'number' | 'integer'),
                        warnMin: field.warnMin,
                        warnMax: field.warnMax,
                        unit: field.unit as WeaponToolField['unit'],
                        coneAngle: field.editor.coneAngle,
                        shared: block === 'forge.vanilla.tool.enemy-scanner-tool' ? undefined : field.editor.shared
                    }))
            }))
        ])
    ));
}

export type WeaponToolValues = Record<string, Record<string, number | string>>;
/** 蓄力端点和爆炸伤害组成按原生用法命名；面板与校验使用同一个玩家名称。 */
export const weaponToolLabel = (block: string, path: string) =>
    (block === 'forge.vanilla.tool.glue-gun' && /^m_(fireDelay|forceSize|spread)(Min|Max)$/.test(path)) ||
    (block === 'forge.etc.MineDeployer' && /^Damage(Min|Max)$/.test(path))
        ? t(`workshop.tool.field.${block}.${path}`)
        : weaponFieldText(weaponField('weapon.' + block + '.' + path));
/** 成对显示的三组上下限，按原生用法区分拒绝与提示（GameAssembly c6a5c3cd…）：
 *  - C-foam 连喷团数：`GlueGun.GetShotCount` 用 `Mathf.Clamp(int, min, max)`，反着填照样返回一个整数，只提示；
 *  - 地雷衰减距离：`DamageUtil.DoExplosionDamage_Capsule` 算 `Clamp01((d - min) / (max - min))`，两端相等时除数为 0、
 *    恰在起点处得到 NaN 伤害，所以只拒绝相等（`divisor`）；反着填是有限数，只提示；
 *  - 胶雷泡沫速度：`MineGlue.ExplosionSequence` 用 `Random.Range(min, max)`，反着填照样取随机数，只提示。
 *  其他蓄力插值以及基础 / 附加伤害没有上下限关系。 */
export const weaponToolPairs = [
    {id: 'foamBurst', block: 'forge.vanilla.tool.glue-gun', keys: ['m_burstShotsMin', 'm_burstShotsMax'], cells: ['min', 'max'], divisor: false},
    {id: 'mineDistance', block: 'forge.etc.MineDeployer', keys: ['DistanceMin', 'DistanceMax'], cells: ['start', 'end'], divisor: true},
    {id: 'foamSpeed', block: 'forge.etc.MineFoam', keys: ['BubbleSpeedMin', 'BubbleSpeedMax'], cells: ['min', 'max'], divisor: false}
] as const;
/** 一组成对数值（缺的一端用原版值补上之后）：两端相等且原生拿差做除数时拒绝，左大右小只提示；有一端未知就无从比较。 */
export function weaponToolPairChecks(block: string, values: Record<string, unknown>): FieldChecks {
    const pair = weaponToolPairs.find(pair => pair.block === block),
        checks: FieldChecks = {errors: [], warnings: []};
    if (!pair) return checks;
    const min = values[pair.keys[0]],
        max = values[pair.keys[1]],
        label = t(`workshop.tool.pair.${pair.id}`);
    if (typeof min !== 'number' || typeof max !== 'number') return checks;
    if (pair.divisor && min === max) checks.errors.push(pairEqualProblem(label));
    else if (min > max) checks.warnings.push(pairReversedHint(label));
    return checks;
}
const COLOR = /^#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

/** 一个工具行为能写的全部块；不是有块的工具就是空表。 */
export function toolBlocksFor(behavior: string): readonly WeaponToolBlock[] {
    return weaponToolBlocks()[behavior] ?? [];
}
/** Uses the original ItemDataBlock identity for equipment and consumable tools alike. */
export const weaponToolOriginal = (itemId: number, block: string, field: Pick<WeaponToolField, 'path'>) => vanillaToolField(itemId, block, field.path);

/** 作者值能不能写进游戏：颜色要能解析，数字要是原生类型存得下的数；扫描张角另外要是 0–360 度
 *  （点积下限 -1–1 的每个取值都对应其中一个张角，超过 360 度的张角没有对应的点积，原生表达不了）。 */
export function weaponToolValueProblem(field: WeaponToolField, value: unknown, label: string): string | undefined {
    if (field.type === 'color') return typeof value === 'string' && COLOR.test(value) ? undefined : t('workshop.validation.toolColor', {label});
    return nativeNumberProblem(label, field.type, value);
}
/** 作者值的提示：超出原版常见范围（字段表的 warnMin / warnMax）。扫描张角的点积范围就是张角换算的值域，不再提示。 */
export function weaponToolValueHint(field: WeaponToolField, value: unknown, label: string): string | undefined {
    return field.type === 'color' || field.coneAngle ? undefined : usualRangeHint(label, usualRange(field), value);
}

/** 校验一个工程的工具设置：块必须是这种工具的、path 必须在声明里、值存得下；成对数值缺的一端用 `itemId` 的原版值补上再比。 */
export function weaponToolChecks(behavior: string, values: unknown, itemId: number): FieldChecks {
    const checks: FieldChecks = {errors: [], warnings: []};
    if (values === undefined) return checks;
    if (!isRecord(values)) {
        checks.errors.push(t('workshop.validation.toolFields'));
        return checks;
    }
    const blocks = toolBlocksFor(behavior);
    for (const [block, fields] of Object.entries(values)) {
        const declared = blocks.find(row => row.block === block);
        if (!declared || !isRecord(fields)) {
            checks.errors.push(t('workshop.validation.unknownField', {key: block}));
            continue;
        }
        for (const [path, value] of Object.entries(fields)) {
            const field = declared.fields.find(row => row.path === path);
            if (!field) {
                checks.errors.push(t('workshop.validation.unknownField', {key: `${block}.${path}`}));
                continue;
            }
            const label = weaponToolLabel(block, path),
                problem = weaponToolValueProblem(field, value, label);
            if (problem) {
                checks.errors.push(problem);
                continue;
            }
            const hint = weaponToolValueHint(field, value, label);
            if (hint) checks.warnings.push(hint);
        }
        const pair = weaponToolPairs.find(pair => pair.block === block);
        if (!pair || !pair.keys.some(path => Object.hasOwn(fields, path))) continue;
        const effective = Object.fromEntries(pair.keys.map(path => [path, fields[path] ?? weaponToolOriginal(itemId, block, {path})?.value]));
        const pairChecks = weaponToolPairChecks(block, effective);
        checks.errors.push(...pairChecks.errors);
        checks.warnings.push(...pairChecks.warnings);
    }
    return checks;
}

/** 写回一条值：`undefined` 去掉这一项，块空了就去掉块，全空就是 undefined（工程里不留空表）。 */
export function withToolValue(
    values: WeaponToolValues | undefined,
    block: string,
    path: string,
    value: number | string | undefined
): WeaponToolValues | undefined {
    const next: WeaponToolValues = structuredClone(values ?? {});
    const fields = {...next[block]};
    if (value === undefined) delete fields[path];
    else fields[path] = value;
    if (Object.keys(fields).length) next[block] = fields;
    else delete next[block];
    return Object.keys(next).length ? next : undefined;
}

/** 一件作品的工具块；普通装备使用 offlineId，消耗品使用它自己导出的 itemId。须与该作品的其他块合并成唯一条目。 */
export function weaponToolDocument(
    identity: {offlineId: number} | {itemId: number},
    values: WeaponToolValues | undefined
): {schemaVersion: typeof formatVersion; weapons: (({offlineId: number} | {itemId: number}) & {blocks: WeaponToolValues})[]} | null {
    if (!values || !Object.keys(values).length) return null;
    const blocks: WeaponToolValues = {};
    for (const block of Object.keys(values).sort())
        blocks[block] = Object.fromEntries(
            Object.keys(values[block])
                .sort()
                .map(path => [path, values[block][path]])
        );
    return {schemaVersion: formatVersion, weapons: [{...identity, blocks}]};
}

/** 哨戒总是引用它导出的独立原型，即使作者只改了原型字段而没有额外工具字段。 */
export function weaponToolExportValues(behavior: string, blockId: number, values: WeaponToolValues | undefined): WeaponToolValues | undefined {
    if (behavior !== 'sentry') return values;
    return {...values, 'forge.etc.Sentry': {...values?.['forge.etc.Sentry'], ArchetypeID: blockId}};
}

/** 文件名与作品稳定 ID 一致；目录条目使用块编号来解析游戏对象。 */
export function weaponDocumentFile(projectId: string): string {
    if (!/^[a-zA-Z0-9_-]+$/.test(projectId)) throw Error(authoringText('authoringMessages.weaponToolFields.the_equipment_work_id_is_381600', {}));
    return `forge/weapons/${projectId}.forge`;
}
