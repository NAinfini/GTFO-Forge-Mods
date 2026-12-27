import {t as authoringText} from '../../shared/i18n/i18n.ts';
/**
 * 作者做的敌人变体落成原生数据块（数据层）。
 *
 * 原版自己就用同一个 `Enemy` 块的 `ModelDatas[0]` 体型成员做变体：Striker_Child 0.55–0.7、
 * Birther 2.2、Birther_Boss 3.3、MegaMother 6、Tank 1.8、Tank_Boss 1.4（HeadScale 0.6）。
 * 所以「特别特别小的母体」不需要新模组，也不需要第二套敌人系统：来源变体块 + 作者改过的体型
 * = 一个新的 `Enemy` 块。
 *
 * 生命、移动、行为数值在 `Enemy` 块引用的三个关联块里（`BalancingDataId` / `MovementDataId` /
 * `BehaviorDataId`）。作者改过其中某一类字段时，那一块整块复制成变体自己的一份，写上改动，
 * `Enemy` 块对应的 `*DataId` 改成指向它；没改过的关联块保持原版编号，和原版敌人共用。
 *
 * 新块进 `project.native.blocks`，id 是 `generated:<类型>:<draft.id>`；导出时
 * `nativeStructuralBindings` 按作者身份给它们分配新的 persistentID，`EnemyPopulation.RoleDatas[].Enemy`
 * 与 `Enemy.BalancingDataId` 一类 `$ref` 由 `encodeNativeFields` 改写成那个 id。原版块不在工程里，
 * 所以不会被改到：迷你母体和普通母体各自一块，可以同时刷。
 *
 * 感知（`DetectionDataId`）和脚步声（`SFXDataId`）同理：改过才复制。
 *
 * 草稿行为图不属于这一块的原生字段：行为挂在变体本身（合同 §4.1），「放进关卡」时写在那一块 Enemy 的
 * `behaviors` 上随块进工程，导出时按 `enemy-type` 挂到这一块拿到的编号。剩下写不进游戏的内容（命中权重、
 * 游戏里还解析不到肢体的部位）由 `enemyExportGaps` 逐项列出，由「放进关卡」告诉作者；变体块自己的原生字段
 * 仍然只在 `fields` 里。
 *
 * 外观与部位数值不走 `forge/enemies/*.forge` 的旧分节形状：它们按合同 §3.3 落成**块字段**——块 id 与
 * 字段 path 就是 `catalog/authoring/object-fields.json` 里 host=enemy 的那一套。这个文件只做草稿 → 块值的映射，
 * 写文件的形状在 `map/map-forge-plans.ts` 的 `enemyAppearanceDocument`（`{schemaVersion, enemies:[{
 * enemyType, blocks }]}`），游戏侧由 `Mods/ForgeEngine/Enemy/Profile/EnemyBlockReader.cs` 读。外观只有 EEC 一套字段：
 * 换部位模型写 `ModelRef`、换材质与材质数值写 `Material`、摆放写 `Bone`、发光与过渡时间写 `Glow`；
 * 部位数值（含单次伤害上限、能否打爆、打爆后倍率）与背击倍率也各有 path。只有命中权重写不进游戏，
 * 由 `enemyExportGaps` 报给作者。
 */
import {mergeEnemyForgeBlocks} from './enemy-forge-fields.ts';
import {effectiveEnemyRegions, enemyAppearanceCompatibilityIssues} from './enemy-material-compatibility.ts';
import {CUSTOMIZATION_ID} from './enemy-authoring-fields.ts';
import {
    ENEMY_LIMB_REGIONS,
    ENEMY_LOOK_TARGETS,
    ENEMY_PART_IDS,
    ENEMY_PULSE_MODES,
    ENEMY_TUMOR_PARTS,
    enemyAttachmentsOnRemoved,
    enemyGoneParts,
    enemyLookOf,
    enemyPartIds,
    enemyBodyLooks,
    isEditable,
    withEnemyLook,
    partType,
    partValue,
    type EnemyAppearance,
    type EnemyAppearancePart,
    type EnemyAppearanceRegion,
    type EnemyDraft,
    type EnemyLook,
    type EnemyLookTarget,
    type EnemyPartId,
    type EnemyPartValue,
    type EnemyPlacementTarget,
    type ProfilePrototype
} from './enemy-editor-model.ts';
import type {ResourceTransform} from '../resource-contracts.ts';
import type {JsonValue} from '../contracts.ts';
import {nativeEnemyLimbs, nativeLimbAddress, nativeLimbValue} from './enemy-native-limbs.ts';
import type {NativeDataBlock} from '../map/map-native-types.ts';
import type {NativeBlock} from '../map/map-types.ts';
import {enemySourceStamp} from './enemy-source.ts';
import {enemySoundExport} from './enemy-sounds.ts';
import {enemyActionExport} from './enemy-actions.ts';
import {spawnRequirementsSchema, type SpawnRequirements} from '../spawn-space.ts';
import {compileModelAttachments, type CompiledModelContent, type NativeModelBindingResolver} from '../model-assembly.ts';
import {isRecord} from '../json.ts';
import {enemyHostFrame, enemyRigs} from './enemy-host-frame.ts';

/** 作者 Enemy 块 id 前缀；`nativeStructuralBindings` 去掉前缀后用余下的作者身份分配 persistentID。 */
export const AUTHORED_ENEMY_BLOCK_PREFIX = 'generated:Enemy:';

/** 草稿字段前缀 → 关联块的原生类型与 `Enemy` 块上指向它的字段。 */
export const ENEMY_LINKED_BLOCKS = Object.freeze({
    balancing: {type: 'EnemyBalancing', field: 'BalancingDataId'},
    movement: {type: 'EnemyMovement', field: 'MovementDataId'},
    behavior: {type: 'EnemyBehavior', field: 'BehaviorDataId'},
    detection: {type: 'EnemyDetection', field: 'DetectionDataId'},
    sfx: {type: 'EnemySFX', field: 'SFXDataId'}
} as const);
export type EnemyLinkedKind = keyof typeof ENEMY_LINKED_BLOCKS;
const linkedKinds = Object.keys(ENEMY_LINKED_BLOCKS) as EnemyLinkedKind[];

/** `project.native.blocks` 的一项；数字 id 由导出分配，这里不写 `persistentID`。 */
export interface AuthoredNativeBlock {
    id: string;
    type: string;
    sourceId: number;
    fields: NativeBlock;
    behaviors?: import('../behavior-library.ts').BehaviorLibrary;
    profile?: EnemyProfileExport;
    models?: CompiledModelContent;
    audio?: import('../custom-sound.ts').CustomSound[];
    animations?: import('../custom-animation.ts').CustomAnimation[];
    enemySource?: import('../map/map-types.ts').EnemySourceStamp;
    spawnRequirements?: SpawnRequirements;
}
export interface AuthoredEnemyBlock extends AuthoredNativeBlock {
    type: 'Enemy';
    enemySource: import('../map/map-types.ts').EnemySourceStamp;
    /** Author requirements only; not measured room clearance or navigation evidence. */
    spawnRequirements?: SpawnRequirements;
    behaviors?: import('../behavior-library.ts').BehaviorLibrary;
    profile?: EnemyProfileExport;
}

export interface AuthoredEnemyVariant {
    /** 变体的 Enemy 块；刷怪配置写 `{$ref:'block', id: enemy.id}`。 */
    enemy: AuthoredEnemyBlock;
    /** Enemy 块在前，随后是作者改过的关联块。 */
    blocks: AuthoredNativeBlock[];
    blockId: string;
}

export interface AuthoredEnemyVariantOptions {
    draft: EnemyDraft;
    prototype: ProfilePrototype;
    /** 原版快照里的来源 Enemy 块（`data.Enemy.Blocks` 里 `draft.sourceVariant` 指的那一块）。 */
    enemyBlock: NativeDataBlock;
    /** 来源 Enemy 块引用的关联块，按 `editedLinkedKinds(draft)` 给齐。 */
    linkedBlocks?: Partial<Record<EnemyLinkedKind, NativeDataBlock>>;
    modelBindingResolver?: NativeModelBindingResolver;
}

const isObject = (value: JsonValue | undefined): value is NativeBlock => isRecord(value);
const isContainer = (value: JsonValue | undefined): value is NativeBlock | JsonValue[] => isObject(value) || Array.isArray(value);
const keyOf = (segment: string): string | number => (/^\d+$/.test(segment) ? Number(segment) : segment);
const kindOf = (parameterId: string): 'enemyData' | EnemyLinkedKind | null => {
    const prefix = parameterId.slice(0, parameterId.indexOf('.'));
    if (prefix === 'enemyData') return prefix;
    return linkedKinds.find(kind => kind === prefix) ?? null;
};

/** 草稿改过哪几类关联块：放进关卡时只需要读这几块原版数据。改过背击倍率也要复制平衡块（写背击开关）。 */
export function editedLinkedKinds(draft: EnemyDraft): EnemyLinkedKind[] {
    const kinds = new Set(Object.keys(draft.values).map(kindOf));
    if (backDamageOverride(draft) !== undefined) kinds.add('balancing');
    // 换声音要写这一块的字段，所以这只敌人要有自己的一份，别的敌人不跟着变。
    if (draft.sounds) kinds.add('sfx');
    return linkedKinds.filter(kind => kinds.has(kind));
}
const backDamageOverride = (draft: EnemyDraft): number | undefined => {
    const value = draft.combatOverrides?.backDamageMultiplier;
    return typeof value === 'number' ? value : undefined;
};

/** A local Map closure namespaces every child/helper block below its root work id. */
export function authoredEnemyOwnsBlock(draftId: string, block: Pick<AuthoredNativeBlock, 'id' | 'type'>): boolean {
    const root = `generated:${block.type}:${draftId}`;
    return block.id === root || block.id.startsWith(root + ':');
}

/** 草稿里写不进游戏的一项：哪个部位的哪些值。只有命中权重属于这一项——它只喂伤害计算器，游戏里没有装它的成员。 */
type EnemyExportGap = {part: EnemyPartId; fields: EnemyPartValue[]};

/** ForgeEnemy 按骨骼与 EggSack 解析得到的部位；核心与两侧附肢（肉球 / 克拉肯类）在游戏里还解析不到肢体。 */
const GAME_PARTS: readonly EnemyPartId[] = ['head', 'neck', 'torso', 'leftArm', 'rightArm', 'leftLeg', 'rightLeg', ...ENEMY_TUMOR_PARTS];
/** 敌人没有单独列出的人形部位跟躯干走（Tank、Mother 的「整个装甲身体」）。颈部不跟：只有部位表列出颈部的模型（夜魔侦察）游戏里才有颈部肢体，
 *  替没有颈部的模型写一条颈部规则，游戏里只会报「部位不存在」。 */
const FOLLOWER_PARTS: readonly EnemyPartId[] = ['head', 'torso', 'leftArm', 'rightArm', 'leftLeg', 'rightLeg'];

/** 一个部位要写进游戏的值，只含作者改过的项；0 的单次伤害上限表示「不限制」，游戏里去不掉原版自带的上限。 */
function partGapFields(part: EnemyPartId, values: Partial<Record<EnemyPartValue, unknown>>): EnemyPartValue[] {
    const fields = Object.keys(values) as EnemyPartValue[];
    if (!GAME_PARTS.includes(part)) return fields;
    return fields.filter(field => field === 'weight' || (field === 'maxDamage' && values.maxDamage === 0));
}

export function enemyExportGaps(draft: EnemyDraft): EnemyExportGap[] {
    const gaps: EnemyExportGap[] = [];
    for (const part of ENEMY_PART_IDS) {
        const fields = partGapFields(part, draft.partOverrides?.[part] ?? {});
        if (fields.length) gaps.push({part, fields});
    }
    return gaps;
}

/** ForgeEnemy 读的一条部位规则；键名与字段表 `forge.eec.Model.Limb` 的 path 一致。 */
interface EnemyLimbExport {
    part: string;
    health?: number;
    type?: 'normal' | 'weakspot' | 'armor';
    weakspotMultiplier?: number;
    armorMultiplier?: number;
    breakable?: boolean;
    destroyedMultiplier?: number;
    maxDamage?: number;
    removed?: boolean;
}

/**
 * 部位覆写 → 游戏的 `limbs`。弱点、护甲、受伤倍率任一改过就写最终类型和该类型用的原生倍率（普通部位没有倍率）；
 * 编辑器的「破坏后受伤倍率」在游戏里是 `destroyedMultiplier`。敌人没有单独列出的人形部位（`FOLLOWER_PARTS`）
 * 沿用躯干的规则，游戏按骨骼找到的每块肢体都落在作者看到的某个部位上。命中权重只属于伤害计算器，不导出。
 */
function enemyLimbExport(
    draft: EnemyDraft,
    prototype: ProfilePrototype,
    partIds: readonly EnemyPartId[] = enemyPartIds(prototype.id)
): EnemyLimbExport[] | undefined {
    const rows: EnemyLimbExport[] = [];
    const covered = FOLLOWER_PARTS.filter(part => !partIds.includes(part) && !draft.partOverrides?.[part]);
    for (const part of ENEMY_PART_IDS) {
        const values = draft.partOverrides?.[part];
        if (!values || !GAME_PARTS.includes(part)) continue;
        const row: EnemyLimbExport = {part};
        if (values.health !== undefined) row.health = values.health;
        if (values.weakspot !== undefined || values.armored !== undefined || values.damageMultiplier !== undefined) {
            const type = partType({weakspot: partValue(draft, prototype, part, 'weakspot'), armored: partValue(draft, prototype, part, 'armored')});
            const multiplier = partValue(draft, prototype, part, 'damageMultiplier');
            row.type = type === 'armored' ? 'armor' : type;
            if (type === 'weakspot') row.weakspotMultiplier = multiplier;
            if (type === 'armored') row.armorMultiplier = multiplier;
        }
        if (values.armorMultiplier !== undefined) row.destroyedMultiplier = values.armorMultiplier;
        if (values.breakable !== undefined) row.breakable = values.breakable;
        if (values.maxDamage !== undefined && values.maxDamage > 0) row.maxDamage = values.maxDamage;
        if (Object.keys(row).length === 1) continue;
        rows.push(row);
        if (part === 'torso') for (const follower of covered) rows.push({...row, part: follower});
    }
    return rows.length ? rows : undefined;
}

/** `forge/enemies/*.forge` 里一个敌人除 `enemyType` 外的全部内容：一个块 id → 按字段 path 展开的值。
 *  形状名沿用导出侧的类型名（`map/map-types.ts` 的 `profile` 字段引用它），内容是合同 §3.3 的 `blocks`。 */
export interface EnemyProfileExport {
    blocks: Record<string, JsonValue>;
    sounds?: Record<string, string | number>;
    actions?: Record<string, string | {enemy: number; clip: string}>;
}

/** 块 id；与字段表逐字一致，字段表改了这里也要改（测试会拦）。 */
const LIMB_BLOCK = 'forge.eec.Model.Limb';
const GLOW_BLOCK = 'forge.eec.Model.Glow';
const BONE_BLOCK = 'forge.eec.Model.Bone';
const MATERIAL_BLOCK = 'forge.eec.Model.Material';
const MODEL_REF_BLOCK = 'forge.eec.Model.ModelRef';
const LOOKS_BLOCK = 'forge.enemyAppearance';
const COMBAT_BLOCK = 'forge.enemyCombat';

/** 部位类型 → 字段表的 LimbType：带自定义倍率的弱点/护甲用 EEC 的 `*Custom` 两值，原版枚举里没有它们。 */
function limbExportType(row: EnemyLimbExport, multiplier: number | undefined): string | undefined {
    if (row.type === 'weakspot') return multiplier === undefined ? 'Weakspot' : 'WeakspotCustom';
    if (row.type === 'armor') return multiplier === undefined ? 'Armor' : 'ArmorCustom';
    if (row.type === 'normal') return 'Normal';
    return undefined;
}

/**
 * 草稿 → `forge/enemies/*.forge` 的块字段。只写字段表里真的有 path 的东西：部位数值（含耐久三项）落
 * `forge.eec.Model.Limb`，发光默认色与过渡时间落 `forge.eec.Model.Glow`，骨头挂件与摆放落 `forge.eec.Model.Bone`
 * 的 `Prefabs` / `Bones`，换部位模型落 `forge.eec.Model.ModelRef`，换材质与材质数值落
 * `forge.eec.Model.Material`，部位着色与发光落 `forge.enemyAppearance`，背击倍率落 `forge.enemyCombat`。
 * `ownModel` 是来源 Enemy 块的模型资源路径：换部位和换材质的基准是「本体模型」，导出要按它算出游戏的
 * 二选一写法。没有改任何一项时返回 undefined，包里就不放这个文件。
 */
export function enemyForgeBlocks(draft: EnemyDraft, prototype: ProfilePrototype, ownModel: string): EnemyProfileExport | undefined {
    const blocks: Record<string, JsonValue> = {};
    const removed = new Set<string>(draft.removedParts ?? []);
    // 删掉的部位只写「删除」：它的其它规则（耐久、倍率）没有对象可作用，不再导出。
    const limbs = (enemyLimbExport(draft, prototype) ?? []).filter(row => !removed.has(row.part));
    for (const part of draft.removedParts ?? []) limbs.push({part, removed: true});
    if (draft.nativeLimbOverrides !== undefined)
        for (const limb of nativeEnemyLimbs(draft, prototype)) {
            const own = draft.nativeLimbOverrides?.[String(limb.id)];
            if (!own) continue;
            const value = nativeLimbValue(draft, limb);
            limbs.push({
                part: nativeLimbAddress(limb.id),
                type: value.type,
                ...(own.multiplier === undefined ? {} : value.type === 'weakspot' ? {weakspotMultiplier: own.multiplier} : {armorMultiplier: own.multiplier})
            });
        }
    if (limbs?.length) {
        blocks[LIMB_BLOCK] = {
            Limbs: limbs.map(row => {
                const multiplier = row.weakspotMultiplier ?? row.armorMultiplier;
                const entry: Record<string, JsonValue> = {LimbName: row.part};
                const type = limbExportType(row, multiplier);
                if (type !== undefined) entry.LimbType = type;
                if (multiplier !== undefined) entry.CustomMulti = multiplier;
                if (row.health !== undefined) entry.Health = row.health;
                if (row.maxDamage !== undefined) entry.MaxDamage = row.maxDamage;
                if (row.breakable !== undefined) entry.Breakable = row.breakable;
                if (row.removed) entry.Removed = true;
                if (row.destroyedMultiplier !== undefined) entry.DestroyedMultiplier = row.destroyedMultiplier;
                return entry;
            })
        };
    }
    const appearance = draft.appearance;
    const glow: Record<string, JsonValue> = {};
    if (appearance?.glowColor?.length) {
        glow.DefaultColor = [...appearance.glowColor];
        if (appearance.glowTransition !== undefined) glow.Transition = appearance.glowTransition;
    }
    // 脉冲的状态写成模组认的名字列表；五个都选就是 `All`。颜色的不透明度固定 1。
    if (appearance?.pulses?.length)
        glow.PulseEffects = appearance.pulses.map(pulse => {
            const entry: Record<string, JsonValue> = {
                GlowColor: [...pulse.color, 1],
                GlowRawPattern: pulse.pattern,
                Duration: pulse.duration,
                Target:
                    pulse.modes.length === ENEMY_PULSE_MODES().length
                        ? 'All'
                        : ENEMY_PULSE_MODES()
                              .filter(mode => pulse.modes.includes(mode))
                              .join(',')
            };
            if (pulse.alwaysPulse) entry.AlwaysPulse = true;
            if (pulse.keepOnDead) entry.KeepOnDead = true;
            if (pulse.randomizeTime) entry.RandomizeTime = true;
            return entry;
        });
    if (Object.keys(glow).length) blocks[GLOW_BLOCK] = glow;
    if (appearance)
        Object.assign(
            blocks,
            enemyLookBlocks(
                appearance,
                ownModel,
                enemyPartIds(prototype.id),
                Object.hasOwn(draft.values ?? {}, CUSTOMIZATION_ID) ? draft.values[CUSTOMIZATION_ID] : draft.baseValues?.[CUSTOMIZATION_ID]
            )
        );
    // 背击：倍率 1 就是关掉加成，2 是原版本来的加成，都不需要模组再缩放一次；其余值才写这一项。
    const back = backDamageOverride(draft);
    if (back !== undefined && back !== 1 && back !== 2) blocks[COMBAT_BLOCK] = {BackDamageMultiplier: back};
    mergeEnemyForgeBlocks(blocks, draft.forgeFields);
    return Object.keys(blocks).length ? {blocks} : undefined;
}

/** 取反并把 `-0` 归零：`-0` 过不了 JSON 往返。 */
const mirrored = (value: number): number => (value === 0 ? 0 : -value);
/**
 * 预览帧 → Unity 模型局部。预览读的 glTF 与房间一样是 x 镜像的右手系（`map/room-pose.ts`）：位置取反 x，
 * 四元数的 y、z 取反（镜像下旋转轴取反 x、转角反号），缩放不变。
 */
function previewToUnityTransform(value: ResourceTransform): ResourceTransform {
    const [x, y, z] = value.position,
        [qx, qy, qz, qw] = value.rotation;
    return {position: [mirrored(x), y, z], rotation: [qx, mirrored(qy), mirrored(qz), qw], scale: [...value.scale]};
}

const DEGREES = 180 / Math.PI;
/** 去掉浮点噪声（`89.99999999`）并把 `-0` 归零：导出的是作者能读的角度。 */
const tidy = (value: number): number => {
    const rounded = Math.round(value * 1e6) / 1e6;
    return rounded === 0 ? 0 : rounded;
};
/**
 * Unity 四元数 → `RotationOffset` 的 Unity 欧拉角（度）。Unity 的欧拉角先绕 z、再绕 x、最后绕 y，
 * 即 q = qy·qx·qz；ForgeEnemy 的 `EnemyPlacementTransform.FromEuler` 按同一顺序拼回四元数。
 * 这里按 YXZ 分解旋转矩阵（与 three.js `Euler.setFromRotationMatrix` 的 `'YXZ'` 分支同式）；x 到 ±90° 时 z 记 0。
 */
export function unityEulerDegrees([x, y, z, w]: readonly number[]): [number, number, number] {
    const m11 = 1 - 2 * (y * y + z * z),
        m13 = 2 * (x * z + y * w);
    const m21 = 2 * (x * y + z * w),
        m22 = 1 - 2 * (x * x + z * z),
        m23 = 2 * (y * z - x * w);
    const m31 = 2 * (x * z - y * w),
        m33 = 1 - 2 * (x * x + y * y);
    const pitch = Math.asin(-Math.min(1, Math.max(-1, m23)));
    const [yaw, roll] = Math.abs(m23) < 0.9999999 ? [Math.atan2(m13, m33), Math.atan2(m21, m22)] : [Math.atan2(-m31, m11), 0];
    return [tidy(pitch * DEGREES), tidy(yaw * DEGREES), tidy(roll * DEGREES)];
}

/**
 * 每个对象（整只、六个肢体、肿瘤）自己的着色与发光，一个对象一条：`Target` 是对象名（`full` 或部位名），`Color` 是着色，
 * `Glow` / `GlowBrightness` 是固定的发光颜色与亮度倍数（颜色都是 sRGB，与网页预览同一份，游戏端 ForgeVisual `SurfaceLook` 进游戏时转一次线性），`Invisible` 为 true 是隐形（不画身体、影子照投、照常受击，原版影子怪的画法），false 是显式显示；删掉与被挂件顶替的部位不在这里写，游戏端按 `Limbs.Removed` 与 `replaces` 让它不画、无影子、不受击；没写的项目由游戏侧按「部位沿用整只，整只没写就是原样」解释。
 * 数据形状与着色走哪条路无关：部位着色是改肉质着色器的透射色，还是换成表面着色器，要等游戏内对比的结果，
 * 对比之前导出只带这份数据，不假定游戏里已经生效。
 */
function enemyLooksBlock(looks: readonly EnemyLook[], partIds: readonly string[]): Record<string, JsonValue> {
    const order = (look: EnemyLook) => ENEMY_LOOK_TARGETS.indexOf(look.target);
    // 躯干是唯一身体部位时它就是整只身体（预览同一份）：游戏里 `torso` 只指躯干那一段骨头，`core` 才是除肿瘤外的整只身体。
    const rows = enemyBodyLooks(looks, partIds),
        targets = new Set<string>();
    // 游戏读档时同一个对象出现两条就拒收整份文件（`Looks` names target twice），草稿校验看的是换名之前的对象名。
    for (const look of rows) {
        if (targets.has(look.target)) throw Error('looks names ' + look.target + ' twice');
        targets.add(look.target);
    }
    return {
        Looks: rows
            .sort((a, b) => order(a) - order(b))
            .map(look => ({
                Target: look.target,
                ...(look.tint ? {Color: look.tint.map(tidy)} : {}),
                ...(look.glow ? {Glow: look.glow.color.map(tidy), GlowBrightness: tidy(look.glow.brightness)} : {}),
                ...(look.invisible !== undefined ? {Invisible: look.invisible} : {})
            }))
    };
}

/**
 * 草稿外观 → EEC 的部件、材质、骨骼块。草稿里 `full` 是底模、六个部位是覆盖；游戏里 `full` 不能和部位同列，
 * 所以按每个部位最终用的模型展开：六个部位都回到本体模型就不写，六个都是同一个别的模型就写 `full`，
 * 否则只写和本体模型不同的部位。换部位模型是 `ModelRefs` 里 `Type` 为区域名的一项，换材质是 `MaterialSets`
 * 里 `From` 为区域名、`To` 为模型的一项。材质在游戏里是拼好部位之后按区域覆盖的，没写材质的区域保留该区域
 * 模型自己的材质，所以材质的基准是每个区域最终用的部位模型，而不是本体。每个对象的着色与发光单独成
 * `forge.enemyAppearance` 一块（见 `enemyLooksBlock`）。摆放是 `Bones` 里 `Bone` 为部位名的一项，换算到 Unity 模型局部，
 * 旋转写成 Unity 欧拉角，缩放按相对值乘上原来的。
 */
function enemyLookBlocks(appearance: EnemyAppearance, ownModel: string, partIds: readonly string[], customization?: unknown): Record<string, JsonValue> {
    const issues = enemyAppearanceCompatibilityIssues(appearance, customization);
    if (issues.length) throw Error(issues.join('; '));
    const blocks: Record<string, JsonValue> = {};
    const own = ENEMY_LIMB_REGIONS.map(() => ownModel),
        partModels = effectiveEnemyRegions(appearance.parts, own);
    const parts = eitherOr(partModels, own),
        materials = eitherOr(effectiveEnemyRegions(appearance.materials, partModels), partModels);
    if (parts) blocks[MODEL_REF_BLOCK] = {ModelRefs: parts.map(entry => ({Type: entry.region, CreateFromPath: entry.model}))};
    const sets: Record<string, JsonValue>[] = (materials ?? []).map(entry => ({From: entry.region, To: entry.model}));
    // 材质浮点属性写在 `full` 那一项上：模组把它们写到每一个带这个属性的材质上。
    const fullSet = () => {
        let full = sets.find(set => set.From === 'full');
        if (!full) sets.push((full = {From: 'full'}));
        return full;
    };
    if (appearance.materialFloats?.length) fullSet().FloatProperties = appearance.materialFloats.map(entry => ({Name: entry.name, Value: entry.value}));
    if (sets.length) blocks[MATERIAL_BLOCK] = {MaterialSets: sets};
    const placement = Object.entries(appearance.placement ?? {}).filter((entry): entry is [EnemyPlacementTarget, ResourceTransform] => !!entry[1]);
    const bones = placement.map(([target, local]) => {
        const unity = previewToUnityTransform(local);
        return {
            Bone: target,
            Offset: [...unity.position],
            RotationOffset: unityEulerDegrees(unity.rotation),
            Scale: [...unity.scale],
            UsingRelativeScale: true
        };
    });
    if (bones.length) blocks[BONE_BLOCK] = {Bones: bones};
    if (appearance.looks?.length) blocks[LOOKS_BLOCK] = enemyLooksBlock(appearance.looks, partIds);
    return blocks;
}

/**
 * 隐形只管画不画：隐形的原版部位与挂件照常受击（原版影子敌人也是只剩影子照常挨打）。只有删除与顶替让部位不受击，
 * 所以只有这只敌人的部位全被删除或顶替、又没有任何挂件时才打不中，导出拒绝 `enemy-hit-none`。
 */
export function enemyHitNone(parts: readonly string[], gone: readonly string[], attachments: number): boolean {
    return attachments === 0 && parts.length > 0 && parts.every(part => gone.includes(part));
}

/** 游戏的二选一写法：与基准全同不写；六个区域同一模型写 `full`；否则只写与基准不同的区域。 */
function eitherOr(models: readonly string[], baseline: readonly string[]): EnemyAppearancePart[] | undefined {
    if (models.every((model, index) => model === baseline[index])) return undefined;
    if (models.every(model => model === models[0])) return [{region: 'full' as EnemyAppearanceRegion, model: models[0]}];
    return ENEMY_LIMB_REGIONS.flatMap((region, index) =>
        models[index] === baseline[index] ? [] : ([{region, model: models[index]}] as EnemyAppearancePart[])
    );
}

/** 字段 id 的后半段是原生路径（`ModelDatas[0].SizeRange`、`Health.HealthMax`），逐段写回原块结构。 */
function setNativePath(target: NativeBlock, path: string, value: JsonValue, parameterId: string, source: string): void {
    const segments = path.match(/[^.[\]]+/g) || [];
    if (!segments.length) throw Error(authoringText('authoringMessages.enemyNativeBlocks.enemy_export_field_path_is_cccb12', {value1: parameterId}));
    let node: NativeBlock | JsonValue[] = target;
    for (const segment of segments.slice(0, -1)) {
        const key = keyOf(segment),
            child: JsonValue | undefined = Array.isArray(node) ? (typeof key === 'number' ? node[key] : undefined) : node[String(key)];
        if (!isContainer(child)) throw Error(authoringText('authoringMessages.enemyNativeBlocks.enemy_export_field_path_does_8a5e8b', {value1: parameterId}));
        node = child;
    }
    const final = segments.at(-1);
    if (final === undefined) throw Error(authoringText('authoringMessages.enemyNativeBlocks.enemy_export_field_path_is_cccb12', {value1: parameterId}));
    const key = keyOf(final);
    if (!Object.hasOwn(node, key))
        throw Error(authoringText('authoringMessages.enemyNativeBlocks.enemy_export_source_has_no_71abaf', {value1: source, value2: parameterId}));
    if (Array.isArray(node)) {
        if (typeof key !== 'number')
            throw Error(authoringText('authoringMessages.enemyNativeBlocks.enemy_export_array_field_path_2814e1', {value1: parameterId}));
        node[key] = structuredClone(value);
    } else node[String(key)] = structuredClone(value);
}

/** 复制一块原版块作为作者块的字段：去掉编号，名字换成变体名。 */
function copiedFields(block: NativeDataBlock, name: string): NativeBlock {
    const {persistentID: _persistentID, ...fields} = structuredClone(block);
    fields.name = name;
    return fields;
}

/** 草稿 + 原型 + 来源原版块 → 可放进工程的新 Enemy 块与改过的关联块。原版块不会被修改。 */
export function enemyNativeExportIssues(enemyBlock: NativeDataBlock): string[] {
    const arenas = Array.isArray(enemyBlock.ArenaDimensions) ? enemyBlock.ArenaDimensions : [];
    return arenas.length
        ? [
              authoringText('authoringMessages.enemyNativeBlocks.arenaUnsupported', {
                  enemy: String(enemyBlock.name ?? enemyBlock.persistentID),
                  arenas: arenas.join(', ')
              })
          ]
        : [];
}

export async function authoredEnemyVariant({
    draft,
    prototype,
    enemyBlock,
    linkedBlocks = {},
    modelBindingResolver
}: AuthoredEnemyVariantOptions): Promise<AuthoredEnemyVariant> {
    const exportIssues = enemyNativeExportIssues(enemyBlock);
    if (exportIssues.length) throw Error(exportIssues.join('; '));
    const sourceId = Number(enemyBlock?.persistentID);
    if (!Number.isInteger(sourceId) || sourceId <= 0)
        throw Error(authoringText('authoringMessages.enemyNativeBlocks.enemy_export_the_source_enemy_4da7db', {}));
    if (!Array.isArray(enemyBlock.ModelDatas) || !isObject(enemyBlock.ModelDatas[0]))
        throw Error(authoringText('authoringMessages.enemyNativeBlocks.enemy_export_the_source_enemy_e89903', {}));
    if (draft.prototypeId !== prototype.id)
        throw Error(
            authoringText('authoringMessages.enemyNativeBlocks.enemy_export_the_draft_belongs_d77d81', {value1: draft.prototypeId, value2: prototype.id})
        );
    if (draft.sourceVariant && Number(draft.sourceVariant.enemyIdText) !== sourceId) {
        throw Error(
            authoringText('authoringMessages.enemyNativeBlocks.enemy_export_the_draft_uses_db46b5', {value1: draft.sourceVariant.enemyIdText, value2: sourceId})
        );
    }
    const blockId = AUTHORED_ENEMY_BLOCK_PREFIX + draft.id;
    const enemy: AuthoredEnemyBlock = {
        id: blockId,
        type: 'Enemy',
        sourceId,
        fields: copiedFields(enemyBlock, draft.name),
        enemySource: await enemySourceStamp(draft)
    };
    if (draft.spawnRequirements) enemy.spawnRequirements = spawnRequirementsSchema.parse(draft.spawnRequirements);
    if (draft.behaviors?.references.length) enemy.behaviors = structuredClone(draft.behaviors);
    const linked = new Map<EnemyLinkedKind, AuthoredNativeBlock>();
    for (const kind of editedLinkedKinds(draft)) {
        const {type, field} = ENEMY_LINKED_BLOCKS[kind],
            source = linkedBlocks[kind],
            linkedId = Number(enemyBlock[field]);
        // 关联块必须是来源 Enemy 块此刻真正引用的那一块，否则改动会落到别的敌人的数值上。
        if (!source || Number(source.persistentID) !== linkedId)
            throw Error(
                authoringText('authoringMessages.enemyNativeBlocks.enemy_export_referenced_by_enemy_ed92de', {value1: sourceId, value2: type, value3: linkedId})
            );
        const id = `generated:${type}:${draft.id}`;
        linked.set(kind, {id, type, sourceId: linkedId, fields: copiedFields(source, draft.name)});
        enemy.fields[field] = {$ref: 'block', id};
    }
    // 原版部位缩放里有 0 和 0.1 这类值（Striker_Berserk 的 HeadScale/NeckScale 全是 0）：没有编辑就原样带走，
    // 不当倍率相乘，也不当成错误。只有作者改过的字段才写回。
    for (const parameterId of Object.keys(draft.values).sort()) {
        const parameter = prototype.parameters.find(entry => entry.id === parameterId);
        if (!parameter)
            throw Error(authoringText('authoringMessages.enemyNativeBlocks.enemy_export_field_does_not_ae20ac', {value1: parameterId, value2: prototype.id}));
        if (!isEditable(parameter))
            throw Error(authoringText('authoringMessages.enemyNativeBlocks.enemy_export_field_is_read_39ce12', {value1: parameterId, value2: parameter.state}));
        const kind = kindOf(parameterId),
            path = parameterId.slice(parameterId.indexOf('.') + 1);
        if (kind === 'enemyData') setNativePath(enemy.fields, path, draft.values[parameterId], parameterId, 'Enemy');
        else if (kind) {
            const target = linked.get(kind);
            if (!target)
                throw Error(
                    authoringText('authoringMessages.enemyNativeBlocks.enemy_export_authored_data_is_7a409e', {value1: ENEMY_LINKED_BLOCKS[kind].type})
                );
            setNativePath(target.fields, path, draft.values[parameterId], parameterId, ENEMY_LINKED_BLOCKS[kind].type);
        } else throw Error(authoringText('authoringMessages.enemyNativeBlocks.enemy_export_field_does_not_aab7c5', {value1: parameterId}));
    }
    // 攻击前摇原版分「瞄准本机」和「瞄准别人」两个字段，对作者是同一个事件。
    const windUp = draft.values['sfx.SFX_ID_attackWindUp'];
    if (windUp !== undefined) {
        const sfx = linked.get('sfx');
        if (sfx) sfx.fields.SFX_ID_attackWindUp_NotLocalTarget = windUp;
    }
    // 背击：原版只有「允许背击加成」开关，倍率 1 就是关掉它；其余倍率打开开关，不是原版 ×2 时再由 ForgeEnemy 缩放。
    const back = backDamageOverride(draft);
    if (back !== undefined) {
        const balancing = linked.get('balancing');
        if (!balancing) throw Error(authoringText('authoringMessages.enemyNativeBlocks.enemy_export_authored_balancing_data_cba24b', {}));
        setNativePath(balancing.fields, 'AllowDamgeBonusFromBehind', back !== 1, 'combat.backDamageMultiplier', 'EnemyBalancing');
    }
    const ownModel = enemyBlock.ModelDatas[0].ModelFile;
    if (typeof ownModel !== 'string') throw Error(authoringText('authoringMessages.enemyNativeBlocks.enemy_export_the_source_enemy_43814d', {}));
    const blocks = enemyForgeBlocks(draft, prototype, ownModel);
    if (blocks) enemy.profile = blocks;
    if (draft.sounds) {
        const {sounds, audio} = enemySoundExport(draft.sounds);
        enemy.profile = {...enemy.profile, blocks: enemy.profile?.blocks ?? {}, sounds};
        enemy.audio = audio;
    }
    if (draft.actions) {
        const {actions, animations} = enemyActionExport(draft.actions);
        enemy.profile = {...enemy.profile, blocks: enemy.profile?.blocks ?? {}, actions};
        enemy.animations = animations;
    }
    if (draft.appearance?.attachments?.length) {
        await enemyRigs.load();
        const vanilla = enemyBlock.ModelDatas[0] as Record<string, unknown>;
        enemy.models = await compileModelAttachments(draft.appearance.attachments, 'enemy', modelBindingResolver, true, ownModel, {
            frame: host => enemyHostFrame(ownModel, prototype.rig.actorId, host, vanilla),
            // Nothing is refused for these: each placement that lands off the previewed place is recorded once per export.
            note: note => console.info(note.code, {enemy: draft.id, ...note})
        }).catch(error => {
            if (error instanceof Error && error.message.startsWith('model-native-unverified:'))
                throw Error(authoringText('enemy.modelAttachment.export.preview-only'), {cause: error});
            throw error;
        });
    }
    const orphans = enemyAttachmentsOnRemoved(draft, enemyPartIds(prototype.id));
    if (orphans.length) throw Error('enemy-attachment-host-removed: ' + orphans.map(({row, part}) => row.id + '@' + part).join(', '));
    if (enemyHitNone(enemyPartIds(prototype.id), enemyGoneParts(draft), draft.appearance?.attachments?.length ?? 0))
        throw Error('enemy-hit-none: ' + authoringText('enemy.hitNone'));
    return {enemy, blocks: [enemy, ...linked.values()], blockId};
}
