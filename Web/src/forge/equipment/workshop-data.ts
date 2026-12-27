import {usualRange, usualRangeHint} from '../usual-range.ts';
import {
    nativeNumberProblem,
    weaponFields,
    weaponComposites,
    weaponFieldText,
    weaponFieldHelp,
    weaponOptionText,
    weaponFieldVisible,
    type NativeNumberType,
    type WeaponFieldEditor
} from './weapon-fields.ts';
import {z} from 'zod';
import {formatVersion} from '../forge-version.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {
    createEquipmentBehaviors,
    refineEquipment,
    equipmentBehaviorsSchema,
    equipmentBlockIdSchema,
    equipmentDescriptionSchema,
    equipmentNameSchema,
    workContentIdsSchema
} from './equipment-authoring.ts';
import {nativeEquipmentFlowReference, nativeEquipmentFlowSchema, nativeEquipmentFlowProblem} from './native-equipment-flow.ts';
import {consumableItemBlock, consumableProblems, consumableProjectSchema, type ConsumableProject} from './consumable-data.ts';
import {workOriginSchema} from '../published-project-identity.ts';
import {
    gearPartComponentName,
    gearPartExportRowFromValue,
    gearPartExtraIdPattern,
    gearPartMaximumExtras,
    gearPartMaximumParts,
    gearPartTransformFor,
    isGearPartBlockId,
    readGearPartExtraPose,
    type GearPartExtraSource
} from './gear-part-transforms.ts';
import {
    isWeaponNativeColor,
    weaponNativeChecks,
    weaponNativeEdits,
    weaponNativeLabel,
    weaponNativePathValue,
    weaponNativeRightHandOf,
    weaponNativeSecondsOf,
    weaponNativeValuesEqual,
    weaponNativeTable,
    weaponNativeTableLabel,
    type WeaponNativeColor,
    type WeaponNativeTable
} from './weapon-native-tables.ts';
import {weaponToolChecks} from './weapon-tool-fields.ts';
import {flashlightMountSchema, flashlightPartComponent} from './flashlight-mount.ts';
import {isGunHandShape} from './gun-hand-shapes.ts';
import {gunMuzzleHint, gunPartPointsSchema, gunPointProblems, wholeGunProblems, wholeGunSchema} from './whole-gun.ts';
import {weaponRecoilChecks, weaponRecoilValue} from './weapon-recoil-fields.ts';
import {fireNoiseChecks, hasFireNoise} from './weapon-fire-noise.ts';
import {hasThermalSight, thermalSightChecks} from './weapon-thermal-sight.ts';
import {weaponProfileChecks} from './weapon-profiles.ts';
import {weaponPropertyProfileFields, type WeaponPropertyProfileField} from '../weapon/weapon-property-profiles.ts';
import {assertForgeJson, isRecord, errorMessage, isFiniteNumber, jsonFileText} from '../json.ts';
import {vanillaNativeRow} from '../vanilla-native-values.ts';
import {defineDataResource} from '../lib/data-resource.ts';
import {type WeaponModelAttachment} from '../model-assembly.ts';
import type {NativeBlock} from '../map/map-types.ts';
import {validateModelPartAppearance, type ModelPartAppearance} from '../composed-model.ts';
import {nativeSingleMax} from '../native-single.ts';

const isModelPartAppearance = (value: unknown): value is ModelPartAppearance => {
    try {
        validateModelPartAppearance(value);
        return true;
    } catch {
        return false;
    }
};

const extraVector = z.tuple([z.number(), z.number(), z.number()]);
/** 作者新加的一件部件：`part` 是目录里任何类别的部件键，`parent` 是它挂在哪个部件槽下（原生组件号，空 = 装备根）。
 *  姿态是它在父节点下的本地值，上限与槽位姿态相同（gear-part-transforms.ts）。 */
const workshopExtraPartSchema = z.strictObject({
    id: z.string(),
    part: z.string(),
    parent: z.number().int().nullable(),
    localPosition: extraVector.optional(),
    localEulerAngles: extraVector.optional(),
    localScale: extraVector.optional()
});
export type WorkshopExtraPart = z.infer<typeof workshopExtraPartSchema>;
/** 新加部件在部件条、视口与面板里的选择键；原有部位的选择键就是槽位键。 */
export const extraSlotKey = (id: string) => 'extra:' + id;
export const extraIdOf = (key: string | null | undefined) => (key?.startsWith('extra:') ? key.slice(6) : null);

// 一件武器（枪、近战、工具）的工程形状：目录引用与原版规则都在这个文件里，形状也归它。
// 物品表为底的工程在 consumable-data.ts，包括消耗品与骇入工具。
export const workshopStateSchema = z
    .strictObject({
        equipmentType: z.enum(['main', 'special', 'tool', 'melee']),
        templateId: z.number().int(),
        name: equipmentNameSchema,
        blockId: equipmentBlockIdSchema,
        nativeFlow: nativeEquipmentFlowSchema,
        parts: z.record(z.string(), z.string().nullable()),
        stats: z.record(z.string(), z.union([z.number(), z.boolean(), z.string()])),
        /** 「展开原版后坐力」里逐项改过的后坐力字段（`weapon-recoil-fields.ts`）：path → 值，只放改过的项。 */
        recoil: z.record(z.string(), z.number()).optional(),
        /** 从原版枪借来的枪声、枪口火光、弹壳与握法：借用种类 → 那把原版枪的模板编号。 */
        borrow: z
            .strictObject({
                sound: z.number().int().optional(),
                muzzleFlash: z.number().int().optional(),
                casing: z.number().int().optional(),
                grip: z.number().int().optional()
            })
            .optional(),
        /** 选枪界面上的说明文字，每种语言一份；导出进这件作品的 ForgeWeapon 文档，游戏按玩家的文字语言显示。不写就是原版的说明。 */
        description: equipmentDescriptionSchema.optional(),
        // 部件姿态的形状与上限在 site/gear-part-transforms.ts 一处定义（导出与模组共用同一组数），
        // 这里只固定它是"槽位键 → 姿态对象"的一张表；键是不是本工程的槽位、数值是否越界由
        // workshop-data 的 validateState 按目录与上限逐条判断。
        partTransforms: z.record(z.string(), z.unknown()).optional(),
        /** 手电配件的光源挂点与原版外壳显示（flashlight-mount.ts）：光仍是原版配件的原版光，只改它从哪里、朝哪里射出；不写就是原版挂点。 */
        flashlightMount: flashlightMountSchema.optional(),
        /** 新加部件，按作者添加的顺序；个数、id、部件与父槽由 validateState 判。 */
        extraParts: z.array(workshopExtraPartSchema).optional(),
        /** 模型库或组合模型的刚性附件；来源快照与位姿由统一模型装配合同校验。 */
        modelAttachments: z.array(z.custom<WeaponModelAttachment>()).optional(),
        /** 整枪模式（`whole-gun.ts`）：一个模型附件当整把枪，双手用模型自己的手插槽和预设的原版握姿；持枪预设按这把枪自己的零件定。 */
        wholeGun: wholeGunSchema.optional(),
        /** 换原版手型（`gun-hand-shapes.ts`）：抓握动画名，只改手指的样子，不改手贴枪的位置；不写就是零件自己的。 */
        handShapes: z.strictObject({left: z.string().optional(), right: z.string().optional()}).optional(),
        /** 顶替一个原版零件的模型上的枪口、左手与瞄准点（`whole-gun.ts`）：不写就还是原版节点的位置。 */
        partPoints: gunPartPointsSchema.optional(),
        /** 整把枪下保留显示并跟着所挂原版节点动的模型附件（id）。 */
        gunFollowers: z.array(z.string()).optional(),
        /** 整把枪与各原版零件（部位键）的颜色、发光、透明度；零件自己没写的项沿用整把枪的。导出为 ForgeWeapon 的 appearance / partAppearances；新加部件的独立外观尚未接通。 */
        surfaces: z
            .strictObject({
                whole: z.custom<ModelPartAppearance>(isModelPartAppearance).optional(),
                parts: z.record(z.string(), z.custom<ModelPartAppearance>(isModelPartAppearance)).optional()
            })
            .optional(),
        /** 近战的挥击方式：MeleeAnimationSetDataBlock 的 id。不写就是模板自己的动作与声音。 */
        meleeAnimationSet: z.number().int().optional(),
        /** 作者改过的原生表字段：字段表的 block 名 → 字段 path → 值（`weapon-native-tables.ts` 声明哪些表可写）。
         *  只放改过的项；导出一张表时才把它复制成新块并改这几条 path，没改过的表不进包。 */
        nativeTables: z
            .record(
                z.string(),
                z.record(z.string(), z.union([z.number(), z.boolean(), z.string(), z.array(z.string()), z.custom<WeaponNativeColor>(isWeaponNativeColor)]))
            )
            .optional(),
        /** 作者改过的工具数值（地雷、哨戒炮、追踪器）：Forge 块 id → 字段 path → 值（`weapon-tool-fields.ts` 声明哪些能写）。
         *  没写的就是游戏自己的值；导出成按工具物品编号的 ForgeWeapon 文档。 */
        toolFields: z.record(z.string(), z.record(z.string(), z.union([z.number(), z.string()]))).optional(),
        /** 枪声噪声半径（`weapon-fire-noise.ts`）：只放作者填过的项，空着就是原版枪声；导出进这把枪自己的 ForgeWeapon 文档。 */
        fireNoise: z.strictObject({radiusMin: z.number().optional(), radiusMax: z.number().optional()}).optional(),
        /** 热成像镜（weapon-thermal-sight.ts）：没有这一项就是普通镜片。 */
        thermalSight: z.strictObject({Enabled: z.boolean(), HighColor: z.string().optional(), LowColor: z.string().optional()}).optional(),
        /** 武器属性档案（`forge/weapon/weapon-property-profiles.ts`）：具名的八项原版数值，导出成同一 id/revision 的运行资源，
         *  行为里的「武器属性档案」卡按名字选用。形状在这里，id、名字、原生类型由 validateState 逐条判。 */
        propertyProfiles: z
            .array(
                z.strictObject({
                    id: z.string(),
                    name: z.string(),
                    values: z.strictObject(
                        Object.fromEntries(weaponPropertyProfileFields.map(field => [field, z.number()])) as Record<WeaponPropertyProfileField, z.ZodNumber>
                    )
                })
            )
            .optional(),
        behaviors: equipmentBehaviorsSchema.optional(),
        /** 社区作品导入成个人副本时记下来源发布版本；房间、地图、行为用同一种来源标记。 */
        origin: workOriginSchema.optional(),
        contentIds: workContentIdsSchema.optional()
    })
    .superRefine((value, context) => {
        refineEquipment(value, context);
        for (const [block, fields] of Object.entries(value.nativeTables ?? {}))
            for (const [path, color] of Object.entries(fields)) {
                if (weaponNativeTable(block)?.fields.find(field => field.path === path)?.type === 'color' && !isWeaponNativeColor(color))
                    context.addIssue({
                        code: 'custom',
                        path: ['nativeTables', block, path],
                        message: t('workshop.validation.nativeColor', {label: weaponNativeLabel(block, path)})
                    });
            }
    });
/** 一件武器工程。 */
export type WorkshopState = z.infer<typeof workshopStateSchema>;
export type {ConsumableProject};
/** 装备库里的一条记录：装备模板或物品表为底的作品。 */
export type EquipmentProject = WorkshopState | ConsumableProject;
export const equipmentProjectSchema = z.union([workshopStateSchema, consumableProjectSchema]);
export const isConsumableProject = (state: EquipmentProject): state is ConsumableProject => state.equipmentType === 'consumable' || 'item' in state;
/** Native rows retain every source field; only the members consumed here have named types. */
interface WorkshopNativeBlock extends NativeBlock {
    persistentID: number;
    name: string;
    internalEnabled: boolean;
}
interface WorkshopNativeItem extends WorkshopNativeBlock {
    inventorySlot: string | null;
    FirstPersonPrefabs: string[];
}
interface WorkshopRecoil extends WorkshopNativeBlock {
    power: {Min: number; Max: number};
    horizontalScale: {Min: number; Max: number};
    verticalScale: {Min: number; Max: number};
}
interface WorkshopNativeTable<T extends WorkshopNativeBlock = WorkshopNativeBlock> {
    Headers: unknown[];
    Blocks: T[];
    LastPersistentID: number;
}
export interface WorkshopTemplate {
    id: number;
    name: string;
    internalName: string;
    kind: 'sentry' | 'weapon' | 'tool' | 'melee';
    gear: WorkshopNativeBlock & {GearJSON: string};
    category: WorkshopNativeBlock & {PartAlignPriority: {AlignType: string; PartPrio: string[]}[]};
    archetype: WorkshopNativeBlock | null;
    archetypeField: string | null;
    baseItem: WorkshopNativeItem;
    itemFPS: WorkshopNativeBlock;
    alignPriorities: {alignType: string; partPrio: number[]}[];
    stats: WorkshopState['stats'];
    thumbnail: string | null;
}
export interface WorkshopPart {
    id: number;
    component: number;
    slot: string;
    key: string;
    name: string;
    payloadType: string | null;
    aligns: {alignType: string; alignName: string}[];
    thumbnail?: string;
    model: {file: string; revision: string; textures: string[]} | null;
    empty: boolean;
    available: boolean;
    unavailableReason?: string;
}
export interface WorkshopSlot {
    component: number;
    key: string;
    label: string;
    align: string | null;
    family: 'gear' | 'melee';
}
interface WorkshopVariantType {
    component: number;
    values: Record<string, number>;
}
export interface WorkshopCatalog {
    version: string;
    source: {repository: string; commit: string; version: string; url: string; files: {filename: string; sha256: string}[]};
    statDefinitions: Record<string, unknown>[];
    templates: WorkshopTemplate[];
    slots: WorkshopSlot[];
    parts: WorkshopPart[];
    exportBlocks: Record<string, WorkshopNativeTable> & {PlayerOfflineGear: WorkshopNativeTable<WorkshopTemplate['gear']>};
    items: WorkshopNativeItem[];
    recoils: WorkshopRecoil[];
    muzzleFlashes: WorkshopNativeBlock[];
    meleeAnimationSets: WorkshopNativeBlock[];
    ammoCapacities: Record<string, number>;
    reservedIds: number[];
    variantTypes: Partial<Record<number, WorkshopVariantType>>;
    partBlocks: Partial<Record<number, WorkshopNativeBlock[]>>;
    /** 手电部件行 → 它的 prefab 读的 FlashlightSettings 行（部件行号的十进制写法作键）。 */
    flashlightSettings: Partial<Record<string, number>>;
    /** 原版物品编号对应模型库已发布的缩略图，与地图物品使用同一来源。 */
    itemThumbnails: Partial<Record<string, string>>;
}
const records = (value: unknown): value is Record<string, unknown>[] => Array.isArray(value) && value.every(isRecord);
const workshopTemplate = (value: unknown) =>
    isRecord(value) &&
    isFiniteNumber(value.id) &&
    typeof value.name === 'string' &&
    typeof value.kind === 'string' &&
    isRecord(value.gear) &&
    typeof value.gear.GearJSON === 'string' &&
    isRecord(value.baseItem) &&
    typeof value.baseItem.inventorySlot === 'string' &&
    isFiniteNumber(value.baseItem.persistentID) &&
    isRecord(value.category) &&
    (value.archetype === null || isRecord(value.archetype)) &&
    isRecord(value.itemFPS) &&
    isRecord(value.stats) &&
    Array.isArray(value.alignPriorities) &&
    (value.thumbnail === null || typeof value.thumbnail === 'string');
const workshopSlot = (value: unknown) =>
    isRecord(value) &&
    isFiniteNumber(value.component) &&
    typeof value.key === 'string' &&
    typeof value.label === 'string' &&
    (value.align === null || typeof value.align === 'string') &&
    (value.family === 'gear' || value.family === 'melee');
const workshopPart = (value: unknown) =>
    isRecord(value) &&
    isFiniteNumber(value.id) &&
    isFiniteNumber(value.component) &&
    typeof value.slot === 'string' &&
    typeof value.key === 'string' &&
    typeof value.name === 'string' &&
    Array.isArray(value.aligns) &&
    typeof value.empty === 'boolean' &&
    typeof value.available === 'boolean' &&
    (value.model === null ||
        (isRecord(value.model) &&
            typeof value.model.file === 'string' &&
            typeof value.model.revision === 'string' &&
            Array.isArray(value.model.textures) &&
            value.model.textures.every(item => typeof item === 'string')));
const workshopBlockTable = (value: unknown) =>
    isRecord(value) &&
    Object.values(value).every(
        block => isRecord(block) && Array.isArray(block.Headers) && Array.isArray(block.Blocks) && isFiniteNumber(block.LastPersistentID)
    );
function isWorkshopCatalog(value: unknown): value is WorkshopCatalog {
    if (
        !isRecord(value) ||
        value.version !== formatVersion ||
        !isRecord(value.source) ||
        !records(value.statDefinitions) ||
        !Array.isArray(value.templates) ||
        !value.templates.every(workshopTemplate) ||
        !workshopBlockTable(value.exportBlocks) ||
        !isRecord(value.variantTypes) ||
        !records(value.items) ||
        !records(value.recoils) ||
        !isRecord(value.partBlocks) ||
        !Array.isArray(value.reservedIds) ||
        !value.reservedIds.every(isFiniteNumber) ||
        !records(value.muzzleFlashes) ||
        !records(value.meleeAnimationSets) ||
        !isRecord(value.ammoCapacities) ||
        !Array.isArray(value.slots) ||
        !value.slots.every(workshopSlot) ||
        !Array.isArray(value.parts) ||
        !value.parts.every(workshopPart)
    )
        return false;
    if (
        !Object.values(value.variantTypes).every(
            row => isRecord(row) && isFiniteNumber(row.component) && isRecord(row.values) && Object.values(row.values).every(isFiniteNumber)
        )
    )
        return false;
    if (!Object.values(value.partBlocks).every(rows => records(rows) && rows.every(row => isFiniteNumber(row.persistentID)))) return false;
    if (!isRecord(value.flashlightSettings) || !Object.values(value.flashlightSettings).every(isFiniteNumber)) return false;
    if (!isRecord(value.itemThumbnails) || !Object.entries(value.itemThumbnails).every(([id, file]) => /^[1-9]\d*$/.test(id) && typeof file === 'string'))
        return false;
    if (
        !value.items.every(
            row =>
                isFiniteNumber(row.persistentID) &&
                (row.inventorySlot === null || typeof row.inventorySlot === 'string') &&
                Array.isArray(row.FirstPersonPrefabs) &&
                row.FirstPersonPrefabs.every(item => typeof item === 'string')
        )
    )
        return false;
    return value.recoils.every(row => isFiniteNumber(row.persistentID)) && Object.values(value.ammoCapacities).every(isFiniteNumber);
}
/** One boundary for the generated Workshop catalog used by fetch, local files and the server. */
const workshopCatalogSchema = z.custom<WorkshopCatalog>(isWorkshopCatalog, {message: 'Invalid Workshop catalog'});
/** The data `readWorkshopCatalog` reads synchronously. Pages outside the Workshop's preloaded scope load it first. */
export const workshopCatalogInputs = ['data/catalogs/weapon-fields.json', 'data/catalogs/vanilla-values-native.json'] as const;
export function readWorkshopCatalog(value: unknown): WorkshopCatalog {
    assertForgeJson(value, 'Workshop catalog');
    const catalog = structuredClone(workshopCatalogSchema.parse(value));
    for (const [kind, table] of Object.entries(catalog.exportBlocks)) {
        for (let index = 0; index < table.Blocks.length; index++) {
            const original = vanillaNativeRow(kind, table.Blocks[index]!.persistentID);
            if (original) table.Blocks[index] = original as (typeof table.Blocks)[number];
        }
    }
    for (const template of catalog.templates) {
        template.gear = (vanillaNativeRow('PlayerOfflineGear', template.id) ?? template.gear) as typeof template.gear;
        template.category = (vanillaNativeRow('GearCategory', template.category.persistentID) ?? template.category) as typeof template.category;
        template.baseItem = (vanillaNativeRow('Item', template.baseItem.persistentID) ?? template.baseItem) as typeof template.baseItem;
        template.itemFPS = (vanillaNativeRow('ItemFPSSettings', template.itemFPS.persistentID) ?? template.itemFPS) as typeof template.itemFPS;
        if (template.archetype)
            template.archetype = (vanillaNativeRow(template.kind === 'melee' ? 'MeleeArchetype' : 'Archetype', template.archetype.persistentID) ??
                template.archetype) as typeof template.archetype;
        template.stats = statsForTemplate(template);
    }
    return catalog;
}
/** The published Workshop catalog, read once per page; `workshopCatalogInputs` are loaded first (`loadEquipmentCatalog`). */
export const workshopCatalogResource = defineDataResource('data/workshop/catalog.json', readWorkshopCatalog);
const isWorkshopExport = (value: unknown): value is {exportBlocks: WorkshopCatalog['exportBlocks']} =>
    isRecord(value) && workshopBlockTable(value.exportBlocks);
export function readWorkshopExportBlocks(value: unknown): WorkshopCatalog['exportBlocks'] {
    assertForgeJson(value, 'Workshop export catalog');
    if (!isWorkshopExport(value)) throw Error('Invalid Workshop export catalog');
    return value.exportBlocks;
}
const ARCHETYPE_FIELDS = ['SemiArchetype', 'BurstArchetype', 'AutoArchetype', 'SemiBurstArchetype'];
// eWeaponFireMode has eight members: Semi=0 Burst=1 Auto=2 SemiBurst=3 and SentryGunSemi/Auto/Burst/ShotgunSemi=10..13
// (catalog/gameplay-ledger/vanilla-player.json, dump.cs:572235). A handheld gun's GearCategory names an archetype only for the first four
// (ForgeCore `Gear.ArchetypeId` reads 0 for the rest, so such a gun would have no firing archetype); a sentry picks its archetype
// by `sentryArchetypes` below, which is how the other four are reached: Semi/Auto/Burst and the Shotgun switch.
const FIRE_MODES = ['Semi', 'Burst', 'Auto', 'SemiBurst'];
const COMPONENT_KEYS = 'abcdefghijklmnopqrst';
const PRESENTATION_COMPONENTS = [8, 9, 10, 11, 7, 6];
const clone = <T>(value: T): T => structuredClone(value);
const isComponent = (value: unknown): value is {c: number; v: number} => isRecord(value) && typeof value.c === 'number' && typeof value.v === 'number';
const at = (object: unknown, key: string): unknown => {
    let value = object;
    for (const field of key.split('.')) {
        if (!isRecord(value)) return undefined;
        value = value[field];
    }
    return value;
};
const slotLabel = (slot: WorkshopSlot) => t(`workshop.slot.${slot.key}`);

// 工程自身的分类：只决定装备栏与 BaseItem 家族，不决定运行行为。main=GearStandard，
// special=GearSpecial，tool=GearClass（哨戒/地雷/C-Foam/追踪器共用工具栏），melee=GearMelee。
export const equipmentTypes = [
    {key: 'main', inventorySlot: 'GearStandard'},
    {key: 'special', inventorySlot: 'GearSpecial'},
    {key: 'tool', inventorySlot: 'GearClass'},
    {key: 'melee', inventorySlot: 'GearMelee'}
] as const;

// 模板的原生行为：由 baseItem 的栏位与 persistentID 唯一确定，是运行行为与 BaseItem 的唯一来源。
const equipmentBehaviors = [
    {key: 'main', inventorySlot: 'GearStandard', behavior: 'handheld', baseItems: [108, 156]},
    {key: 'special', inventorySlot: 'GearSpecial', behavior: 'handheld', baseItems: [109, 110]},
    {key: 'sentry', inventorySlot: 'GearClass', behavior: 'deploySentry', baseItems: [97]},
    {key: 'mine', inventorySlot: 'GearClass', behavior: 'placeMine', baseItems: [37]},
    {key: 'cfoam', inventorySlot: 'GearClass', behavior: 'sprayFoam', baseItems: [73]},
    {key: 'tracker', inventorySlot: 'GearClass', behavior: 'scan', baseItems: [28]},
    {key: 'melee', inventorySlot: 'GearMelee', behavior: 'melee', baseItems: [100, 161, 162, 163]}
];

/** 射击模板是主/副武器，近战模板只能是近战，其余模板都是工具。
 *  这是游戏的界线：原版物品表里枪的第一人称预制件（BulletWeapon / ShotgunWeapon FirstPerson）只存在于主、副武器两个栏位，
 *  工具栏位的每个物品各有自己的预制件（哨戒、地雷、C-Foam、追踪器），近战栏位同样；放不进别的栏位就没有可导出的 BaseItem。 */
export function equipmentTypeAllowed(template: Pick<WorkshopTemplate, 'kind'>, classification: string) {
    if (template.kind === 'weapon') return classification === 'main' || classification === 'special';
    return classification === (template.kind === 'melee' ? 'melee' : 'tool');
}

/** 一件装备能用的部件槽：近战只有锤头/锤颈/握柄/柄尾，枪、工具与哨戒共用另外那一套。 */
export function templateSlots(catalog: WorkshopCatalog, template: Pick<WorkshopTemplate, 'kind'>): WorkshopSlot[] {
    const family = template.kind === 'melee' ? 'melee' : 'gear';
    return catalog.slots.filter(slot => slot.family === family);
}
/** 工程的部件槽随它的模板走；模板不存在时没有槽位，由 validateState 报 templateMissing。 */
export function projectSlots(catalog: WorkshopCatalog, state: Pick<WorkshopState, 'templateId'>): WorkshopSlot[] {
    const template = catalog.templates.find(item => item.id === state.templateId);
    return template ? templateSlots(catalog, template) : [];
}

/** 新加部件的独立外观游戏端还没有目标（game-support.ts 的 gear.surface.extra）：校验与导出说同一句话。 */
function extraSurfaceProblem(state: Pick<WorkshopState, 'extraParts'>, key: string): string | undefined {
    const index = (state.extraParts ?? []).findIndex(extra => 'extra:' + extra.id === key);
    return index < 0 ? undefined : t('workshop.validation.extraSurface', {part: extraPartLabel(index)});
}

/** 独立作品与 Rundown 共用的外观投影：编辑器部位键只在导出时解析成原生槽位名。 */
export function exportWeaponSurfaces(
    catalog: WorkshopCatalog,
    state: EquipmentProject
): {appearance?: ModelPartAppearance; partAppearances?: {part: string; appearance: ModelPartAppearance}[]} {
    if (isConsumableProject(state) || !state.surfaces) return {};
    const slots = projectSlots(catalog, state);
    const partAppearances = Object.entries(state.surfaces.parts ?? {})
        .map(([key, appearance]) => {
            const extra = extraSurfaceProblem(state, key);
            if (extra) throw Error(extra);
            const slot = slots.find(row => row.key === key);
            const selected = slot && catalog.parts.find(row => row.key === state.parts[slot.key] && row.component === slot.component && !row.empty);
            if (!slot || !selected) throw Error(t('workshop.validation.invalidPart', {slot: slot ? slotLabel(slot) : key}));
            validateModelPartAppearance(appearance);
            return {part: gearPartComponentName(slot.component), appearance: structuredClone(appearance)};
        })
        .sort((a, b) => (a.part < b.part ? -1 : a.part > b.part ? 1 : 0));
    if (state.surfaces.whole) validateModelPartAppearance(state.surfaces.whole);
    return {...(state.surfaces.whole ? {appearance: structuredClone(state.surfaces.whole)} : {}), ...(partAppearances.length ? {partAppearances} : {})};
}

export function equipmentBehavior(template: WorkshopTemplate) {
    const behavior = equipmentBehaviors.find(
        item => item.inventorySlot === template.baseItem.inventorySlot && item.baseItems.includes(template.baseItem.persistentID)
    );
    if (!behavior) throw new Error(t('workshop.validation.equipmentType'));
    return behavior;
}

// 新建工程时的默认分类。跨栏位的射击武器由作者在工程里改分类（main↔special），不改模板。
export function defaultEquipmentType(template: WorkshopTemplate) {
    const behavior = equipmentBehavior(template);
    const type = equipmentTypes.find(candidate => candidate.inventorySlot === behavior.inventorySlot);
    if (!type) throw new Error(t('workshop.validation.equipmentType'));
    return type;
}

// 分类是工程自身字段：只读 state，缺失或非法一律抛错，不回退到模板的原生栏位。
export function equipmentType(state: Pick<WorkshopState, 'equipmentType'>) {
    const type = equipmentTypes.find(item => item.key === state?.equipmentType);
    if (!type) throw new Error(t('workshop.validation.equipmentType'));
    return type;
}

// Limits describe the native field types, not the vanilla game's weapon balance.
/** `warnMin` / `warnMax` 是字段表写的原版常见范围，只用于提示；硬边界是原生类型（`statValueProblem`）。`unit` 取字段表的单位。 */
export interface StatDefinition {
    key: string;
    labelKey: string;
    nameZh: string;
    nameEn: string;
    helpZh: string;
    helpEn: string;
    tier: 'basic' | 'advanced';
    type: string;
    group: string;
    warnMin?: number;
    warnMax?: number;
    unit?: string;
    step?: number;
    stateOnly?: boolean;
    defaultValue?: number | boolean;
    options?: {value: string; zh: string; en: string}[];
    editor: WeaponFieldEditor;
}
const definitions = new WeakMap<ReturnType<typeof weaponFields>, StatDefinition[]>();
export const statDefinitions = (): StatDefinition[] => {
    const fields = weaponFields(),
        cached = definitions.get(fields);
    if (cached) return cached;
    const result: StatDefinition[] = [
        ...fields
            .filter(field => field.editor.surface === 'stats')
            .map(field => ({
                key: field.path,
                labelKey: 'workshop.stat.' + field.path,
                nameZh: field.nameZh,
                nameEn: field.nameEn,
                helpZh: field.helpZh,
                helpEn: field.helpEn,
                tier: field.tier,
                type: field.type === 'integer' ? 'number' : field.type,
                group: field.editor.statGroup!,
                warnMin: field.warnMin,
                warnMax: field.warnMax,
                unit: field.unit ?? undefined,
                step: field.type === 'integer' ? 1 : field.editor.step,
                options: field.editor.options,
                editor: field.editor
            })),
        ...weaponComposites().map(field => ({
            key: field.key,
            labelKey: 'workshop.stat.' + field.key,
            nameZh: field.zh,
            nameEn: field.en,
            helpZh: field.helpZh,
            helpEn: field.helpEn,
            tier: field.tier,
            type: field.type,
            group: field.editor.statGroup!,
            step: field.editor.step,
            stateOnly: true,
            defaultValue: field.key === 'Shotgun' ? undefined : field.default,
            editor: field.editor
        }))
    ].sort((a, b) => a.editor.order - b.editor.order);
    definitions.set(fields, result);
    return result;
};
export const statLabel = (field: StatDefinition) => weaponFieldText(field);
export const statHelp = (field: StatDefinition) => weaponFieldHelp(field);
export const statOptionLabel = (field: StatDefinition, value: unknown) => {
    const option = field.options?.find(option => option.value === value);
    return option ? weaponOptionText(option) : String(value);
};
/** 数值字段的原生类型：整数字段（步长 1）是 Int32，其余是 Single。 */
export const statNumberType = (field: StatDefinition): NativeNumberType => (field.step === 1 ? 'integer' : 'number');
/** 只拒绝游戏读不了的值：数字存不下、开关不是真假、选项不在原生枚举里。原版参照不参与。 */
export function statValueProblem(field: StatDefinition, value: unknown): string | undefined {
    const label = statLabel(field);
    if (field.type === 'number') return nativeNumberProblem(label, statNumberType(field), value);
    if (field.type === 'boolean' && typeof value !== 'boolean') return t('workshop.validation.boolean', {label});
    if (field.type === 'enum' && !field.options?.some(option => option.value === value)) return t('workshop.validation.enum', {label});
    return undefined;
}
/** 存得下但可能不是作者想要的：超出原版常见范围、模式开着时数量为 0（`visibleMinimum`）、成对的起点大于终点。
 *  伤害衰减由 `BulletWeapon.BulletHit`（RVA 0x145EE10）只在距离大于起点时算 `(d - x) / (y - x)` 再取 `Max(1 - f, 最低倍率)`，
 *  两端相等或反着填都是有限数；弹壳速度由 `EjectCasing`（RVA 0x145F800）交给 `Random.Range`。所以都只提示。 */
export function statValueHints(field: StatDefinition, value: unknown, stats: Record<string, unknown>): string[] {
    if (field.type !== 'number' || typeof value !== 'number' || !Number.isFinite(value)) return [];
    const label = statLabel(field),
        hints: string[] = [],
        usual = usualRangeHint(label, usualRange(field), value);
    if (usual) hints.push(usual);
    const active = !!field.editor.visibleWhen && field.editor.visibleWhen.values.some(entry => entry === stats[field.editor.visibleWhen!.field]);
    if (active && field.editor.visibleMinimum !== undefined && value < field.editor.visibleMinimum) hints.push(t('workshop.validation.shotgunPellets'));
    const end = field.editor.maximumField,
        maximum = end && stats[end],
        endField = end ? statDefinitions().find(entry => entry.key === end) : undefined;
    if (typeof maximum === 'number' && value > maximum && endField) hints.push(t('workshop.validation.range', {label, end: statLabel(endField)}));
    return hints;
}

/** One swing style: a native melee animation set and the swing sound every vanilla melee pairs with it. */
interface MeleeStyle {
    animationSet: number;
    sfxSet: number;
    name: string;
}
/**
 * 挥击方式的全部选项，取自原版近战模板：每个模板的 MeleeArchetype 同时指向一个动作组和一个声音组，
 * 选项沿用原版的这对搭配。动作组若在原版里配过不止一种声音，就不作为选项——不替玩家猜声音。
 */
export function meleeStyles(catalog: WorkshopCatalog): MeleeStyle[] {
    const pairs = new Map<number, Set<number>>();
    for (const template of catalog.templates) {
        const archetype = template.kind === 'melee' && isRecord(template.archetype) ? template.archetype : null;
        if (!archetype || !isFiniteNumber(archetype.MeleeAnimationSet) || !isFiniteNumber(archetype.MeleeSFXSet)) continue;
        const sounds = pairs.get(archetype.MeleeAnimationSet) ?? new Set<number>();
        sounds.add(archetype.MeleeSFXSet);
        pairs.set(archetype.MeleeAnimationSet, sounds);
    }
    return catalog.meleeAnimationSets.flatMap(set => {
        const sounds = [...(pairs.get(set.persistentID as number) ?? [])];
        return sounds.length === 1 && typeof set.name === 'string' ? [{animationSet: set.persistentID as number, sfxSet: sounds[0]!, name: set.name}] : [];
    });
}
/** The animation set this melee swings with: the project's choice, or the template's own. */
export function meleeAnimationSetOf(template: WorkshopTemplate, state: Pick<WorkshopState, 'meleeAnimationSet'>): number | undefined {
    const own = isRecord(template.archetype) ? template.archetype.MeleeAnimationSet : undefined;
    return state.meleeAnimationSet ?? (isFiniteNumber(own) ? own : undefined);
}

/** 能从原版枪借的四样：枪声（gear 组件 5）、枪口火光（6）、弹壳（7）、握法（ItemFPSSettings 组件 4，连同装备类别里的
 *  第一人称手臂姿态与第三人称动作）。借用只是把这几个引用指到那把原版枪的同一行，不复制、不新建表。 */
export const borrowKinds = [
    {key: 'sound', component: 5},
    {key: 'muzzleFlash', component: 6},
    {key: 'casing', component: 7},
    {key: 'grip', component: 4}
] as const;
export type BorrowKind = (typeof borrowKinds)[number]['key'];
/** 能借出某一样的原版枪：射击模板里 gear 包有那个组件的。 */
export function borrowDonors(catalog: WorkshopCatalog, kind: BorrowKind): WorkshopTemplate[] {
    const component = borrowKinds.find(row => row.key === kind)!.component;
    return catalog.templates.filter(template => template.kind === 'weapon' && componentValues(template.gear).some(row => row.c === component));
}
/** 这件作品借的那把原版枪；没借或借的枪不在目录里就是 undefined。 */
export function borrowDonor(catalog: WorkshopCatalog, state: Pick<WorkshopState, 'borrow'>, kind: BorrowKind): WorkshopTemplate | undefined {
    const id = state.borrow?.[kind];
    return id === undefined ? undefined : borrowDonors(catalog, kind).find(template => template.id === id);
}

/** 借来的组件值：gear 组件号 → 那把原版枪上的值。 */
function borrowedComponent(catalog: WorkshopCatalog, state: Pick<WorkshopState, 'borrow'>, component: number): number | undefined {
    const kind = borrowKinds.find(row => row.component === component)?.key;
    const donor = kind && borrowDonor(catalog, state, kind);
    return donor ? componentValues(donor.gear).find(row => row.c === component)?.v : undefined;
}

const statRangeCache = new WeakMap<WorkshopCatalog, Map<string, Map<string, {min: number; max: number}>>>();
/** 同类原版模板的数值参照；只展示单值或参照区间，不参与合法性判断。 */
export function vanillaStatRanges(catalog: WorkshopCatalog, kind: string): ReadonlyMap<string, {min: number; max: number}> {
    let byKind = statRangeCache.get(catalog);
    if (!byKind) {
        byKind = new Map();
        statRangeCache.set(catalog, byKind);
    }
    let ranges = byKind.get(kind);
    if (!ranges) {
        ranges = new Map();
        for (const template of catalog.templates.filter(row => row.kind === kind))
            for (const [key, value] of Object.entries(statsForTemplate(template))) {
                if (typeof value !== 'number' || !Number.isFinite(value)) continue;
                const range = ranges.get(key);
                ranges.set(key, range ? {min: Math.min(range.min, value), max: Math.max(range.max, value)} : {min: value, max: value});
            }
        byKind.set(kind, ranges);
    }
    return ranges;
}

// These fields remain in the native export; disclosure only follows active behavior.
export function statVisible(field: StatDefinition, template: WorkshopTemplate, stats: Record<string, unknown>) {
    return Object.hasOwn(stats, field.key) && weaponFieldVisible(field.editor, template.kind, stats);
}

// A project owns the complete current stat set. Missing fields are validation errors; they are not
// repopulated from a template as an implicit migration.
export function effectiveStats(_template: WorkshopTemplate, stats: WorkshopState['stats']) {
    return {...stats};
}

// 模式开启时补上合法的起始数量；回到原版关闭状态时，只还原自动带入的 1，保留作者填写的其他数量。
export function changeStat(stats: WorkshopState['stats'], key: string, value: string | number | boolean, original: WorkshopState['stats']) {
    const next = {...stats, [key]: value};
    const count = key === 'Shotgun' ? 'ShotgunBulletCount' : key === 'PiercingBullets' ? 'PiercingDamageCountLimit' : undefined;
    if (count) {
        if (value === true && !(typeof next[count] === 'number' && next[count] >= 1)) next[count] = 1;
        if (value === false && original[key] === false && original[count] === 0 && next[count] === 1) next[count] = 0;
    }
    return next;
}

export function componentValues(gear: {GearJSON: string}): {c: number; v: number}[] {
    const parsed = typeof gear.GearJSON === 'string' ? JSON.parse(gear.GearJSON) : gear;
    if (!isRecord(parsed) || !isRecord(parsed.Packet) || !isRecord(parsed.Packet.Comps)) throw Error('Invalid native gear packet');
    return Object.values(parsed.Packet.Comps)
        .filter(isComponent)
        .filter(value => Number.isInteger(value.c));
}

// statsForTemplate 产出的正是 stats，所以入参不能要求已经带 stats——生成器先建模板再算 stats。入参按这个函数真正读到的四项声明，
// 而不是照抄目录里那个由 catalog.json 推出来的字面量类型，否则生成器只能靠 as unknown as 绕过去。
type StatsInput = {kind: string; archetype: unknown; gear: {GearJSON: string}; baseItem: {FirstPersonPrefabs: readonly string[]}};
export function statsForTemplate(template: StatsInput): WorkshopState['stats'] {
    if (!template.archetype) return {};
    const stats: WorkshopState['stats'] = {};
    for (const field of statDefinitions()) {
        if ((field.group === 'melee') !== (template.kind === 'melee')) continue;
        if (field.defaultValue !== undefined && template.kind !== 'weapon') continue;
        const native = at(template.archetype, field.key);
        if (!field.stateOnly && native === undefined) continue;
        const value =
            field.key === 'Shotgun'
                ? template.kind === 'sentry'
                    ? componentValues(template.gear).some(component => component.c === 1 && component.v === 13)
                    : template.baseItem.FirstPersonPrefabs.some(path => path.endsWith('/ShotgunWeaponFirstPerson.prefab'))
                : (field.defaultValue ?? native);
        if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') throw Error('Invalid workshop stat: ' + field.key);
        stats[field.key] = value;
    }
    return stats;
}
export function createState(catalog: WorkshopCatalog, templateId = catalog.templates[0]?.id): WorkshopState {
    const template = catalog.templates.find(item => item.id === templateId);
    if (!template) throw new Error(t('workshop.validation.templateMissing'));
    const components = new Map(componentValues(template.gear).map(comp => [comp.c, comp.v]));
    const parts = Object.fromEntries(
        templateSlots(catalog, template).map(slot => {
            const id = components.get(slot.component);
            if (id === undefined) return [slot.key, null];
            const variant = catalog.variantTypes?.[slot.component];
            const part = catalog.parts.find(
                part =>
                    part.component === slot.component &&
                    part.id === id &&
                    (!variant || (part.payloadType !== null && variant.values[part.payloadType] === (components.get(variant.component) ?? 0)))
            );
            if (!part) throw new Error(t('workshop.validation.nativePartMissing', {template: template.name, slot: slotLabel(slot), id}));
            return [slot.key, part.key];
        })
    );
    const state = {
        equipmentType: defaultEquipmentType(template).key,
        templateId,
        name: template.name,
        blockId: 10000 + Number(template.id),
        parts,
        stats: statsForTemplate(template),
        partTransforms: {},
        nativeFlow: nativeEquipmentFlowReference(equipmentBehavior(template).behavior),
        behaviors: createEquipmentBehaviors(nativeEquipmentFlowReference(equipmentBehavior(template).behavior))
    };
    return workshopStateSchema.parse(state);
}

/** 新加部件在界面与校验信息里的名字：按顺序编号。 */
export const extraPartLabel = (index: number) => t('workshop.extra.label', {index: index + 1});
/** 新加部件按目录认出来的导出源：组件、部件块 id、工具部件的变体。认不出来的（部件不存在或是空部件）不导出，由 validateState 报错。 */
export function extraPartSources(catalog: WorkshopCatalog, state: Pick<WorkshopState, 'extraParts'>): GearPartExtraSource[] {
    return (state.extraParts ?? []).flatMap(extra => {
        const part = catalog.parts.find(row => row.key === extra.part);
        if (!part || part.empty) return [];
        const variant = catalog.variantTypes[part.component] && part.payloadType !== null ? part.payloadType : undefined;
        return [
            {
                id: extra.id,
                component: part.component,
                partId: part.id,
                ...(variant === undefined ? {} : {variant}),
                parent: extra.parent,
                ...(extra.localPosition ? {localPosition: extra.localPosition} : {}),
                ...(extra.localEulerAngles ? {localEulerAngles: extra.localEulerAngles} : {}),
                ...(extra.localScale ? {localScale: extra.localScale} : {})
            }
        ];
    });
}

function selectedParts(catalog: WorkshopCatalog, state: WorkshopState): WorkshopPart[] {
    return projectSlots(catalog, state)
        .map(slot => catalog.parts.find(part => part.key === state.parts[slot.key]))
        .filter((part): part is WorkshopPart => part !== undefined);
}

/** 一张原生表在这套装备上原来的那一块（作者没改时游戏用的值）：gear 包的组件号取模板的值、被选中的部件替换过的取部件，
 *  近战的动作组取原型字段。载不动这张表时是 undefined，界面就不列它。 */
export function weaponNativeOriginal(
    catalog: WorkshopCatalog,
    template: WorkshopTemplate,
    state: WorkshopState,
    table: WeaponNativeTable
): Record<string, unknown> | undefined {
    let reference: unknown;
    const archetype: unknown = template.archetype;
    if (table.onArchetype) return template.kind === table.onArchetype && isRecord(archetype) ? archetype : undefined;
    if (table.archetypeField !== undefined) reference = isRecord(archetype) ? archetype[table.archetypeField] : undefined;
    else {
        const part = selectedParts(catalog, state).find(row => row.component === table.component);
        const borrowed = table.component === undefined ? undefined : borrowedComponent(catalog, state, table.component);
        reference = borrowed ?? (part ? part.id : componentValues(template.gear).find(row => row.c === table.component)?.v);
    }
    return nativeTableRow(catalog, table, reference);
}

/** 一张原生表里被 `reference` 指向的那一行。手电表的引用是部件行，先经目录的 `flashlightSettings` 换成设置行。 */
function nativeTableRow(catalog: WorkshopCatalog, table: WeaponNativeTable, reference: unknown): Record<string, unknown> | undefined {
    const id = table.viaPartPrefab && typeof reference === 'number' ? catalog.flashlightSettings[String(reference)] : reference;
    const rows = (catalog.exportBlocks as Record<string, {Blocks: Record<string, unknown>[]} | undefined>)[table.kind]?.Blocks;
    return typeof id === 'number' ? rows?.find(row => row.persistentID === id) : undefined;
}

/** 结构错误的字段 → 校验文案的键：武器与消耗品共用，消耗品的底与数量有自己的一句话。 */
const structureFields: Record<string, string> = {
    equipmentType: 'equipmentType',
    templateId: 'templateMissing',
    name: 'name',
    blockId: 'blockId',
    parts: 'partsMissing',
    stats: 'statsMissing',
    mods: 'mods',
    partTransforms: 'partTransforms',
    flashlightMount: 'flashlightMount',
    extraParts: 'extraParts',
    modelAttachments: 'modelAttachments',
    wholeGun: 'wholeGun',
    meleeAnimationSet: 'meleeStyle',
    description: 'description',
    propertyProfiles: 'propertyProfiles',
    surfaces: 'surfaces'
};
function structureErrors(issues: z.ZodError['issues']): string[] {
    const errors: string[] = [];
    for (const issue of issues) {
        const field = String(issue.path[0]);
        if (field === 'nativeFlow') errors.push(nativeEquipmentFlowProblem());
        else if (issue.code === 'unrecognized_keys') errors.push(...issue.keys.map(key => t('workshop.validation.unknownField', {key})));
        else if (field === 'item') errors.push(t('workshop.consumable.baseMissing'));
        else if (field === 'amount') errors.push(t('workshop.consumable.amountInvalid'));
        else errors.push(t('workshop.validation.' + (structureFields[field] || 'object')));
    }
    return [...new Set(errors)];
}
/** 装备库里任何一条记录的校验：消耗品走自己的规则，其余是武器。 */
export function validateState(catalog: WorkshopCatalog, input: unknown) {
    if (isRecord(input) && (input.equipmentType === 'consumable' || 'item' in input)) {
        const structure = consumableProjectSchema.safeParse(input);
        if (!structure.success) return {valid: false, errors: structureErrors(structure.error.issues), warnings: [] as string[]};
        const {errors, warnings} = consumableProblems(catalog, structure.data);
        return {valid: errors.length === 0, errors, warnings};
    }
    const errors: string[] = [],
        warnings: string[] = [];
    const structure = workshopStateSchema.safeParse(input);
    if (!structure.success) return {valid: false, errors: structureErrors(structure.error.issues), warnings};
    const state = structure.data;
    const template = catalog.templates.find(item => item.id === state.templateId);
    if (!template) errors.push(t('workshop.validation.templateMissing'));
    // 分类必须与模板的原生用途相容：射击武器只能在 main/special 之间选栏位，原生工具/哨戒只能 tool，
    // 近战只能 melee。否则导出的 BaseItem 会与运行行为互相矛盾。
    else if (!equipmentTypeAllowed(template, state.equipmentType)) errors.push(t('workshop.validation.equipmentType'));
    else if (state.nativeFlow.id !== equipmentBehavior(template).behavior) errors.push(nativeEquipmentFlowProblem());
    // 导出的块 id 会顶掉同 id 的原版块（Archetype / Recoil / 装备表），所以保留号一律不认。
    if (catalog.reservedIds?.some(id => id === state.blockId)) errors.push(t('workshop.validation.reservedId'));
    {
        const slots = projectSlots(catalog, state);
        for (const key of Object.keys(state.parts)) if (!slots.some(slot => slot.key === key)) errors.push(t('workshop.validation.unknownSlot', {key}));
        for (const key of Object.keys(state.surfaces?.parts ?? {})) {
            const extra = extraSurfaceProblem(state, key);
            if (extra) errors.push(extra);
            else if (!slots.some(slot => slot.key === key)) errors.push(t('workshop.validation.unknownSlot', {key}));
        }
        for (const slot of slots) {
            const key = state.parts[slot.key];
            if (key === null) continue;
            const part = typeof key === 'string' && catalog.parts.find(part => part.key === key && part.component === slot.component);
            if (!part) errors.push(t('workshop.validation.invalidPart', {slot: slotLabel(slot)}));
            else if (!part.empty && !part.model) warnings.push(t('workshop.validation.previewMissing', {slot: slotLabel(slot), part: part.name}));
        }
        // No native or crash evidence that a gear without a visible part fails to load; it is only a reminder (to confirm in game).
        if (!selectedParts(catalog, state).some(part => !part.empty)) warnings.push(t('workshop.validation.nonEmptyPart'));
    }
    {
        // 部件姿态：形状（"槽位键 → 姿态对象"的一张表）由 workshopStateSchema 一处判定；语义在这里判。
        // 逐项走导出用的同一个入口（gearPartExportRowFromValue），所以"校验通过"就等于"这一行真的
        // 写得出来"：键必须是本工程的部件槽位、字段拼写/向量长度/上限都要能过，而且块 id 必须是
        // 模组认的规范十进制（文件名与对象键逐字相同，只有导出能判）。
        const table = state.partTransforms;
        if (table !== undefined && isRecord(table)) {
            if (Object.keys(table).length > gearPartMaximumParts) errors.push(t('workshop.validation.partTransformCount', {count: gearPartMaximumParts}));
            if (!isGearPartBlockId(state.blockId)) errors.push(t('workshop.validation.partTransformFileId'));
            for (const [key, value] of Object.entries(table)) {
                const slot = projectSlots(catalog, state).find(candidate => String(candidate.component) === key),
                    label = slot ? slotLabel(slot) : key;
                if (!slot) {
                    errors.push(t('workshop.validation.unknownPartTransformSlot', {key}));
                    continue;
                }
                const {issues} = gearPartExportRowFromValue(value, slot.component);
                for (const issue of new Set(issues.map(entry => entry.code)))
                    errors.push(t('workshop.validation.partTransformField', {slot: label, kind: t('workshop.validation.partTransformIssue.' + issue)}));
                try {
                    gearPartComponentName(slot.component);
                } catch {
                    errors.push(t('workshop.validation.partTransformField', {slot: label, kind: t('workshop.validation.partTransformIssue.component')}));
                }
                if (!state.parts[slot.key]) warnings.push(t('workshop.warning.partTransformEmptySlot', {slot: label}));
            }
        }
    }
    {
        // 手电光源挂点：挂点和光都属于手电配件，没有装它就没有东西可挂；整件隐藏它（显示开关关）会连光一起关掉，
        // 所以隐藏原版外壳要走自己的开关。两种组合都只是没有效果、游戏照常加载，所以只提醒。
        const mount = state.flashlightMount;
        if (mount) {
            const slot = projectSlots(catalog, state).find(candidate => candidate.component === flashlightPartComponent);
            const part = slot && catalog.parts.find(row => row.key === state.parts[slot.key]);
            if (!part || part.empty) warnings.push(t('workshop.validation.flashlightMountNoPart'));
            if (gearPartTransformFor(state, flashlightPartComponent)?.enabled === false) warnings.push(t('workshop.validation.flashlightMountHidden'));
            if (mount.hideShell && !(state.extraParts ?? []).length && !(state.modelAttachments ?? []).length)
                warnings.push(t('workshop.warning.flashlightShellEmpty'));
        }
    }
    {
        // 新加部件：任何类别的部件都能加，但必须真的是目录里一件有模型块的部件；父槽必须是本工程装着部件的槽，
        // 模组把它挂到那个部件的实例下，槽空着就没有东西可挂。
        const extras = state.extraParts ?? [],
            slots = projectSlots(catalog, state),
            ids = new Set<string>();
        if (extras.length > gearPartMaximumExtras) errors.push(t('workshop.validation.extraCount', {count: gearPartMaximumExtras}));
        if (extras.length && !isGearPartBlockId(state.blockId)) errors.push(t('workshop.validation.partTransformFileId'));
        for (const [index, extra] of extras.entries()) {
            const label = extraPartLabel(index),
                part = catalog.parts.find(row => row.key === extra.part);
            if (!gearPartExtraIdPattern.test(extra.id) || ids.has(extra.id)) errors.push(t('workshop.validation.extraId', {label}));
            ids.add(extra.id);
            if (!part || part.empty || part.available === false) errors.push(t('workshop.validation.extraPart', {label}));
            else if (!part.model) warnings.push(t('workshop.warning.extraPreviewMissing', {label, part: part.name}));
            if (extra.parent !== null) {
                const slot = slots.find(candidate => candidate.component === extra.parent);
                const holder = slot && catalog.parts.find(row => row.key === state.parts[slot.key]);
                if (!holder || holder.empty) errors.push(t('workshop.validation.extraParent', {label}));
            }
            for (const code of new Set(readGearPartExtraPose(extra, extra.id).issues.map(issue => issue.code)))
                errors.push(t('workshop.validation.extraPose', {label, kind: t('workshop.validation.partTransformIssue.' + code)}));
        }
    }
    {
        // 模型库附件可挂装备根或当前确实存在的原生部件。子路径只在游戏按作者给出的精确路径解析；网站不猜骨骼名。
        const slots = projectSlots(catalog, state),
            hosts = new Set([
                'BaseItem',
                ...slots.flatMap(slot => {
                    const part = catalog.parts.find(row => row.key === state.parts[slot.key]);
                    return part && !part.empty ? [gearPartComponentName(slot.component)] : [];
                })
            ]);
        for (const [index, attachment] of (state.modelAttachments ?? []).entries())
            if (!hosts.has(attachment.host.part)) errors.push(t('workshop.validation.modelHost', {index: index + 1}));
        // 顶替原版部件：模型挂在它顶替的那个部件上（整把枪挂在根上），一个部件只由一件模型顶替。
        const replaced = new Set<string>();
        for (const [index, attachment] of (state.modelAttachments ?? []).entries()) {
            const part = attachment.replaces;
            if (part === undefined) continue;
            if (!hosts.has(part) || attachment.host.part !== part || attachment.host.childPath.length)
                errors.push(t('workshop.validation.modelReplaces', {index: index + 1}));
            if (replaced.has(part)) errors.push(t('workshop.validation.modelReplacesTwice', {index: index + 1}));
            replaced.add(part);
        }
        const attachments = state.modelAttachments ?? [];
        for (const key of [
            ...wholeGunProblems(state.wholeGun, attachments, template?.kind === 'weapon'),
            ...gunPointProblems(state.partPoints, state.gunFollowers, attachments)
        ])
            errors.push(t(key));
        for (const side of ['left', 'right'] as const) {
            const anim = state.handShapes?.[side];
            if (anim !== undefined && !isGunHandShape(side, anim)) errors.push(t('workshop.validation.handShape'));
        }
        if (replaced.has('BaseItem') && attachments.length > (state.gunFollowers?.length ?? 0) + 1) warnings.push(t('workshop.wholeGun.othersHidden'));
        const muzzleHint = gunMuzzleHint(state.wholeGun, state.partPoints, attachments);
        if (muzzleHint) warnings.push(t(muzzleHint));
    }
    if (
        state.meleeAnimationSet !== undefined &&
        (template?.kind !== 'melee' || !meleeStyles(catalog).some(style => style.animationSet === state.meleeAnimationSet))
    )
        errors.push(t('workshop.validation.meleeStyle'));
    {
        const expected = template ? statsForTemplate(template) : {};
        for (const key of Object.keys(state.stats)) if (!Object.hasOwn(expected, key)) errors.push(t('workshop.validation.unknownStat', {key}));
        for (const field of statDefinitions().filter(field => Object.hasOwn(expected, field.key))) {
            const value = state.stats[field.key];
            const problem = statValueProblem(field, value);
            if (problem) errors.push(problem);
            else warnings.push(...statValueHints(field, value, state.stats));
        }
        if (
            state.stats.PiercingBullets === true &&
            typeof state.stats.PiercingDamageCountLimit === 'number' &&
            state.stats.PiercingDamageCountLimit > 5 &&
            (state.stats.PiercingBullets !== expected.PiercingBullets || state.stats.PiercingDamageCountLimit !== expected.PiercingDamageCountLimit)
        )
            warnings.push(t('workshop.warning.penetrationLimit'));
        if (state.stats.PiercingBullets === true && state.stats.Shotgun === true && template?.kind === 'sentry')
            warnings.push(t('workshop.warning.sentryShotgun'));
        if (typeof state.stats.SpecialCooldownTime === 'number' && state.stats.SpecialCooldownTime > 0 && state.stats.FireMode === 'Auto')
            warnings.push(t('workshop.warning.autoCharge'));
    }
    if (template) {
        const original = new Set(componentValues(template.gear).map(comp => comp.c));
        if (selectedParts(catalog, state).some((part: {component: number}) => !original.has(part.component))) warnings.push(t('workshop.warning.extraSlots'));
        // 作者改的原生表：装备此刻载得动那个引用（gear 包组件或近战原型字段）才写得出，值也逐条判。
        const components = new Set(original);
        for (const part of selectedParts(catalog, state)) components.add(part.component);
        const add = (checks: {errors: string[]; warnings: string[]}) => {
            errors.push(...checks.errors);
            warnings.push(...checks.warnings);
        };
        add(weaponNativeChecks(template, state, {components, archetype: isRecord(template.archetype) ? template.archetype : null}));
        let behavior: string | null = null;
        try {
            behavior = equipmentBehavior(template).key;
        } catch {
            behavior = null;
        }
        // 工具成对数值缺的一端按这件装备原版物品的值补上再比，与面板里的同一套判定。
        if (state.toolFields !== undefined) {
            if (behavior) add(weaponToolChecks(behavior, state.toolFields, template.baseItem.persistentID));
            else errors.push(t('workshop.validation.toolFields'));
        }
        add(fireNoiseChecks(state.fireNoise, hasFireNoise(template.kind, state.equipmentType)));
        add(thermalSightChecks(state.thermalSight, hasThermalSight(template.kind, state.equipmentType), state.parts.sight));
        // 逐项后坐力与借用只属于射击武器：哨戒、近战与工具没有后坐力表，也没有可借的枪声与握法。
        // 后坐力另一端没改时与这把枪原版引用的后坐力块比（`templateRecoil`）。
        if (state.recoil !== undefined && template.kind !== 'weapon') errors.push(t('workshop.validation.unknownField', {key: 'recoil'}));
        else add(weaponRecoilChecks(state.recoil, templateRecoil(catalog, template)));
        for (const {key} of borrowKinds)
            if (state.borrow?.[key] !== undefined && (template.kind !== 'weapon' || !borrowDonor(catalog, state, key)))
                errors.push(t('workshop.validation.borrow', {what: t(`workshop.borrow.${key}`)}));
    }
    {
        const checks = weaponProfileChecks(catalog, template, state.propertyProfiles);
        errors.push(...checks.errors);
        warnings.push(...checks.warnings);
    }
    if (!errors.length && template?.kind === 'weapon')
        try {
            customRecoil(catalog, template, state, effectiveStats(template, state.stats));
        } catch (error) {
            errors.push(errorMessage(error));
        }
    return {valid: errors.length === 0, errors, warnings};
}

function requireValid(catalog: WorkshopCatalog, state: EquipmentProject) {
    const result = validateState(catalog, state);
    if (!result.valid) throw new Error(result.errors.join('\n'));
    return result;
}

function setPath(object: Record<string, unknown>, path: string, value: unknown): void {
    const keys = path.split('.'),
        last = keys.pop();
    if (!last) throw Error('Invalid native stat path');
    let current = object;
    for (const key of keys) {
        const next = current[key];
        if (!isRecord(next)) throw Error('Invalid native stat path: ' + path);
        current = next;
    }
    current[last] = value;
}

/** 这把枪原版引用的后坐力块（模板原型的 RecoilDataID）；不是射击武器或引用不到就是 undefined。 */
export function templateRecoil(
    catalog: Pick<WorkshopCatalog, 'recoils'>,
    template: Pick<WorkshopTemplate, 'kind' | 'archetype'>
): WorkshopCatalog['recoils'][number] | undefined {
    const id = template.kind === 'weapon' ? template.archetype?.RecoilDataID : undefined;
    return typeof id === 'number' ? catalog.recoils.find(row => row.persistentID === id) : undefined;
}

function customRecoil(catalog: WorkshopCatalog, template: WorkshopTemplate, state: WorkshopState, stats: WorkshopState['stats']) {
    const keys = ['RecoilScale', 'RecoilHorizontalScale', 'RecoilVerticalScale', 'RecoilAimingScale', 'RecoilShakeScale'] as const;
    const multiplier = (key: (typeof keys)[number]) => {
        const value = stats[key];
        if (typeof value !== 'number') throw Error('Invalid recoil multiplier: ' + key);
        return value;
    };
    const fields = Object.entries(state.recoil ?? {});
    if (fields.length || keys.some(key => multiplier(key) !== 1)) {
        if (!template.archetype) throw Error(t('workshop.export.recoilMissing'));
        const original = catalog.recoils.find(block => block.persistentID === template.archetype?.RecoilDataID);
        if (!original) throw Error(t('workshop.export.recoilMissing'));
        const recoil = clone(original);
        recoil.persistentID = state.blockId;
        recoil.name = state.name + '_Recoil';
        recoil.internalEnabled = true;
        // 同一块复制上先写逐项改过的原生字段，再乘下面的倍率：一把枪只导出这一块。
        for (const [path, value] of fields) {
            if (weaponRecoilValue(recoil, path) === undefined) throw Error(t('workshop.export.recoilMissing'));
            setPath(recoil, path, value);
        }
        const scale = (object: Record<string, unknown>, key: string, factor: number) => {
            const current = object[key];
            if (typeof current !== 'number') throw Error(t('workshop.export.recoilMissing'));
            const next = current * factor;
            if (!Number.isFinite(next) || Math.abs(next) > nativeSingleMax) throw Error(t('workshop.export.recoilOverflow'));
            object[key] = next;
        };
        for (const key of ['Min', 'Max']) {
            scale(recoil.power, key, multiplier('RecoilScale'));
            scale(recoil.horizontalScale, key, multiplier('RecoilHorizontalScale'));
            scale(recoil.verticalScale, key, multiplier('RecoilVerticalScale'));
        }
        for (const key of ['recoilPosImpulseWeight', 'recoilPosShiftWeight', 'recoilRotImpulseWeight', 'concussionIntensity'])
            scale(recoil, key, multiplier('RecoilScale'));
        scale(recoil, 'recoilAimingWeight', multiplier('RecoilAimingScale'));
        scale(recoil, 'concussionIntensity', multiplier('RecoilShakeScale'));
        return recoil;
    }
    return null;
}
function nativeEnvelope<T extends {persistentID: number}>(blocks: T[]) {
    return {Headers: [], Blocks: blocks, LastPersistentID: Math.max(...blocks.map(block => block.persistentID))};
}

// SentryGunInstance 按开火模式选一个固定 native Archetype，绕过 GearCategory；导出与 ETC 哨戒
// 绑定必须共用这一处推导，否则配置会绑到导不出的 ID 上。
// 原版哨戒只有单发、自动、点射三种开火原型（没有半自动点射），哨戒的射击模式只列这三种。
const sentryArchetypes: Readonly<Record<string, number>> = {Semi: 10, Auto: 11, Burst: 12};
function sentryFireMode(template: WorkshopTemplate, stats: WorkshopState['stats']): number | undefined {
    if (stats.Shotgun === true) return 13;
    const mode = typeof stats.FireMode === 'string' ? sentryArchetypes[stats.FireMode] : undefined;
    if (mode !== undefined) return mode;
    const base = componentValues(template.gear).find(comp => comp.c === 1)?.v;
    // 旧作品里哨戒存的半自动点射没有原版原型：按模板自己的开火原型导出。
    if (typeof stats.FireMode === 'string') console.info('workshop-sentry-fire-mode-unsupported', {fireMode: stats.FireMode, exported: base});
    return base;
}
/** 一个选项字段在这件装备上能选的值：哨戒的射击模式只列原版哨戒有的；当前值总在列表里。 */
export function statOptions(field: StatDefinition, kind: WorkshopTemplate['kind'] | undefined, current: unknown): StatDefinition['options'] {
    if (kind !== 'sentry' || field.key !== 'FireMode') return field.options;
    return field.options?.filter(option => option.value in sentryArchetypes || option.value === current);
}

export function exportFiles(catalog: WorkshopCatalog, state: EquipmentProject): Record<string, string> {
    if (isConsumableProject(state)) {
        requireValid(catalog, state);
        // 物品表工程只导出自己的那一行：原版底整行复制成新编号，不写装备表与原型表。
        return {
            'DataBlocks/GameData_ItemDataBlock_bin.json': jsonFileText(nativeEnvelope([consumableItemBlock(catalog, state)])),
            'workshop-project.json': jsonFileText(state)
        };
    }
    // 这里只导出这件装备的原生片段；行为不在这里拦。工程带的行为由打包链按同一份导出闸门处理：
    // site/map-forge-plans.ts 的 compileForgeBehaviorPlans 对每个计划调 assertExportableGraphDocument
    // 并编译，导不出的节点在导出时逐条给出原因——地图包与武器包走的是同一条路。
    const validation = requireValid(catalog, state);
    const template = catalog.templates.find(item => item.id === state.templateId);
    if (!template) throw new Error(t('workshop.validation.templateMissing'));
    const classification = equipmentType(state);
    const behavior = equipmentBehavior(template);
    const stats = effectiveStats(template, state.stats);
    const offline = clone(template.gear),
        gear = JSON.parse(offline.GearJSON),
        category = clone(template.category);
    const archetype = template.archetype ? clone(template.archetype) : null;
    let recoil = null;
    const selected = selectedParts(catalog, state);
    const partComponents = new Set(templateSlots(catalog, template).map(slot => slot.component));
    let components = componentValues(offline).filter(comp => !partComponents.has(comp.c));
    const setComponent = (c: number, v: number) => {
        if (v === 0) {
            components = components.filter(component => component.c !== c);
            return;
        }
        const component = components.find(component => component.c === c);
        if (component) component.v = v;
        else components.push({c, v});
    };
    category.persistentID = state.blockId;
    category.name = `${state.name}_Category`;
    category.internalEnabled = true;
    setComponent(2, state.blockId);
    // 借用：引用指到那把原版枪的同一行；握法连同装备类别里的手臂姿态与第三人称动作一起换。
    const borrowedComponents = new Set<number>();
    for (const {key, component} of borrowKinds) {
        const donor = borrowDonor(catalog, state, key);
        const value = donor && componentValues(donor.gear).find(row => row.c === component)?.v;
        if (!donor || value === undefined) continue;
        setComponent(component, value);
        borrowedComponents.add(component);
        if (key === 'grip') {
            category.FPSArmPoseName = donor.category.FPSArmPoseName;
            category.ThirdPersonFullbodyMovement = donor.category.ThirdPersonFullbodyMovement;
        }
    }
    if (archetype) {
        for (const field of statDefinitions()) if (!field.stateOnly && Object.hasOwn(stats, field.key)) setPath(archetype, field.key, stats[field.key]);
        archetype.internalEnabled = true;
        if (template.kind === 'melee') {
            // 近战的数值只在 MeleeArchetype 里：新块用工程的 id，GearCategory 指过去；握法与 BaseItem 保持原生。
            archetype.persistentID = state.blockId;
            archetype.name = `${state.name}_MeleeArchetype`;
            category.MeleeArchetype = state.blockId;
            // 挥击方式换的是动作组与它原版搭配的声音组，两个引用一起写，出手节奏和声音不会对不上。
            const style = meleeStyles(catalog).find(item => item.animationSet === state.meleeAnimationSet);
            if (style) {
                archetype.MeleeAnimationSet = style.animationSet;
                archetype.MeleeSFXSet = style.sfxSet;
            }
        } else if (template.kind === 'sentry') {
            // ForgeWeapon selects this work's row when the deployed instance initializes its firing/detection.
            const mode = sentryFireMode(template, stats);
            if (mode === undefined) throw new Error(t('workshop.validation.statsMissing'));
            archetype.persistentID = state.blockId;
            archetype.name = `${state.name}_SentryArchetype`;
            setComponent(1, mode);
        } else {
            archetype.persistentID = state.blockId;
            archetype.name = `${state.name}_Archetype`;
            for (const field of ARCHETYPE_FIELDS) setPath(category, field, state.blockId);
            if (typeof archetype.FireMode !== 'string') throw new Error(t('workshop.validation.statsMissing'));
            setComponent(1, FIRE_MODES.indexOf(archetype.FireMode));
            const shotgun = state.stats.Shotgun;
            // BaseItem 跟工程分类走：main↔special 改栏位时子弹/霰弹 Item 必须换成该栏位的那一个，
            // 否则 GearCategory 与 archetype 会指向不同栏位的武器。原生工具/哨戒不经过这里。
            const baseItem = catalog.items.find(
                (item: {inventorySlot: string | null; FirstPersonPrefabs: string[]}) =>
                    item.inventorySlot === classification.inventorySlot &&
                    item.FirstPersonPrefabs.some((path: string) => path.endsWith(`/${shotgun ? 'ShotgunWeapon' : 'BulletWeapon'}FirstPerson.prefab`))
            );
            if (!baseItem) throw new Error(t('workshop.export.baseItemMissing'));
            category.BaseItem = baseItem.persistentID;
            setComponent(3, baseItem.persistentID);
        }
    }
    const editedNative = weaponNativeEdits(state);
    if (template.kind === 'weapon') {
        if (!archetype) throw new Error(t('workshop.validation.statsMissing'));
        recoil = customRecoil(catalog, template, state, stats);
        if (recoil) archetype.RecoilDataID = state.blockId;
    }
    /** 作者改过的原生表：复制模板引用的那一块成新块，只写真正改动过的 path，再把新块 id 写回装备
     *  持有它的那一处（gear 组件号或近战原型的字段）。原版块本身不动，值与原块相同的条目不写，
     *  所以没改过的表不进包。手电行由部件 prefab 持有：组件号不改，新行 id 由包里的 ForgeWeapon 文档
     *  写回这把武器自己的手电部件。返回要写出的块，由下面的 files 一并落成表文件。 */
    const rewrittenComponents = new Set<number>();
    const nativeTableBlocks: {kind: string; block: {persistentID: number}}[] = [];
    /** 作者写的 LocalizedText 文字：每件装备一条自己的 Text 行（编号同作品编号），字段指向它。 */
    const authoredTexts: string[] = [];
    const writeEditedNativeTables = () => {
        const prototypeFields = archetype as Record<string, unknown> | null;
        for (const {table, values} of editedNative) {
            const referenceId =
                table.archetypeField !== undefined ? prototypeFields?.[table.archetypeField] : components.find(component => component.c === table.component)?.v;
            const original = table.onArchetype ? prototypeFields : nativeTableRow(catalog, table, referenceId);
            if (!original) throw new Error(t('workshop.export.nativeTableMissing', {table: weaponNativeTableLabel(table)}));
            const block = table.onArchetype ? original : clone(original);
            let changed = false;
            for (const field of table.fields) {
                const value = values[field.path];
                if (value === undefined) continue;
                const path = (table.pathPrefix ? table.pathPrefix + '.' : '') + field.path;
                const current = weaponNativePathValue(block, path);
                if (weaponNativeValuesEqual(current, value)) continue;
                if (field.textBlock) {
                    if (typeof value !== 'string' || !value) continue;
                    authoredTexts.push(value);
                    setPath(block, path, state.blockId);
                    changed = true;
                    continue;
                }
                setPath(block, path, value);
                if (field.frames && typeof value === 'number') {
                    const pair = weaponNativeSecondsOf(path, value);
                    setPath(block, pair.path, pair.seconds);
                }
                const rightHand = table.block === 'MeleeAnimationSet' ? weaponNativeRightHandOf(path) : undefined;
                if (rightHand !== undefined) {
                    setPath(block, rightHand, value);
                    if (field.frames && typeof value === 'number') {
                        const pair = weaponNativeSecondsOf(rightHand, value);
                        setPath(block, pair.path, pair.seconds);
                    }
                }
                changed = true;
            }
            if (!changed) continue;
            if (table.onArchetype) continue;
            block.persistentID = state.blockId;
            block.name = `${state.name}_${table.kind}`;
            block.internalEnabled = true;
            if (table.archetypeField !== undefined && prototypeFields) prototypeFields[table.archetypeField] = state.blockId;
            else if (table.component !== undefined && !table.viaPartPrefab) {
                setComponent(table.component, state.blockId);
                rewrittenComponents.add(table.component);
            }
            // Item 的引用有两处：gear 包组件 3 与 GearCategory.BaseItem，一起指到新块。
            if (table.kind === 'Item') category.BaseItem = state.blockId;
            nativeTableBlocks.push({kind: table.kind, block: block as {persistentID: number}});
        }
    };
    for (const part of selected) {
        setComponent(part.component, part.id);
        const variant = catalog.variantTypes[part.component];
        if (variant) {
            if (part.payloadType === null) throw new Error(t('workshop.export.unknownVariant', {variant: ''}));
            const value = variant.values[part.payloadType];
            if (value === undefined) throw new Error(t('workshop.export.unknownVariant', {variant: part.payloadType}));
            setComponent(variant.component, value);
        }
    }
    // 部件选好之后再复制原生表：瞄具的引用就是这个循环刚写下的组件 21。
    writeEditedNativeTables();
    const omittedDecorations = [];
    if (components.length > COMPONENT_KEYS.length) {
        // GearPacket has exactly a–t. Dropping decorative references leaves room for functional parts.
        for (const type of PRESENTATION_COMPONENTS) {
            if (components.length <= COMPONENT_KEYS.length) break;
            // 作者改过的表靠这个组件挂着新块，不能为了腾位置把它丢掉。
            if (rewrittenComponents.has(type) || borrowedComponents.has(type)) continue;
            if (!components.some(comp => comp.c === type)) continue;
            omittedDecorations.push(type);
            components = components.filter(comp => comp.c !== type);
        }
    }
    if (components.length > COMPONENT_KEYS.length) throw new Error(t('workshop.export.componentLimit'));
    components.sort((a, b) => a.c - b.c);
    // Native packets count the Length member itself (every checked-in template uses entries + 1).
    gear.Packet.Comps = {Length: components.length + 1, ...Object.fromEntries(components.map((comp, index) => [COMPONENT_KEYS[index], comp]))};
    gear.Name = state.name;
    gear.Packet.publicName = {data: state.name};
    offline.GearJSON = JSON.stringify(gear);
    offline.name = state.name;
    offline.persistentID = state.blockId;
    offline.internalEnabled = true;
    // 选装备界面的说明：LocalizedText 写成行内文本（Id 为 0）。游戏的本地化服务启动时才建 Text 表，晚到的 Text 行
    // 查不到会显示 Unknown ID；原版工具与哨戒的类别名也是行内文本。原型有 Description 的写原型（近战的数值块没有）。
    if (state.description) {
        category.Description = state.description;
        if (archetype && template.kind !== 'melee') archetype.Description = state.description;
    }
    const files: Record<string, string> = {
        'DataBlocks/GameData_PlayerOfflineGearDataBlock_bin.json': jsonFileText(nativeEnvelope([offline])),
        'DataBlocks/GameData_GearCategoryDataBlock_bin.json': jsonFileText(nativeEnvelope([category])),
        'Gear.json': jsonFileText(gear),
        'workshop-project.json': jsonFileText(state)
    };
    if (archetype)
        files[`DataBlocks/GameData_${template.kind === 'melee' ? 'Melee' : ''}ArchetypeDataBlock_bin.json`] = jsonFileText(nativeEnvelope([archetype]));
    if (recoil) files['DataBlocks/GameData_RecoilDataBlock_bin.json'] = jsonFileText(nativeEnvelope([recoil]));
    for (const {kind, block} of nativeTableBlocks) files[`DataBlocks/GameData_${kind}DataBlock_bin.json`] = jsonFileText(nativeEnvelope([block]));
    if (authoredTexts.length)
        files['DataBlocks/GameData_TextDataBlock_bin.json'] = jsonFileText(
            nativeEnvelope([
                {
                    persistentID: state.blockId,
                    name: `${state.name}_Text`,
                    internalEnabled: true,
                    SkipLocalization: true,
                    MachineTranslation: false,
                    English: authoredTexts[0],
                    Description: '',
                    CharacterMetaData: 0
                }
            ])
        );
    const warnings = [...validation.warnings];

    if (omittedDecorations.length) {
        const names: Record<number, string> = {6: 'muzzle', 7: 'casing', 8: 'pattern', 9: 'color', 10: 'decalA', 11: 'decalB'};
        const items = omittedDecorations.map(type => t(`workshop.export.decoration.${names[type]}`)).join(t('workshop.export.listSeparator'));
        warnings.push(t('workshop.export.omittedDecorations', {items}));
    }
    const partData: Record<string, WorkshopNativeBlock> = {};
    for (const part of selected) {
        const block = catalog.partBlocks?.[part.component]?.find(block => block.persistentID === part.id);
        if (block) partData[part.key] = block;
    }
    files['weapon-data.json'] = jsonFileText({
        source: catalog.source,
        templateId: template.id,
        equipment: {type: classification.key, inventorySlot: classification.inventorySlot, behavior: behavior.behavior},
        name: state.name,
        stats: state.stats,
        archetype,
        category,
        parts: selected,
        nativePartData: partData,
        references: {
            item: catalog.items.find(item => item.persistentID === category.BaseItem),
            itemFPS: template.itemFPS,
            recoil:
                recoil ??
                (archetype && template.kind !== 'melee' ? (catalog.recoils?.find(block => block.persistentID === archetype.RecoilDataID) ?? null) : null)
        },
        warnings
    });
    const reference = 'https://github.com/GTFO-Modding/GTDO/blob/main/guides/creating-custom-weapons.md';
    files['README.txt'] =
        t('workshop.readme.title', {name: state.name}) +
        '\n\n' +
        t('workshop.equipment.exportSummary', {type: t(`workshop.equipment.${classification.key}`), behavior: t(`workshop.behavior.${behavior.behavior}`)}) +
        '\n\n' +
        t('workshop.readme.native', {version: catalog.source?.version || 'R8', commit: catalog.source?.commit || ''}) +
        '\n' +
        t('workshop.readme.id', {id: state.blockId}) +
        '\n\n' +
        t('workshop.readme.merge') +
        '\n' +
        t('workshop.readme.load') +
        '\n' +
        t('workshop.readme.files') +
        '\n\n' +
        t('workshop.readme.testing') +
        '\n' +
        (warnings.length ? '\n' + t('workshop.readme.notes') + '\n' + warnings.map(warning => `- ${warning}`).join('\n') + '\n' : '') +
        '\n' +
        t('workshop.readme.reference', {url: reference}) +
        '\n';
    return files;
}
