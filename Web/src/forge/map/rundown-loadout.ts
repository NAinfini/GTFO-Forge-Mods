import {t as authoringText} from '../../shared/i18n/i18n.ts';
// Rundown 文档保存模式、Workshop 引用与原版装备 ID；导出从当前部件目录核对身份。
// 原版基础装备表在 merge 下保持不动（新工程显式写入这个模式）；作者显式选择
// replace 时才按本文件的池准备策略文件。策略文件只锁定随包文件摘要（不绑定游戏程序集与插件 DLL），
// 游戏侧读者在 ForgeWeapon 的 GearLoadoutSession 中。
// 这里不复制任何校验或编码：分量表读法、packet 编码、策略文件规范字节与 SHA-256 都来自
// site/forge/loadout-policy.ts，原版工具身份来自模板的 baseItem；数量下限由本文件拥有。
import {
    encodeLoadoutPacket,
    readLoadoutPacketComponents,
    readLoadoutPolicy,
    sha256Hex,
    writeLoadoutPolicy,
    type LoadoutContentPins,
    type LoadoutSlot
} from '../loadout-policy.ts';
import {assertForgeJson, isRecord, errorMessage} from '../json.ts';
import {
    equipmentBehavior,
    equipmentType,
    exportFiles,
    isConsumableProject,
    type EquipmentProject,
    type WorkshopCatalog,
    type WorkshopState
} from '../equipment/workshop-data.ts';
import {officialGearCatalog, resolveOfficialGear} from './rundown-official-equipment.ts';
import {t} from '../../shared/i18n/i18n.ts';

/** 装备池模式。新工程写入 merge；replace 是作者在 Rundown 设置里的显式开关。 */
export type RundownLoadoutMode = 'merge' | 'replace';
export interface RundownLoadout {
    mode: RundownLoadoutMode;
    officialGear?: number[];
}

const loadoutSlots: readonly LoadoutSlot[] = ['GearStandard', 'GearSpecial', 'GearClass'];
/** 原版 4 工具的身份：按模板 baseItem 推出来的行为键，
 *  不是名字、不是 blockId。这里的键就是 `equipmentBehavior(template).key`。 */
const vanillaToolBehaviorKeys: readonly string[] = Object.freeze(['sentry', 'mine', 'cfoam', 'tracker']);
/** 装备计数界面的空栏位提醒阈值，不是导出下限。原生成员声明不证明空栏位会使大厅或出生失败。 */
export const loadoutMinimums: Readonly<Record<LoadoutSlot, number>> = Object.freeze({
    GearStandard: 1,
    GearSpecial: 1,
    GearClass: 1
});

// 当前原版目录中的哨戒枪、地雷、C-foam 与生物追踪器；这里只给新作品预选，可逐件移除。
export function createRundownLoadout(): RundownLoadout {
    return {mode: 'merge'};
}

/** 文档必须显式保存模式；只认 'merge'/'replace'，不补字段、不猜测。 */
export function rundownLoadoutMode(rundown: unknown): RundownLoadoutMode {
    if (!isRecord(rundown)) throw Error(t('authoringMessages.englisherrors.loadoutInvalid'));
    const value = rundown.loadout;
    if (value === undefined) throw Error(t('authoringMessages.englisherrors.loadoutMissing'));
    if (!isRecord(value)) throw Error(t('authoringMessages.englisherrors.loadoutInvalid'));
    const keys = Object.keys(value);
    if (keys.some(key => key !== 'mode' && key !== 'officialGear')) throw Error(t('authoringMessages.englisherrors.loadoutInvalid'));
    if (
        value.officialGear !== undefined &&
        (!Array.isArray(value.officialGear) ||
            value.officialGear.some(id => !Number.isSafeInteger(id) || id <= 0) ||
            new Set(value.officialGear).size !== value.officialGear.length)
    )
        throw Error(t('map.weaponPage.invalidOfficialSelection'));
    if (value.mode !== 'merge' && value.mode !== 'replace') throw Error(t('authoringMessages.englisherrors.loadoutInvalid'));
    return value.mode;
}

/** 未调整过的作品预选四种原版工具；首次增删后保存完整选择，显式空数组就是全部移除。 */
export function rundownOfficialGear(rundown: {loadout: RundownLoadout}, catalog: WorkshopCatalog): number[] {
    rundownLoadoutMode(rundown);
    return [...(rundown.loadout.officialGear ?? vanillaTools(catalog).map(tool => tool.offlineGearId))];
}

/** 游戏中实际保留的原版装备。merge 不写限制策略，编辑器保存的替换选择不能删掉原版主副武器；
 *  replace 才使用作者选择（未调整时仍预选四工具，显式空数组仍为空）。 */
export function rundownEffectiveOfficialGear(rundown: {loadout: RundownLoadout}, catalog: WorkshopCatalog): number[] {
    return rundownLoadoutMode(rundown) === 'merge' ? officialGearCatalog(catalog).map(gear => gear.id) : rundownOfficialGear(rundown, catalog);
}

function labelOf(state: Pick<WorkshopState, 'name'>): string {
    return typeof state?.name === 'string' && state.name.trim() ? state.name : authoringText('authoringMessages.rundownLoadout.unnamed_equipment_f2942b', {});
}
/** 一个装备工程落在哪个装备槽：分类是工程字段，栏位由它决定；缺分类一律报错，不回退模板原生栏位。 */
export function equipmentSlot(state: Pick<WorkshopState, 'name' | 'equipmentType'>): LoadoutSlot {
    let slot: unknown = null;
    try {
        slot = equipmentType(state).inventorySlot;
    } catch (error) {
        throw Error(
            authoringText('authoringMessages.rundownLoadout.equipment_cannot_be_assigned_to_0ebb82', {
                value1: labelOf(state),
                value2: errorMessage(error)
            })
        );
    }
    if (!slot || !loadoutSlots.includes(slot as LoadoutSlot))
        throw Error(
            authoringText('authoringMessages.rundownLoadout.equipment_has_category_which_has_91e22f', {
                value1: labelOf(state),
                value2: String(state?.equipmentType)
            })
        );
    return slot as LoadoutSlot;
}
/** 原版 4 工具在部件目录里的身份：行为键 + 它的 offlineGearId（模板 id 就是原版装备块 id）。 */
function vanillaTools(catalog: WorkshopCatalog): readonly {key: string; offlineGearId: number}[] {
    return vanillaToolBehaviorKeys.map(key => {
        const template = catalog?.templates?.find(row => {
            try {
                return equipmentBehavior(row).key === key;
            } catch {
                return false;
            }
        });
        if (!template || !Number.isSafeInteger(template.id) || template.id <= 0)
            throw Error(authoringText('authoringMessages.rundownLoadout.the_current_part_catalog_has_86381b', {value1: key}));
        return {key, offlineGearId: template.id as number};
    });
}
function offlineGearComponents(catalog: WorkshopCatalog, offlineGearId: number): readonly {c: number; v: number}[] {
    // 分量槽只有 16 位：策略文件必须与包里那份装备块逐位相同，所以超出 16 位的原版块在这里就拒绝，
    // 而不是被截断成另一个值后写进策略。
    if (offlineGearId > 0xffff) throw Error(authoringText('authoringMessages.rundownLoadout.vanilla_equipment_id_exceeds_the_5f5f11', {value1: offlineGearId}));
    const block = catalog?.exportBlocks?.PlayerOfflineGear?.Blocks?.find((row: {persistentID: number}) => row?.persistentID === offlineGearId);
    if (!block) throw Error(authoringText('authoringMessages.rundownLoadout.vanilla_equipment_id_is_missing_914482', {value1: offlineGearId}));
    const gear: unknown = JSON.parse(block.GearJSON),
        packet = isRecord(gear) && isRecord(gear.Packet) ? gear.Packet : null;
    return readLoadoutPacketComponents(packet?.Comps);
}
/** 装备工程导出后的 packet 分量：直接读 `exportFiles` 写出的装备块，与包内 DataBlock 同源，
 *  不在这里第二次拼包，否则策略里的摘要会与包里真正生效的装备分叉。 */
function stateComponents(catalog: WorkshopCatalog, state: WorkshopState): readonly {c: number; v: number}[] {
    const files = exportFiles(catalog, state);
    const offline = files['DataBlocks/GameData_PlayerOfflineGearDataBlock_bin.json'];
    if (typeof offline !== 'string') throw Error(authoringText('authoringMessages.rundownLoadout.equipment_did_not_export_a_a3cbd6', {value1: labelOf(state)}));
    const exported: unknown = JSON.parse(offline),
        blocks = isRecord(exported) && Array.isArray(exported.Blocks) ? exported.Blocks : [];
    const block = blocks.find(row => isRecord(row) && row.persistentID === state.blockId);
    if (!isRecord(block)) throw Error(authoringText('authoringMessages.rundownLoadout.equipment_exported_an_id_that_62384f', {value1: labelOf(state)}));
    if (typeof block.GearJSON !== 'string') throw Error(t('authoringMessages.englisherrors.equipmentExportMissing'));
    const gear: unknown = JSON.parse(block.GearJSON),
        packet = isRecord(gear) && isRecord(gear.Packet) ? gear.Packet : null;
    return readLoadoutPacketComponents(packet?.Comps);
}
// 导出装备的 packet 没有作者安装现场的装饰位来源，所以 mod 位（Firemode/Skin/装饰/部件）按
// "未改动"写出；分量必须与包内装备块逐位相等，不能猜一个装饰位再改变身份摘要。
const unmodifiedPacketMod = {
    Firemode: false,
    Skin: false,
    Pattern: false,
    DecalA: false,
    DecalB: false,
    PlatformPerkA: false,
    PlatformPerkB: false,
    PlatformPerkC: false,
    Front: false,
    Receiver: false,
    Stock: false,
    Sight: false,
    Flashlight: false
} as const;

/** 进三列装备池的工程。消耗品是一行原版物品，不占游戏的三个装备栏；近战走 GearMelee，
 *  装备池策略（这里与 mod 的 GearLoadoutFilter）只管主武器 / 特殊武器 / 工具三栏。两者都照常进包，
 *  只是不计数、也不会让替换模式的栏位失效。 */
const policedColumn = (state: EquipmentProject): state is WorkshopState => !isConsumableProject(state) && state.equipmentType !== 'melee';

/** 界面与导出共用计数；官方装备与自创装备按同一栏位计算。 */
export function slotCounts(
    catalog: WorkshopCatalog,
    states: readonly EquipmentProject[],
    officialGear: readonly number[] = vanillaTools(catalog).map(tool => tool.offlineGearId)
): Record<LoadoutSlot, number> {
    const counts: Record<LoadoutSlot, number> = {GearStandard: 0, GearSpecial: 0, GearClass: 0};
    const seen = new Set<number>();
    for (const state of states) {
        const offlineGearId = state?.blockId;
        if (!Number.isSafeInteger(offlineGearId) || offlineGearId <= 0)
            throw Error(authoringText('authoringMessages.rundownLoadout.equipment_has_no_valid_id_5ad859', {value1: labelOf(state)}));
        if (isConsumableProject(state)) continue;
        if (seen.has(offlineGearId))
            throw Error(authoringText('authoringMessages.rundownLoadout.two_projects_use_equipment_id_2d9f8c', {value1: offlineGearId}));
        seen.add(offlineGearId);
        if (policedColumn(state)) counts[equipmentSlot(state)]++;
    }
    for (const gear of resolveOfficialGear(catalog, officialGear)) {
        if (seen.has(gear.id)) throw Error(t('map.weaponPage.officialIdConflict', {name: gear.name}));
        if (gear.slot !== 'GearMelee') counts[gear.slot]++;
        seen.add(gear.id);
    }
    return counts;
}

/** 只写选中的装备；原版装备沿用真实身份，工具没有固定保留项。 */
export function loadoutPool(
    catalog: WorkshopCatalog,
    states: readonly EquipmentProject[],
    officialGear: readonly number[] = vanillaTools(catalog).map(tool => tool.offlineGearId)
): Record<LoadoutSlot, number[]> {
    assertForgeJson(states, 'loadoutPool');
    const pool: Record<LoadoutSlot, number[]> = {GearStandard: [], GearSpecial: [], GearClass: []};
    for (const state of states) {
        const offlineGearId = state?.blockId;
        if (!Number.isSafeInteger(offlineGearId) || offlineGearId <= 0)
            throw Error(authoringText('authoringMessages.rundownLoadout.equipment_has_no_valid_id_5ad859', {value1: labelOf(state)}));
        if (policedColumn(state)) pool[equipmentSlot(state)].push(offlineGearId);
    }
    slotCounts(catalog, states, officialGear);
    for (const gear of resolveOfficialGear(catalog, officialGear)) if (gear.slot !== 'GearMelee') pool[gear.slot].push(gear.id);
    for (const slot of loadoutSlots) pool[slot] = [...new Set(pool[slot])].sort((a, b) => a - b);
    return pool;
}

interface LoadoutIssue {
    code: string;
    level: 'error' | 'warning';
    slot: LoadoutSlot | null;
    message: string;
}

/** 两种模式都核对选中身份；替换模式的空栏位只作提醒。 */
export function loadoutIssues(
    catalog: WorkshopCatalog | null,
    states: readonly EquipmentProject[],
    mode: RundownLoadoutMode,
    officialGear?: readonly number[]
): LoadoutIssue[] {
    if (!catalog)
        return mode === 'merge' && !states.length && !officialGear?.length
            ? []
            : [{code: 'loadout.catalog-missing', level: 'error', slot: null, message: t('map.weaponPage.loadFailed')}];
    let counts: Record<LoadoutSlot, number>;
    try {
        counts = slotCounts(catalog, states, officialGear);
    } catch (error) {
        return [{code: 'loadout.pool-invalid', level: 'error', slot: null, message: errorMessage(error)}];
    }
    const issues: LoadoutIssue[] = [];
    if (mode !== 'replace') return issues;
    for (const slot of loadoutSlots) {
        const count = counts[slot];
        if (!count) {
            issues.push({
                code: `loadout.${slot}.empty`,
                level: 'warning',
                slot,
                message: t('map.weaponPage.emptySlot', {
                    slot: t('map.weaponPage.slot.' + {GearStandard: 'main', GearSpecial: 'special', GearClass: 'tool'}[slot])
                })
            });
        }
    }
    return issues;
}

/** 导出只拒绝无法核对的装备身份；空栏位提示与界面使用同一份检查。 */
export function assertLoadoutExportable(
    catalog: WorkshopCatalog | null,
    states: readonly EquipmentProject[],
    mode: RundownLoadoutMode,
    officialGear?: readonly number[]
): void {
    const issues = loadoutIssues(catalog, states, mode, officialGear).filter(issue => issue.level === 'error');
    if (issues.length) throw Error(issues.map(issue => issue.message).join('\n'));
}

/** 策略文件里每个槽位的条目：装备块 id 与它这次导出真正写出的 packet 摘要。 */
type LoadoutSlotPins = Record<LoadoutSlot, readonly {offlineGearId: number; packetSha256: string}[]>;

/** 纯函数：可用装备池与每件装备的 packet 摘要。只读目录与装备工程，不拼文件、不校验策略，所以界面、
 *  导出报告和包内策略文件可以核对同一份"池里每一件在包里的摘要"。摘要走唯一的 async SHA-256，
 *  网站里没有第二份摘要实现。 */
export async function loadoutPolicySlots(
    catalog: WorkshopCatalog,
    states: readonly EquipmentProject[],
    officialGear?: readonly number[]
): Promise<LoadoutSlotPins> {
    const pool = loadoutPool(catalog, states, officialGear);
    const exported = new Map<number, readonly {c: number; v: number}[]>();
    for (const state of states) if (policedColumn(state)) exported.set(state.blockId, stateComponents(catalog, state));
    const slots = {} as Record<LoadoutSlot, {offlineGearId: number; packetSha256: string}[]>;
    for (const slot of loadoutSlots) {
        slots[slot] = await Promise.all(
            pool[slot].map(async offlineGearId => {
                // 池里的装备块必须来自本次导出的装备工程，或来自原版装备表；两者都没有就是池被污染。
                const components = exported.get(offlineGearId) ?? offlineGearComponents(catalog, offlineGearId);
                const packet = encodeLoadoutPacket({slot, components: [...components], mod: {...unmodifiedPacketMod}});
                return {offlineGearId, packetSha256: await sha256Hex(packet)};
            })
        );
    }
    return slots;
}

/** 校验策略文件所需的随包文件摘要声明。 */
function requireContentPins(pins: LoadoutContentPins): LoadoutContentPins {
    assertForgeJson(pins, 'loadoutContentPins');
    if (pins.sources === undefined)
        throw Error(
            t('authoringMessages.englisherrors.loadoutVerificationMissing', {part: t('authoringMessages.englisherrors.loadoutCheck.equipmentContent')}),
            {cause: Error('Incomplete loadout content pins: sources')}
        );
    return pins;
}

/** 包内 loadout 策略文件的规范字节。`slots` 来自 loadoutPolicySlots，`pins` 锁定随包文件摘要。 */
export async function writeRundownLoadoutPolicy(projectId: string, rundownId: number, slots: LoadoutSlotPins, pins: LoadoutContentPins): Promise<Uint8Array> {
    const complete = requireContentPins(pins);
    const bytes = writeLoadoutPolicy({
        format: 'gtfo-forge-loadout',
        projectId,
        rundownId,
        sources: complete.sources,
        slots
    });
    // 规范字节由唯一的策略写入方产出，再按读取方自读一次：包里那份文件的拼写与消费方完全一致，
    // 差异在这里就暴露，而不是留到游戏侧拒收。
    if (new TextDecoder().decode(bytes) !== JSON.stringify(readLoadoutPolicy(bytes)) + '\n')
        throw Error(t('authoringMessages.englisherrors.loadoutExportMismatch'));
    return bytes;
}
