import {usualRange, usualRangeHint} from '../usual-range.ts';
import {
    nativeNumberValid,
    nativeNumberProblem,
    weaponFields,
    weaponField,
    weaponFieldText,
    weaponEditorText,
    type FieldChecks,
    type WeaponField
} from './weapon-fields.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {isRecord, jsonEqual} from '../json.ts';

/** 武器包能写出的原生表：字段表 block → 原生 DataBlock、它在装备上的引用位置、可改字段。
 *
 *  一块原生表只有在作者改过它时才进包（`exportFiles` 按这一张表逐块复制模板引用的那一行成新块，
 *  再把新块 id 写回装备持有它的那一处）。字段 `path` 与 `catalog/authoring/object-fields.json` 里同 block 的
 *  `path` 逐字一致（颜色字段合为原生 RGBA 对象）：`Tests/Architecture/Authoring/weapon-package.test.ts`
 *  拿字段表对照这张声明。
 *
 *  引用位置（读自原版数据）：装备的 gear 包按 `eGearComponent` 号持有
 *  AudioSetting(5) / ItemFPSSettings(4) / BaseItem(3) / SightPart(21)，近战的动作组长在
 *  `MeleeArchetype.MeleeAnimationSet` 上。瞄具的数字是块里的嵌套成员（`SightProperties.*`），字段表的
 *  block 用的是那个嵌套类名，所以这里给 `pathPrefix`。手电设置行不在任何 DataBlock 里被引用，而是由
 *  手电部件（组件 25）的 prefab 持有（`Mods/ForgeEngine/Weapon/evidence/flashlight-settings.json`）：目录的
 *  `flashlightSettings` 给出部件行 → 设置行，导出的新行由 ForgeWeapon 按武器文档写回这把武器自己的部件。
 *
 *  复制的是整行：这里没列出的成员（界面图标、弹药显示、切换时间、空仓音效、枪口火光、弹壳外观、瞄具武器视野……）
 *  照抄原行，导出后与原版逐字相同。
 *
 *  不在这里的表：WeaponDataBlock（本版本没有运行时消费者，判决不导出）、GearTool 三张部件表
 *  （`GeneralDatas[].Type` 不开放，原版每块只有一条固定值）。 */
export interface WeaponNativeField {
    path: string;
    /** `color` 在工程、界面与导出中均是原生 `{r,g,b,a}`，四个通道都是有限 Single。 */
    type: 'number' | 'boolean' | 'text' | 'textList' | 'enum' | 'color' | 'soundId';
    /** 字段表写的原版常见范围：超出只提示，硬边界只有原生类型（`nativeNumberProblem`）。帧数字段是块里的帧数。 */
    warnMin?: number;
    warnMax?: number;
    integer?: boolean;
    definition?: WeaponField;
    /** 枚举字段允许的成员名；原版表里的枚举就是成员名（`"Shell_9mm"`），与字段表的 enumSet 同一套拼写。 */
    values?: readonly string[];
    /** 块里存的是动画帧数（原版每秒 30 帧：`AttackLengthFrameTime` 30 对应 `AttackLengthTime` 1 秒），界面按秒填。 */
    frames?: true;
    /** 只对这几类模板列出（`WorkshopTemplate.kind`）；不写就是这张表能载的每一件装备都列。 */
    kinds?: readonly string[];
    /** 原生字段是 LocalizedText：界面按文字填，导出时作者的文字另写成这件装备自己的 Text 块，字段指向它。 */
    textBlock?: true;
    /** 不单独列一行：值只能从原版借（手电光斑随「借用原版」一起选），界面不显示资源路径。 */
    borrowed?: true;
}
/** 原版动画每秒的帧数：帧数字段在界面上按秒显示。 */
export const weaponNativeFrameRate = 30;
/** 帧数字段在块里的秒数同伴（`FPAttackPush.AttackLengthFrameTime` → `FPAttackPush.AttackLengthTime`）。
 *  原版每一对都满足 秒数 = 帧数 / 30，游戏载入后读到的也是由帧数推出的秒数，所以改帧数时同伴必须一起写，
 *  否则包里的秒数是原版旧值，与游戏实际使用的值不一致。 */
export function weaponNativeSecondsOf(path: string, frames: number): {path: string; seconds: number} {
    if (!path.endsWith('FrameTime')) throw Error('Not a frame-time path: ' + path);
    return {path: path.slice(0, -'FrameTime'.length) + 'Time', seconds: Math.round((frames / weaponNativeFrameRate) * 1e9) / 1e9};
}
/** 近战动作组里左右手各有一份同样的动作数据（`FPAttackMissLeft` / `FPAttackMissRight`）。界面只列左手那条，
 *  作者填的是「这一击」的值，所以写出时右手同步成同一个值；不是左手动作的路径返回 undefined。 */
export function weaponNativeRightHandOf(path: string): string | undefined {
    return /^FP\w+Left\./.test(path) ? path.replace(/^(FP\w+)Left\./, '$1Right.') : undefined;
}
export interface WeaponNativeTable {
    /** 字段表里的 block 名。 */
    block: string;
    /** 导出的 DataBlock 种类（文件名 `GameData_<kind>DataBlock_bin.json`）。 */
    kind: string;
    /** gear 包里指向这一块的组件号；与 `archetypeField` 二选一。 */
    component?: number;
    /** 这一块不由组件号直接指向，而由组件上那个部件的 prefab 指向（手电）：部件行经目录的
     *  `flashlightSettings` 换成设置行，导出时组件号不改。 */
    viaPartPrefab?: true;
    /** 引用长在这件装备的原型块上时，那个字段名。 */
    archetypeField?: string;
    /** Fields on the already exported archetype itself; do not mint a second copy. */
    onArchetype?: 'melee';
    /** 字段表 path 到块内 path 的固定前缀（瞄具的数字长在 `SightProperties` 下）。 */
    pathPrefix?: string;
    fields: readonly WeaponNativeField[];
}

/** 声音事件列表可以为空：空列表就是「这个动作没有音效」，是作者的合法选择（证据报告 §1）。 */
const nativeCarriers: Omit<WeaponNativeTable, 'fields'>[] = [
    {block: 'WeaponAudio', kind: 'WeaponAudio', component: 5},
    {block: 'ItemFPSSettings', kind: 'ItemFPSSettings', component: 4},
    {block: 'Item', kind: 'Item', component: 3},
    {block: 'MeleeAnimationSet', kind: 'MeleeAnimationSet', archetypeField: 'MeleeAnimationSet'},
    {block: 'MeleeSFX', kind: 'MeleeSFX', archetypeField: 'MeleeSFXSet'},
    {block: 'MeleeArchetype', kind: 'MeleeArchetype', onArchetype: 'melee'},
    {block: 'GearSightPartProperties', kind: 'GearSightPart', component: 21, pathPrefix: 'SightProperties'},
    {block: 'FlashlightSettings', kind: 'FlashlightSettings', component: 25, viaPartPrefab: true}
];
const nativeTables = new WeakMap<ReturnType<typeof weaponFields>, readonly WeaponNativeTable[]>();
export const weaponNativeTables = (): readonly WeaponNativeTable[] => {
    const source = weaponFields(),
        cached = nativeTables.get(source);
    if (cached) return cached;
    const tables = nativeCarriers.map(table => {
        const rows = source.filter(field => field.editor.surface === 'native' && field.block === table.block);
        const seen = new Set<string>();
        const fields: WeaponNativeField[] = [];
        for (const row of rows) {
            const path = row.editor.controlPath ?? row.path;
            if (seen.has(path)) continue;
            seen.add(path);
            const type: WeaponNativeField['type'] =
                row.editor.controlType === 'localizedText'
                    ? 'text'
                    : row.editor.controlType === 'color'
                      ? 'color'
                      : row.editor.controlType === 'sound'
                        ? 'soundId'
                        : row.type === 'integer' || row.type === 'number'
                          ? 'number'
                          : row.type === 'list'
                            ? 'textList'
                            : row.type === 'string'
                              ? 'text'
                              : (row.type as 'boolean' | 'enum');
            fields.push({
                path,
                type,
                warnMin: row.warnMin,
                warnMax: row.warnMax,
                integer: row.type === 'integer',
                values: row.editor.options?.map(option => option.value) ?? row.enumSet ?? undefined,
                frames: row.editor.frames,
                kinds: row.editor.kinds,
                borrowed: row.editor.borrowed,
                textBlock: row.editor.controlType === 'localizedText' ? true : undefined,
                definition: row
            });
        }
        return {...table, fields};
    });
    nativeTables.set(source, tables);
    return tables;
};
export const weaponNativeLabel = (block: string, path: string) => {
    const field = weaponNativeTable(block)?.fields.find(field => field.path === path)?.definition ?? weaponField('weapon.' + block + '.' + path);
    return weaponFieldText({nameZh: field.editor.controlNameZh ?? field.nameZh, nameEn: field.editor.controlNameEn ?? field.nameEn});
};
export const weaponNativeTableLabel = (table: WeaponNativeTable) => weaponEditorText(table.fields[0]!.definition!.editor, 'group')!;

/** 字段表 block → 声明；不在这张声明里的 block 不能写进包。 */
export function weaponNativeTable(block: string): WeaponNativeTable | undefined {
    return weaponNativeTables().find(table => table.block === block);
}

/** 声音编号是原生 UInt32：0 表示没有声音，其余是 Wwise 事件编号（事件名按 FNV-1 取值，见 wwiseEventId）。 */
export const nativeSoundIdValid = (value: unknown): value is number =>
    typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 0xffffffff;

/** 一枚作者值在这条字段上是否合法；返回给 player 的话由调用方拼成校验错误。 */
function weaponNativeValueProblem(field: WeaponNativeField, value: unknown, label: string): string | undefined {
    switch (field.type) {
        case 'color':
            return isWeaponNativeColor(value) ? undefined : t('workshop.validation.nativeColor', {label});
        case 'number':
            return nativeNumberProblem(label, field.integer ? 'integer' : 'number', value);
        case 'soundId':
            return nativeSoundIdValid(value) ? undefined : t('workshop.validation.nativeSoundId', {label});
        case 'enum':
            return typeof value === 'string' && (field.values ?? []).includes(value) ? undefined : t('workshop.validation.enum', {label});
        case 'boolean':
            return typeof value === 'boolean' ? undefined : t('workshop.validation.boolean', {label});
        case 'text':
            return typeof value === 'string' ? undefined : t('workshop.validation.nativeText', {label});
        case 'textList':
            return Array.isArray(value) && value.every(entry => typeof entry === 'string') ? undefined : t('workshop.validation.nativeList', {label});
    }
}

/** 一套装备实际载得动的原生表：gear 包（含工程选中的部件）有那个组件，或近战原型有那个字段。 */
interface WeaponNativeAvailability {
    /** 装备的 gear 包里此刻存在的组件号。 */
    components: ReadonlySet<number>;
    /** 近战原型块（`MeleeArchetype`）；非近战为 null。 */
    archetype: Record<string, unknown> | null;
}

/** 作者改过、且这套装备载得动的原生表条目：原样返回，值是否与模板相同由导出侧判。 */
interface WeaponNativeEdit {
    table: WeaponNativeTable;
    /** 块内 path → 作者值（`pathPrefix` 还没拼上）。 */
    values: Record<string, unknown>;
}

/** 作者在这套装备上改了哪些表；`nativeTables` 缺省或空表不算改过。 */
export function weaponNativeEdits(state: {nativeTables?: Record<string, Record<string, unknown>>}): WeaponNativeEdit[] {
    const edited = state.nativeTables;
    if (!edited) return [];
    const edits: WeaponNativeEdit[] = [];
    for (const [block, values] of Object.entries(edited)) {
        if (!values || !Object.keys(values).length) continue;
        const table = weaponNativeTable(block);
        if (!table) continue;
        edits.push({table, values});
    }
    return edits;
}

/** 一条数字字段的提示：低于或高于原版常见范围（字段表的 warnMin / warnMax）；帧数字段比的是块里的帧数。 */
function weaponNativeValueHint(field: WeaponNativeField, value: unknown, label: string): string | undefined {
    return field.type === 'number' ? usualRangeHint(label, usualRange(field), value) : undefined;
}

/** 校验作者值：未知 block / 未知 path / 装备载不动这张表 / 值存不下挡住导出，超出原版常见范围只提示。 */
export function weaponNativeChecks(
    template: {kind: string},
    state: {nativeTables?: Record<string, Record<string, unknown>>},
    availability: WeaponNativeAvailability
): FieldChecks {
    const edited = state.nativeTables,
        warnings: string[] = [];
    if (!edited) return {errors: [], warnings};
    const problems: string[] = [];
    for (const [block, values] of Object.entries(edited)) {
        if (!values || !Object.keys(values).length) continue;
        const table = weaponNativeTable(block);
        if (!table) {
            for (const path of Object.keys(values)) problems.push(t('workshop.validation.unknownField', {key: `${block}.${path}`}));
            continue;
        }
        if (table.component !== undefined && !availability.components.has(table.component))
            problems.push(t('workshop.validation.nativeTableUnavailable', {table: t(`workshop.native.table.${table.block}`)}));
        if (table.archetypeField !== undefined && template.kind !== 'melee')
            problems.push(t('workshop.validation.nativeTableUnavailable', {table: t(`workshop.native.table.${table.block}`)}));
        if (table.onArchetype && template.kind !== table.onArchetype)
            problems.push(t('workshop.validation.nativeTableUnavailable', {table: weaponNativeTableLabel(table)}));
        for (const [path, value] of Object.entries(values)) {
            const field = table.fields.find(candidate => candidate.path === path);
            if (!field || (field.kinds && !field.kinds.includes(template.kind))) {
                problems.push(t('workshop.validation.unknownField', {key: `${block}.${path}`}));
                continue;
            }
            const label = weaponNativeLabel(block, path),
                problem = weaponNativeValueProblem(field, value, label);
            if (problem) {
                problems.push(problem);
                continue;
            }
            const hint = weaponNativeValueHint(field, value, label);
            if (hint) warnings.push(hint);
        }
    }
    return {errors: problems, warnings};
}

export const weaponNativeColorChannels = ['r', 'g', 'b', 'a'] as const;
export type WeaponNativeColor = Record<(typeof weaponNativeColorChannels)[number], number>;
/** Unity Color 的四个 Single：只验证原生类型，不量化、不夹回 0–1。 */
export function isWeaponNativeColor(value: unknown): value is WeaponNativeColor {
    return isRecord(value) && Object.keys(value).length === 4 && weaponNativeColorChannels.every(key => nativeNumberValid('number', value[key]));
}
export const weaponNativeColorText = (value: unknown): string | undefined =>
    isWeaponNativeColor(value) ? weaponNativeColorChannels.map(key => `${key.toUpperCase()} ${value[key]}`).join(' / ') : undefined;
/** 对象的通道顺序不影响颜色相等；其余原生字段沿用保存值的比较。 */
export const weaponNativeValuesEqual = (left: unknown, right: unknown) =>
    isWeaponNativeColor(left) && isWeaponNativeColor(right) ? weaponNativeColorChannels.every(key => left[key] === right[key]) : jsonEqual(left, right);

/** 一条字段在界面上显示的原值：RGBA 保留原始通道数值，其余原样。 */
export function weaponNativeShownValue(field: WeaponNativeField, value: unknown): unknown {
    // 原版 LocalizedText 在块里是 Text 行编号：界面没有作者文字时显示为空，不把编号当文字。
    if (field.textBlock) return typeof value === 'string' ? value : '';
    return field.type === 'color' && !isWeaponNativeColor(value) ? undefined : value;
}

/** 块内一条 path 的当前值；`path` 逐段走对象，走不到就是 undefined。 */
export function weaponNativePathValue(block: Record<string, unknown>, path: string): unknown {
    let node: unknown = block;
    for (const segment of path.split('.')) {
        if (!isRecord(node)) return undefined;
        node = node[segment];
    }
    return node;
}
