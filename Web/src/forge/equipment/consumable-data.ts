import {z} from 'zod';
import {t} from '../../shared/i18n/i18n.ts';
import {isRecord} from '../json.ts';
import {nativeItemName} from './native-item-name.ts';
import {nonFunctionalItemIds} from './item-availability.ts';
import {workOriginSchema} from '../published-project-identity.ts';
import {
    createEquipmentBehaviors,
    refineEquipment,
    equipmentBehaviorsSchema,
    equipmentBlockIdSchema,
    equipmentNameSchema,
    workContentIdsSchema
} from './equipment-authoring.ts';
import {nativeEquipmentFlowReference, nativeEquipmentFlowSchema, nativeEquipmentFlowProblem} from './native-equipment-flow.ts';
import {weaponToolChecks} from './weapon-tool-fields.ts';
import {nativeNumberLimits, weaponField} from './weapon-fields.ts';
import {usualRange, usualRangeHint} from '../usual-range.ts';
import type {WorkshopCatalog} from './workshop-data.ts';
import {gearPartExportRowFromValue, gearPartTransformFor} from './gear-part-transforms.ts';
import {type WeaponModelAttachment} from '../model-assembly.ts';

/** Native eGearComponent.BaseItem; identifies the existing item's visual body, never an offline gear. */
export const itemAppearanceComponent = 3;
export const itemAppearanceSlot = 'item-body';

/** 物品表工程：原版消耗品或骇入工具的复制品。
 *
 *  外观、手持方式、投掷或使用动作都来自那一行引用的原版预制体，导出时整行复制成新行（编号 = 工程块 id），
 *  名字、拾取数量和工具数值改自己的复制行；可见模型姿态走装备共用的外观文档。
 *  「用了之后发生什么」由挂在「装备使用开始」上的行为决定。
 *  Forge 不造自己的物品：没有堆叠上限、冷却或寿命这类原版没有承载的字段，冷却与存活时间用行为图里的门与延时。 */
/** `ConsumableAmmoMin` / `ConsumableAmmoMax` 是 Int32：硬边界就是 Int32，负数与下限大于上限只提示。 */
const amountLimits = nativeNumberLimits('integer');
const amountSchema = z.number().int().min(amountLimits.min).max(amountLimits.max);
export const consumableProjectSchema = z
    .strictObject({
        equipmentType: z.enum(['consumable', 'tool']),
        /** 底：原版消耗品的物品编号（`ItemDataBlock.persistentID`）。 */
        item: z.number().int().positive(),
        name: equipmentNameSchema,
        blockId: equipmentBlockIdSchema,
        nativeFlow: nativeEquipmentFlowSchema,
        /** 作者改过的原版 Item.terminalItemShortName；未修改时保留来源物品的短名。 */
        terminalItemShortName: z.string().optional(),
        /** 拾起一份时给的消耗品弹药格数（原版 `ConsumableAmmoMin` / `ConsumableAmmoMax`）；不写就是底的原值。 */
        amount: z.strictObject({min: amountSchema, max: amountSchema}).optional(),
        /** 作者改过的工具数值：Forge 块 id → 字段 path → 值，只放改过的项。 */
        toolFields: z.record(z.string(), z.record(z.string(), z.union([z.number(), z.string()]))).optional(),
        /** Same authored pose and export fields as every equipment work; item bodies use BaseItem. */
        partTransforms: z.record(z.string(), z.unknown()).optional(),
        /** The shared rigid model-attachment path; item-backed equipment can only host it at BaseItem. */
        modelAttachments: z.array(z.custom<WeaponModelAttachment>()).optional(),
        behaviors: equipmentBehaviorsSchema.optional(),
        /** 社区作品导入成个人副本时记下来源发布版本。 */
        origin: workOriginSchema.optional(),
        contentIds: workContentIdsSchema.optional()
    })
    .superRefine(refineEquipment);
export type ConsumableProject = z.infer<typeof consumableProjectSchema>;

/** 可以作底的一件原版物品。`tool` 是它能改的工具数值那一组（`weapon-tool-fields.ts` 的键），没有就是 undefined。 */
interface ConsumableBase {
    item: number;
    internalName: string;
    name: string;
    inventorySlot: 'Consumable' | 'HackingTool';
    amount: {min: number; max: number};
    tool?: string;
    row: Record<string, unknown>;
}

/** 工具数值挂在哪种原版预制体上：绊雷族复用 mine 字段，排雾器与熔锁器各用自己的字段。
 *  按预制体目录认，而不是按物品编号认，所以同一种预制体的每一行都走同一编辑、校验与导出路径。 */
const toolPrefabs: readonly (readonly [string, string])[] = [
    ['/Consumables/FogRepeller/', 'fogRepeller'],
    ['/Consumables/LockMelter/', 'lockMelter'],
    ['/Consumables/Tripmine/', 'mine']
];
const stringList = (value: unknown): string[] => (Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : []);
const count = (value: unknown) => (typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : 0);

function itemRows(catalog: Pick<WorkshopCatalog, 'exportBlocks'>): Record<string, unknown>[] {
    const rows = (catalog.exportBlocks as Record<string, {Blocks?: unknown} | undefined>).Item?.Blocks;
    return Array.isArray(rows) ? rows.filter(isRecord) : [];
}
/** 全部可作底的原版消耗品：物品表里放在消耗品栏的行，去掉游戏里没有任何功能的那几件（与地图工坊的物品选择器同一张排除表）。 */
export function consumableBases(catalog: Pick<WorkshopCatalog, 'exportBlocks'>): ConsumableBase[] {
    return itemRows(catalog)
        .flatMap(row => {
            const item = row.persistentID;
            if (
                row.inventorySlot !== 'Consumable' ||
                typeof item !== 'number' ||
                !Number.isSafeInteger(item) ||
                item <= 0 ||
                nonFunctionalItemIds.includes(item)
            )
                return [];
            const prefabs = stringList(row.FirstPersonPrefabs).concat(stringList(row.PickupPrefabs));
            const tool = toolPrefabs.find(([folder]) => prefabs.some(path => path.includes(folder)))?.[1];
            const internalName = typeof row.name === 'string' ? row.name : String(item);
            return [
                {
                    item,
                    internalName,
                    name: nativeItemName(item, typeof row.publicName === 'string' && row.publicName.trim() ? row.publicName : internalName),
                    inventorySlot: 'Consumable' as const,
                    amount: {min: count(row.ConsumableAmmoMin), max: count(row.ConsumableAmmoMax)},
                    ...(tool ? {tool} : {}),
                    row
                }
            ];
        })
        .sort((a, b) => a.item - b.item);
}
function consumableBase(catalog: Pick<WorkshopCatalog, 'exportBlocks'>, item: number): ConsumableBase | undefined {
    return consumableBases(catalog).find(base => base.item === item);
}
export function hackingToolBase(catalog: Pick<WorkshopCatalog, 'exportBlocks'>): ConsumableBase | undefined {
    const row = itemRows(catalog).find(row => row.persistentID === 53 && row.inventorySlot === 'HackingTool');
    if (!row) return undefined;
    return {
        item: 53,
        internalName: typeof row.name === 'string' ? row.name : '53',
        name: nativeItemName(53, t('workshop.tool.hackingName')),
        inventorySlot: 'HackingTool',
        amount: {min: 0, max: 0},
        tool: 'hacking',
        row
    };
}
export function itemProjectBase(catalog: Pick<WorkshopCatalog, 'exportBlocks'>, item: number): ConsumableBase | undefined {
    return item === 53 ? hackingToolBase(catalog) : consumableBase(catalog, item);
}
/** 这件消耗品实际的拾取数量：作者写过的，否则是底的原值。 */
export function consumableAmount(base: ConsumableBase, state: Pick<ConsumableProject, 'amount'>): {min: number; max: number} {
    return state.amount ?? base.amount;
}

/** 以一件原版消耗品为底的新工程：名字取原版名，块 id 从 10000 + 物品编号起（调用方再避开已用的号）。 */
export function createConsumable(catalog: Pick<WorkshopCatalog, 'exportBlocks'>, item: number): ConsumableProject {
    const base = consumableBase(catalog, item);
    if (!base) throw Error(t('workshop.consumable.baseMissing'));
    const nativeFlow = nativeEquipmentFlowReference('consumable');
    return consumableProjectSchema.parse({
        equipmentType: 'consumable',
        item,
        name: base.name,
        blockId: 10000 + item,
        nativeFlow,
        behaviors: createEquipmentBehaviors(nativeFlow)
    });
}
export function createHackingTool(catalog: Pick<WorkshopCatalog, 'exportBlocks'>): ConsumableProject {
    const base = hackingToolBase(catalog);
    if (!base) throw Error(t('workshop.tool.hackingBaseMissing'));
    const nativeFlow = nativeEquipmentFlowReference('hackingTool');
    return consumableProjectSchema.parse({
        equipmentType: 'tool',
        item: base.item,
        name: base.name,
        blockId: 10000 + base.item,
        nativeFlow,
        behaviors: createEquipmentBehaviors(nativeFlow)
    });
}

/** 拾取数量的提示：负数低于原版常见下限，下限大于上限时两端对调着用。整数与 Int32 范围由 schema 挡住。 */
export function consumableAmountHints(amount: {min: number; max: number}): string[] {
    const label = t('equipmentAuthoring.amount'),
        hints: string[] = [];
    for (const key of ['min', 'max'] as const) {
        const hint = usualRangeHint(label, usualRange(weaponField('weapon.Item.ConsumableAmmo' + (key === 'min' ? 'Min' : 'Max'))), amount[key]);
        if (hint) hints.push(hint);
    }
    if (amount.min > amount.max) hints.push(t('workshop.consumable.amountRange'));
    return [...new Set(hints)];
}

/** 结构已由 schema 判过的消耗品工程：底存在、块 id 不顶掉原版块、工具数值属于这种底且存得下；数量顺序只提示。 */
export function consumableProblems(
    catalog: Pick<WorkshopCatalog, 'exportBlocks' | 'reservedIds'>,
    state: ConsumableProject
): {errors: string[]; warnings: string[]} {
    const errors: string[] = [],
        warnings: string[] = [];
    if (state.nativeFlow.id !== (state.equipmentType === 'tool' ? 'hackingTool' : 'consumable')) errors.push(nativeEquipmentFlowProblem());
    const base = itemProjectBase(catalog, state.item);
    if (!base) errors.push(t(state.equipmentType === 'tool' ? 'workshop.tool.hackingBaseMissing' : 'workshop.consumable.baseMissing'));
    else if (
        (state.equipmentType === 'tool' && base.inventorySlot !== 'HackingTool') ||
        (state.equipmentType === 'consumable' && base.inventorySlot !== 'Consumable')
    )
        errors.push(t(state.equipmentType === 'tool' ? 'workshop.tool.hackingBaseMissing' : 'workshop.consumable.baseMissing'));
    // 导出的是物品表里的一行：保留编号表里已经有全部原版物品编号，块 id 不能顶掉任何一件。
    if (catalog.reservedIds?.some(id => id === state.blockId)) errors.push(t('workshop.validation.reservedId'));
    if (state.equipmentType === 'tool' && state.amount) errors.push(t('workshop.tool.amountUnsupported'));
    if (state.equipmentType === 'consumable' && state.amount) warnings.push(...consumableAmountHints(state.amount));
    if (state.toolFields !== undefined) {
        if (base?.tool) {
            const checks = weaponToolChecks(base.tool, state.toolFields, state.item);
            errors.push(...checks.errors);
            warnings.push(...checks.warnings);
        } else errors.push(t('workshop.validation.toolFields'));
    }
    for (const [index, attachment] of (state.modelAttachments ?? []).entries())
        if (attachment.host.part !== 'BaseItem') errors.push(t('workshop.validation.modelHost', {index: index + 1}));
    if (state.partTransforms) {
        if (state.equipmentType !== 'consumable' && Object.keys(state.partTransforms).length) errors.push(t('workshop.consumable.appearanceUnsupported'));
        for (const [key, value] of Object.entries(state.partTransforms)) {
            if (key !== String(itemAppearanceComponent)) {
                errors.push(t('workshop.consumable.appearanceUnsupported'));
                continue;
            }
            const {issues} = gearPartExportRowFromValue(value, itemAppearanceComponent);
            for (const issue of new Set(issues.map(entry => entry.code)))
                errors.push(
                    t('workshop.validation.partTransformField', {
                        slot: t('workshop.consumable.body'),
                        kind: t('workshop.validation.partTransformIssue.' + issue)
                    })
                );
            const pose = gearPartTransformFor(state, itemAppearanceComponent);
            if (pose?.children?.length || (pose?.localScale && (pose.localScale[0] !== pose.localScale[1] || pose.localScale[0] !== pose.localScale[2])))
                errors.push(t('workshop.consumable.appearanceUnsupported'));
        }
    }
    return {errors, warnings};
}

/** 导出的原版片段：底那一行整行复制成新行（编号 = 块 id），名字与拾取数量写成工程的值。
 *  整行复制，所以外观、手持、拾取与投掷的预制体和原版逐字相同；Forge 不写任何原版没有的字段。 */
export function consumableItemBlock(
    catalog: Pick<WorkshopCatalog, 'exportBlocks'>,
    state: ConsumableProject
): Record<string, unknown> & {persistentID: number} {
    const base = itemProjectBase(catalog, state.item);
    if (!base) throw Error(t(state.equipmentType === 'tool' ? 'workshop.tool.hackingBaseMissing' : 'workshop.consumable.baseMissing'));
    const amount = consumableAmount(base, state);
    return {
        ...structuredClone(base.row),
        persistentID: state.blockId,
        name: `${state.name}_Item`,
        publicName: state.name,
        ...(state.terminalItemShortName === undefined ? {} : {terminalItemShortName: state.terminalItemShortName}),
        ...(state.equipmentType === 'consumable' ? {ConsumableAmmoMin: amount.min, ConsumableAmmoMax: amount.max} : {}),
        internalEnabled: true
    };
}
