import {enemySoundProblems} from './enemy-sounds.ts';
import {enemyActionCatalog, enemyActionProblems, enemyActionRefusalText, type EnemyActionChoice, type EnemyActionSlot} from './enemy-actions.ts';
import {isWorkPreviewShot} from '../map/map-preview-image.ts';
import {isWorkContentIds, type WorkContentIds} from '../content-ids.ts';
import {projectEnemyCombatPart} from './enemy-combat-projection.ts';
import {ENEMY_LIMB_REGIONS, enemyAppearanceCompatibilityIssues} from './enemy-material-compatibility.ts';
export {ENEMY_LIMB_REGIONS} from './enemy-material-compatibility.ts';
import {nativeLimbDamageCap} from '../combat/native-damage.ts';
import {nativeEnemyField, nativeEnemyFields, enemyField, enemyNumberProblem, enemyNumberRule, enemyPartNumberValid} from './enemy-fields.ts';
import {vanillaEnemyField} from '../vanilla-values.ts';
import {readBehaviorLibrary, behaviorCount, BehaviorDocumentReadError, behaviorDocumentReadFailureText} from '../behavior-library.ts';
import {behaviorHostMisfit, behaviorHostMisfitParams, behaviorHostMisfitText} from '../graph-document.ts';
import {workOriginSchema, type WorkOrigin} from '../published-project-identity.ts';
import {spawnRequirementsSchema, type SpawnRequirements} from '../spawn-space.ts';
import {builtinEnemyPresets} from './enemy-defaults.ts';
import {validateEnemyPreset, type EnemyPart, type EnemyPreset} from './enemy-presets.ts';
// Enemy Editor E1 的纯逻辑层：只读 E0 投影，产出可编辑草稿状态。
//
// 事实来源：正式 data/catalogs/enemy-editor-profiles.json（格式 forge-enemy-authoring-profiles），
// 页面读取已经发布的原生字段与变体数据，不依赖提取缓存。
//
// 原版敌人作者合同的边界：
//   - 不发明原生 schema：字段、分组、单位、只读原因全部来自 E0 记录，不在这里重新解释。
//   - 常规字段沿用 E0 的 editable-candidate；命中材质和下列飞行数值已接入独立原生块的导出路径。
//   - 不分配游戏 ID、不写原版共享块：新块由「放进关卡」与导出按作者身份生成。
//   - 变体的原版值取自它自己的原版块（档案里每个变体的 `values`），不借主块的值。
//   - 原版速度与背击规则沿追踪数据读取；计算器的部位预设不能冒充尚未采集的原生部位值。

import type {ResourceTransform} from '../resource-contracts.ts';
import {readModelAttachments, type EnemyModelAttachment} from '../model-assembly.ts';
import {validateModelPartAppearance, type ModelPartAppearance} from '../composed-model.ts';
import type {JsonValue} from '../contracts.ts';
import {isRecord, canonicalResourceJson, errorMessage, isFiniteNumber} from '../json.ts';
import {t} from '../../shared/i18n/i18n.ts';
import type {ForgeContentCatalog} from '../model-library-catalog.ts';
import {validateResourceTransform} from '../resource-schema.ts';
import {enemyForgeProblems} from './enemy-forge-fields.ts';
import {nativeEnemySpawnHeight, type EnemySpawnHeightSource} from './enemy-spawn-reference.ts';
import {enemySpawningProblems, type EnemySpawningAttack} from './enemy-spawning.ts';
import {
    ABILITIES_ID,
    ABILITIES_SHAPE,
    abilityListIssues,
    CUSTOMIZATION_SHAPE,
    CUSTOMIZATION_ID,
    enemyReference,
    SOUND_SHAPE,
    isCoreSkeletonModel,
    isVanillaChoice,
    openedFieldSeed,
    openedNumberIssue,
    referenceEnemy,
    sourceEnemyId,
    unavailableOpenedFields,
    withOpenedFields
} from './enemy-authoring-fields.ts';

import {DRAFT_FORMAT, DRAFT_VERSION, PROFILE_FORMAT, isCurrentEnemyDraftHeader} from './enemy-draft-format.ts';
import {defineDataResource} from '../lib/data-resource.ts';
import {nativeEnemyLimbs, nativeLimbAddress, nativeLimbOverrideProblems, nativeLimbValue, type NativeEnemyLimbOverride} from './enemy-native-limbs.ts';

const VIEW_STATE = 'display-only';
export const ENEMY_MATERIAL_ID = 'enemyData.InternalMaterial';
/** 原生 EnemyBehavior 的飞行数值；敌人/波次引用与尚未解释的枚举不开放成数字框。 */
const flightParameterIds = new WeakMap<ReturnType<typeof nativeEnemyFields>, ReadonlySet<string>>();
const ENEMY_FLIGHT_PARAMETER_IDS = (): ReadonlySet<string> => {
    const fields = nativeEnemyFields();
    let ids = flightParameterIds.get(fields);
    if (!ids) {
        ids = new Set(fields.filter(field => field.editor.visibleWhen?.parameter === 'behavior.IsFlyer').map(field => field.editor.parameterId!));
        flightParameterIds.set(fields, ids);
    }
    return ids;
};

export const ENEMY_PART_IDS = [
    'head',
    'torso',
    'leftArm',
    'rightArm',
    'leftLeg',
    'rightLeg',
    'core',
    'leftAppendage',
    'rightAppendage',
    'neck',
    'tumor1',
    'tumor2',
    'tumor3',
    'tumor4',
    'tumor5',
    'tumor6',
    'tumor7',
    'tumor8'
] as const;
export type EnemyPartId = (typeof ENEMY_PART_IDS)[number];
export const ENEMY_PART_NUMERIC_VALUES = ['health', 'damageMultiplier', 'armorMultiplier', 'weight', 'maxDamage'] as const;
const ENEMY_PART_BOOLEAN_VALUES = ['weakspot', 'armored', 'breakable'] as const;
export const ENEMY_PART_VALUES = [...ENEMY_PART_NUMERIC_VALUES, ...ENEMY_PART_BOOLEAN_VALUES] as const;
export type EnemyPartValue = (typeof ENEMY_PART_VALUES)[number];
export type EnemyPartNumericValue = (typeof ENEMY_PART_NUMERIC_VALUES)[number];
/** 原生肢体只有一种伤害类型：普通、弱点或护甲。编辑器按这三选一展示，存储仍是 weakspot / armored 两个开关。 */
export type EnemyPartType = 'normal' | 'weakspot' | 'armored';
export interface EnemyPartProfile {
    health: number;
    damageMultiplier: number;
    /** Damage multiplier after this breakable part is depleted. */
    armorMultiplier: number;
    weakspot: boolean;
    weight: number;
    breakable: boolean;
    /** Zero adds no authored cap; native tumor caps still apply. */
    maxDamage: number;
    /** Authoring switch for non-weakspot multipliers; EnemyPreset encodes it through multiplier itself. */
    armored: boolean;
}
type EnemyPartOverrides = Partial<Record<EnemyPartId, Partial<EnemyPartProfile>>>;
const ENEMY_COMBAT_VALUES = ['backDamageMultiplier'] as const;
export type EnemyCombatValue = (typeof ENEMY_COMBAT_VALUES)[number];
interface EnemyCombatProfile {
    backDamageMultiplier: number;
}
/** Where a look comes from: the whole model (`full`) or one of the six humanoid regions ForgeEnemy assembles by bone. */
const ENEMY_APPEARANCE_REGIONS = ['full', ...ENEMY_LIMB_REGIONS] as const;
export type EnemyAppearanceRegion = (typeof ENEMY_APPEARANCE_REGIONS)[number];
export type EnemyLimbRegion = Exclude<EnemyAppearanceRegion, 'full'>;
/** Tumors are separate EggSack meshes numbered like the tumor parts, so each one can be placed on its own. */
export type EnemyTumorPart = Extract<EnemyPartId, `tumor${number}`>;
export const ENEMY_TUMOR_PARTS = ENEMY_PART_IDS.filter((id): id is EnemyTumorPart => id.startsWith('tumor'));
/** 原版敌人身上能单独认出、也能删掉的部位：游戏按骨骼与肿瘤网格解析到肢体的那些。躯干是机身，不能删；核心与附肢游戏里解析不到肢体，也不能删。 */
export const ENEMY_REMOVABLE_PARTS = ['head', 'leftArm', 'rightArm', 'leftLeg', 'rightLeg', ...ENEMY_TUMOR_PARTS] as const;
export type EnemyRemovablePart = (typeof ENEMY_REMOVABLE_PARTS)[number];
export const isRemovablePart = (id: string): id is EnemyRemovablePart => (ENEMY_REMOVABLE_PARTS as readonly string[]).includes(id);
/** What preview placement can move on its own: the whole enemy, one humanoid limb region, or one tumor. */
export type EnemyPlacementTarget = EnemyAppearanceRegion | EnemyTumorPart;
const ENEMY_PLACEMENT_TARGETS: readonly EnemyPlacementTarget[] = [...ENEMY_APPEARANCE_REGIONS, ...ENEMY_TUMOR_PARTS];
/** One region taken from another vanilla model, named by its `ModelDatas[].ModelFile` path. */
export interface EnemyAppearancePart {
    region: EnemyAppearanceRegion;
    model: string;
}
/**
 * The look in the `appearance` shape `forge/enemies/*.forge` carries. `parts` and `materials` may hold `full` next to
 * limb regions here (the base look plus overrides); export expands them to the game's either-or form. `placement` is
 * in the preview frame and export converts it to Unity model space: `full` moves the whole enemy and every other entry
 * moves that limb or tumor relative to it.
 */
export interface EnemyAppearance {
    parts?: EnemyAppearancePart[];
    materials?: EnemyAppearancePart[];
    /** Model-library and composed-model attachments use rigid, exact host paths. */
    attachments?: EnemyModelAttachment[];
    glowColor?: [number, number, number] | [number, number, number, number];
    glowTransition?: number;
    /** 脉冲发光：每一项按图案一闪一闪地把发光推向自己的颜色，只在列出的状态里播（`forge.eec.Model.Glow.PulseEffects`）。 */
    pulses?: EnemyGlowPulse[];
    /** 材质浮点属性：写到这只敌人每一个带这个属性的材质上（`full` 那一项的 `FloatProperties`）。 */
    materialFloats?: EnemyMaterialFloat[];
    placement?: Partial<Record<EnemyPlacementTarget, ResourceTransform>>;
    /**
     * 颜色与发光，一个目标一项，和挂上的部件是同一套外观数据（`ModelPartAppearance`）：`full` 是整只的颜色（取代旧的整体颜色），
     * 其余是部位或肿瘤；没写的部位沿用 `full`。目标不重复。导出成 `forge.enemyAppearance.Looks`。
     */
    looks?: EnemyLook[];
}
/** 一项颜色与发光的目标：整只，或一个部位 / 肿瘤。整只只有颜色，整只的发光是下面的默认发光色。 */
export type EnemyLookTarget = 'full' | EnemyPartId;
export type EnemyLook = ModelPartAppearance & {target: EnemyLookTarget};
export const ENEMY_LOOK_TARGETS: readonly EnemyLookTarget[] = ['full', ...ENEMY_PART_IDS];
/** 一个目标现在的颜色与发光（没有这一项就是 undefined）。 */
export const enemyLookOf = (appearance: Pick<EnemyAppearance, 'looks'> | undefined, target: EnemyLookTarget): ModelPartAppearance | undefined => {
    const row = appearance?.looks?.find(look => look.target === target);
    if (!row) return undefined;
    const {target: _target, ...look} = row;
    return look;
};
/** 写回一个目标的颜色与发光；`undefined` 或空去掉这一项，全空去掉 `looks`。其余目标的位置不变，新目标排在最后。 */
export function withEnemyLook(appearance: EnemyAppearance, target: EnemyLookTarget, look: ModelPartAppearance | undefined): EnemyAppearance {
    const next = {...appearance},
        rows = (appearance.looks ?? []).filter(row => row.target !== target);
    const index = (appearance.looks ?? []).findIndex(row => row.target === target);
    if (look && Object.keys(look).length) rows.splice(index < 0 ? rows.length : index, 0, {target, ...structuredClone(look)});
    if (rows.length) next.looks = rows;
    else delete next.looks;
    return next;
}
/** 脉冲在哪些状态里播：模组 `EnemyModeTargets` 认的五个名字（`All` 就是五个都选）。 */
type EnemyPulseMode = 'Off' | 'Hibernate' | 'Agressive' | 'Scout' | 'Patrolling';
export const ENEMY_PULSE_MODES = () =>
    enemyField('enemy.forge.eec.Model.Glow.PulseEffects.Target').editor.options!.map(option => option.value as EnemyPulseMode);
export interface EnemyGlowPulse {
    color: [number, number, number];
    /** 图案：0–9 是亮度 0.0–0.9，f 是全亮，- 是停顿，+ 把前一步多留一格；至少两步，不能以 + 开头。 */
    pattern: string;
    /** 图案播完一轮的秒数。 */
    duration: number;
    modes: EnemyPulseMode[];
    alwaysPulse?: true;
    keepOnDead?: true;
    randomizeTime?: true;
}
export interface EnemyMaterialFloat {
    name: string;
    value: number;
}
/** 发光过渡与脉冲时长只按读取器收的类型挡：过渡不小于零，一轮时长大于零；字段表的上下限只提示。 */
export const GLOW_TRANSITION_RULE = () => enemyNumberRule(enemyField('enemy.forge.eec.Model.Glow.Transition'));
export const PULSE_DURATION_RULE = () => enemyNumberRule(enemyField('enemy.forge.eec.Model.Glow.PulseEffects.Duration'));
const MAX_MATERIAL_NAME = () => enemyField('enemy.forge.eec.Model.Material.MaterialSets.FloatProperties.Name').editor.maxLength!;

/** 脉冲图案的问题（与模组 `EnemyGlowPattern.TryParse` 同一套规则），合法时是 null。 */
export function glowPatternProblem(pattern: string): 'empty' | 'character' | 'leading-hold' | 'one-step' | null {
    if (!pattern) return 'empty';
    let steps = 0,
        length = 0,
        delay = false;
    for (const character of pattern) {
        if (character === '-') {
            if (length > 0 && !delay) {
                steps++;
                length = 0;
            }
            if (length > 0 && delay) length++;
            else {
                length = 1;
                delay = true;
            }
            continue;
        }
        if (character === '+') {
            if (length === 0) return 'leading-hold';
            length++;
            continue;
        }
        if (!/^[0-9f]$/.test(character)) return 'character';
        if (length > 0) steps++;
        length = 1;
        delay = false;
    }
    if (length > 0) steps++;
    return steps < 2 ? 'one-step' : null;
}

export interface NativeBlockRef {
    blockKind: string;
    blockId: number | string;
    blockIdText: string;
    sharedByEnemyIds?: Array<number | string>;
    sharedByEnemyIdsText?: string[];
    shared: boolean;
    sharedByEnemyNames: string[];
}

export interface ProfileParameter {
    id: string;
    group: string;
    label: string;
    nativePath: string;
    block: NativeBlockRef;
    value: JsonValue;
    valueShape: string;
    unit: {symbol: string; state: string};
    state: string;
    stateReason: string;
    uncatalogued?: boolean;
    /** 原版用过（字段表认为常见）的范围：超出只在界面与检查里提示，不挡保存与导出。 */
    observed?: {min?: number; max?: number};
    instanceOverride?: {state: string; evidence?: string};
    unverified?: string[] | null;
}

export interface ProfileVariant {
    enemyId: number | string;
    enemyIdText: string;
    name: string;
    sameModelPrefab: boolean;
    modelCustomization: string;
    balancingId: number | string;
    balancingIdText: string;
    balancingResolved: boolean;
    movementId: number | string;
    behaviorId: number | string;
    healthMax: number | null;
    weakspotDamageMulti: number | null;
    isPrimary: boolean;
    /** 这个变体自己原版块里与主块不同的字段值（字段 id → 值）；主块自己是空表。 */
    values: Record<string, JsonValue>;
}

interface ProfileNative {
    primaryEnemyIdText: string;
    primaryEnemyName: string;
    balancingId: number | string;
    movementId: number | string;
    behaviorId: number | string;
    linkedBlockNames?: {movement?: string; behavior?: string};
}
interface ProfileSummaryEntry {
    state: string;
    value: number | null;
    unit?: string;
    nativePath?: string;
    reason?: string;
    nativeSwitch?: {field: string; value: JsonValue; nativePath: string} | null;
}
interface ProfileMultiplierSummary {
    weakspot?: ProfileSummaryEntry;
    armor?: ProfileSummaryEntry;
    body?: ProfileSummaryEntry;
    back?: ProfileSummaryEntry;
}
interface ProfileRig {
    actorId: string;
}
export interface ProfilePrototype {
    id: string;
    displayName: string;
    native: ProfileNative;
    variants: ProfileVariant[];
    associationErrors: JsonValue[];
    multiplierSummary: ProfileMultiplierSummary;
    parameters: ProfileParameter[];
    rig: ProfileRig;
    rendererEvidence: JsonValue;
    actions: JsonValue;
}

export interface EnemyProfile {
    format: string;
    sourceReport: string;
    gameRevision: string;
    notApproved: boolean;
    runtimeReady: boolean;
    sources: JsonValue[];
    unresolved: JsonValue[];
    uncataloguedFields: JsonValue[];
    prototypes: ProfilePrototype[];
}

// 草稿只存“改过什么”：values 是稀疏表，baseValues 是来源变体自己的原版值，用来做差异与重置。
export interface EnemyDraft {
    spawnRequirements?: SpawnRequirements;
    behaviors?: import('../behavior-library.ts').BehaviorLibrary;
    /** 社区作品导入成个人副本时记下来源发布版本；房间、地图、行为用同一种来源标记。 */
    /** 从社区导入时写的署名；不进内容哈希。 */
    origin?: WorkOrigin;
    /** The preview shot taken in the enemy workshop at `previewShot.digest` (the work's content stamp then). It travels
     *  with the work and is not part of the work's content version; once the work changes, the shot is outdated. */
    previewShot?: import('../map/map-preview-image.ts').WorkPreviewShot;
    /** 单件导出时记下的号表；不进内容哈希。 */
    contentIds?: WorkContentIds;
    format: string;
    version: string;
    id: string;
    name: string;
    prototypeId: string;
    sourceVariant: {
        enemyIdText: string;
        name: string;
        balancingIdText: string;
        movementId: string;
        behaviorId: string;
        sameModelPrefab?: boolean;
        modelCustomization?: string;
    } | null;
    /** Visual intent is separately locked and never changes the gameplay source. */
    appearance?: EnemyAppearance;
    /** Sparse Forge-owned limb overrides. Native collider/runtime binding is still a separate gate. */
    partOverrides?: EnemyPartOverrides;
    nativeLimbOverrides?: Record<string, NativeEnemyLimbOverride>;
    /** 作者删掉的原版部位（只记部位身份，不复制模型）；按 ENEMY_REMOVABLE_PARTS 的顺序、不重复。 */
    removedParts?: EnemyRemovablePart[];
    /** Calculator-only values shared with the Gear workshop; these never claim to be native fields. */
    combatOverrides?: Partial<EnemyCombatProfile>;
    /** 作者改过的其余 Forge 块字段（侦测、生成、移动速度、状态发光色）：块 id → 字段 path → 值（`enemy-forge-fields.ts`）。 */
    forgeFields?: import('./enemy-forge-fields.ts').EnemyForgeValues;
    /** 换成作者声音的原版事件（`enemy-sounds.ts`）；不写的事件还是原版。 */
    sounds?: import('./enemy-sounds.ts').EnemySounds;
    /** 换了动作的原版动作组（`enemy-actions.ts`）；不写的还是原版。 */
    actions?: import('./enemy-actions.ts').EnemyActions;
    /** Per native attack-list row: child source, and wave count/timing where that prefab exposes them. */
    spawningAttacks?: EnemySpawningAttack[];
    profileFormat: string;
    profileGameRevision: string;
    baseValues: Record<string, JsonValue>;
    values: Record<string, JsonValue>;
    createdAt: number;
    updatedAt: number;
}

type EditKind = 'bool' | 'number' | 'range' | 'vector2' | 'vector3' | 'abilities' | 'choice' | 'controllers';

/** 原版动画控制器位标志里可选的位（字段表的选项）；原版值的高位是符号扩展，不属于任何控制器。 */
export const enemyControllerBits = (parameterId: string): number =>
    (nativeEnemyField(parameterId)?.editor.options ?? []).reduce((sum, option) => sum | Number(option.value), 0);

/** 原生向量的轴：`SizeRange` 是 x/y 两个倍数，五个部位缩放是 x/y/z 三轴。 */
export const vectorAxes: Record<'vector2' | 'vector3', readonly string[]> = {vector2: ['x', 'y'], vector3: ['x', 'y', 'z']};

const numberOrNull = (value: unknown) => (isFiniteNumber(value) ? value : null);

function hasEnemyProfileShape(value: unknown): value is EnemyProfile {
    return (
        isRecord(value) &&
        typeof value.sourceReport === 'string' &&
        typeof value.gameRevision === 'string' &&
        typeof value.notApproved === 'boolean' &&
        typeof value.runtimeReady === 'boolean' &&
        Array.isArray(value.sources) &&
        Array.isArray(value.unresolved) &&
        Array.isArray(value.uncataloguedFields) &&
        Array.isArray(value.prototypes)
    );
}
export function parseProfiles(value: unknown): EnemyProfile {
    if (!isRecord(value)) throw Error('PROFILE_NOT_OBJECT');
    if (value.format !== PROFILE_FORMAT) throw Error('PROFILE_FORMAT_MISMATCH:' + String(value.format));
    if (!hasEnemyProfileShape(value) || !value.prototypes.length) throw Error('PROFILE_NO_PROTOTYPES');
    for (const prototype of value.prototypes) {
        if (
            !prototype ||
            typeof prototype.id !== 'string' ||
            !Array.isArray(prototype.parameters) ||
            !prototype.parameters.length ||
            !Array.isArray(prototype.variants) ||
            !prototype.variants.every(variant => isRecord(variant.values))
        ) {
            throw Error('PROFILE_PROTOTYPE_INVALID:' + String(prototype && prototype.id));
        }
        // 一只原版敌人的起点是它自己的主块：主块不在自己的变体里，血量、体型、攻击就会取成别的敌人的。
        const primary = prototype.variants.filter(variant => variant.isPrimary);
        if (primary.length !== 1 || primary[0].enemyIdText !== String(prototype.native.primaryEnemyIdText) || Object.keys(primary[0].values).length) {
            throw Error('PROFILE_PRIMARY_NOT_VARIANT:' + prototype.id);
        }
    }
    // The opened fields come from a reference built from the same game data; another revision is refused.
    if (enemyReference().gameRevision !== value.gameRevision) throw Error('PROFILE_REFERENCE_MISMATCH:' + enemyReference().gameRevision);
    return {...value, prototypes: value.prototypes.map(withOpenedFields)};
}

/** 原版敌人资料（约 6 MB）：每个数据缓存只读取、检查一次，各处共用同一份结果。 */
export const enemyProfileResource = defineDataResource('data/catalogs/enemy-editor-profiles.json', parseProfiles);

export function prototypeById(profile: EnemyProfile, prototypeId: string): ProfilePrototype | undefined {
    return profile.prototypes.find(prototype => prototype.id === prototypeId);
}

export function isEditable(parameter: ProfileParameter): boolean {
    return nativeEnemyField(parameter.id)?.editor.writable === true;
}

/** 原版 Enemy 块中真正使用过的命中材质；数字是原生 MaterialType 位值，界面按来源敌人展示。 */
export function nativeParameterChoices(profile: EnemyProfile, parameterId: string): {value: JsonValue; prototypeId: string}[] {
    const choices = new Map<JsonValue, string>();
    for (const prototype of profile.prototypes) {
        const parameter = prototype.parameters.find(row => row.id === parameterId);
        if (parameter) choices.set(parameter.value, prototype.id);
        for (const variant of prototype.variants) if (Object.hasOwn(variant.values, parameterId)) choices.set(variant.values[parameterId], prototype.id);
    }
    return [...choices].map(([value, prototypeId]) => ({value, prototypeId}));
}

export function enemyMaterialChoices(profile: EnemyProfile): Array<{enemyId: string; name: string; material: number}> {
    return profile.prototypes.flatMap(prototype => {
        const parameter = prototype.parameters.find(row => row.id === ENEMY_MATERIAL_ID);
        if (!parameter) return [];
        return prototype.variants.flatMap(variant => {
            const material = Object.hasOwn(variant.values, ENEMY_MATERIAL_ID) ? variant.values[ENEMY_MATERIAL_ID] : parameter.value;
            return typeof material === 'number' && Number.isSafeInteger(material) ? [{enemyId: variant.enemyIdText, name: variant.name, material}] : [];
        });
    });
}

/** MAP reads this projection again after size edits. Null height is unknown, never zero/diameter.
 * A known height is the base prefab's navigation height; physical clearance and scaling still need game validation. */
export function automaticEnemySpawnSpace(
    prototype: ProfilePrototype,
    draft: EnemyDraft
): {radius: number; height: number | null; heightSource: EnemySpawnHeightSource | null; movement: SpawnRequirements['movement']} | null {
    const own = (id: string) => {
        const parameter = prototype.parameters.find(row => row.id === id);
        return parameter ? draftValue(draft, parameter) : undefined;
    };
    const collisionRadius = own('balancing.EnemyCollisionRadius');
    const size = own('enemyData.ModelDatas[0].SizeRange');
    const flyer = own('behavior.IsFlyer');
    const largest = isRecord(size) && typeof size.x === 'number' && typeof size.y === 'number' ? Math.max(size.x, size.y) : NaN;
    if (
        typeof collisionRadius !== 'number' ||
        !Number.isFinite(collisionRadius) ||
        collisionRadius <= 0 ||
        !Number.isFinite(largest) ||
        largest <= 0 ||
        typeof flyer !== 'boolean'
    )
        return null;
    const radius = collisionRadius * largest;
    const heightSource = nativeEnemySpawnHeight(own('enemyData.BasePrefabs'), draft.profileGameRevision, flyer);
    return Number.isFinite(radius) && radius > 0 ? {radius, height: heightSource?.height ?? null, heightSource, movement: flyer ? 'flying' : 'ground'} : null;
}

export function editKind(valueShape: string): EditKind | null {
    if (valueShape === 'bool') return 'bool';
    if (valueShape === 'number' || valueShape === 'int') return 'number';
    if (valueShape === 'range') return 'range';
    if (valueShape === 'vector2' || valueShape === 'vector3') return valueShape;
    if (valueShape === ABILITIES_SHAPE) return 'abilities';
    if (valueShape === 'controllers') return 'controllers';
    if (valueShape === 'choice' || valueShape === CUSTOMIZATION_SHAPE || valueShape === SOUND_SHAPE) return 'choice';
    return null;
}

/** The editable fields a draft from this source can change: footsteps drop out when its vanilla block has no sound block. */
export function draftEditableIds(prototype: ProfilePrototype, variant: {enemyIdText: string} | null): Set<string> {
    const unavailable = new Set(unavailableOpenedFields(sourceEnemyId(prototype, variant)));
    const source = prototype.variants.find(row => row.enemyIdText === sourceEnemyId(prototype, variant));
    const flyer =
        source && Object.hasOwn(source.values, 'behavior.IsFlyer')
            ? source.values['behavior.IsFlyer']
            : prototype.parameters.find(row => row.id === 'behavior.IsFlyer')?.value;
    return new Set(
        editableParameters(prototype)
            .map(parameter => parameter.id)
            .filter(id => !unavailable.has(id) && (!ENEMY_FLIGHT_PARAMETER_IDS().has(id) || flyer === true))
    );
}
export function isDraftEditable(draft: Pick<EnemyDraft, 'sourceVariant'>, prototype: ProfilePrototype, parameterId: string): boolean {
    return draftEditableIds(prototype, draft.sourceVariant).has(parameterId);
}
/** The vanilla model file the draft's own enemy is built from. */
export function draftModelFile(draft: {sourceVariant: {enemyIdText: string} | null}, prototype: ProfilePrototype): string {
    const enemy = referenceEnemy(sourceEnemyId(prototype, draft.sourceVariant));
    if (!enemy) throw Error('ENEMY_REFERENCE_MISSING:' + sourceEnemyId(prototype, draft.sourceVariant));
    return enemy.modelFile;
}

export function editableParameters(prototype: ProfilePrototype): ProfileParameter[] {
    return prototype.parameters.filter(isEditable);
}

export function rangeOf(value: JsonValue | undefined): {min: number; max: number} {
    const range = isRecord(value) ? value : {};
    return {min: numberOrNull(range.Min) ?? 0, max: numberOrNull(range.Max) ?? 0};
}

// 分组顺序来自 E0 记录的首次出现顺序：不在这里重排、改名或合并，避免出现第二套字段体系。

function nativeValue(prototype: ProfilePrototype, parameterId: string): JsonValue | undefined {
    const parameter = prototype.parameters.find(entry => entry.id === parameterId);
    return parameter === undefined ? undefined : parameter.value;
}

// 顶部摘要只报 E0 已经核验过的四个数字，以及两个“原生就没有”的缺口。
// 背击只带布尔开关，value 恒为 null：E0 明确记录倍率数值不存在，这里也绝不合成。

interface CreateDraftOptions {
    profile: EnemyProfile;
    prototypeId: string;
    variant?: ProfileVariant | null;
    name?: string;
    id?: string;
    now?: number;
}

// 克隆一个原版变体：每个字段的原版值都取自这个变体自己的原版块（档案里变体的 `values` 只列与主块不同的字段，
// 其余与主块相同）；攻击方式、触手、察觉与脚步声同样按来源块取。
export function createDraft(options: CreateDraftOptions): EnemyDraft {
    const {profile, prototypeId, variant = null} = options;
    const prototype = prototypeById(profile, prototypeId);
    if (!prototype) throw Error('DRAFT_UNKNOWN_PROTOTYPE:' + prototypeId);
    const now = options.now ?? Date.now();
    const allowed = draftEditableIds(prototype, variant),
        opened = openedFieldSeed(sourceEnemyId(prototype, variant));
    const baseValues: Record<string, JsonValue> = {};
    for (const parameter of editableParameters(prototype)) {
        if (!allowed.has(parameter.id)) continue;
        const own = variant && Object.hasOwn(variant.values, parameter.id) ? variant.values[parameter.id] : parameter.value;
        baseValues[parameter.id] = structuredClone(Object.hasOwn(opened, parameter.id) ? opened[parameter.id] : own);
    }
    return {
        format: DRAFT_FORMAT,
        version: DRAFT_VERSION,
        id: options.id || crypto.randomUUID(),
        name: options.name || (variant ? variant.name : prototype.displayName),
        prototypeId,
        sourceVariant: variant
            ? {
                  enemyIdText: variant.enemyIdText,
                  name: variant.name,
                  balancingIdText: variant.balancingIdText,
                  movementId: String(variant.movementId),
                  behaviorId: String(variant.behaviorId),
                  sameModelPrefab: variant.sameModelPrefab,
                  modelCustomization: variant.modelCustomization
              }
            : null,
        profileFormat: profile.format,
        profileGameRevision: profile.gameRevision,
        baseValues,
        values: {},
        createdAt: now,
        updatedAt: now
    };
}

export function draftValue(draft: EnemyDraft, parameter: ProfileParameter): JsonValue | undefined {
    return Object.hasOwn(draft.values, parameter.id)
        ? draft.values[parameter.id]
        : Object.hasOwn(draft.baseValues, parameter.id)
          ? draft.baseValues[parameter.id]
          : parameter.value;
}

export function isEdited(draft: EnemyDraft, parameterId: string): boolean {
    return Object.hasOwn(draft.values, parameterId);
}

export function editedCount(draft: EnemyDraft): number {
    return (
        Object.keys(draft.values).length +
        Object.values(draft.partOverrides || {}).reduce((count, values) => count + Object.keys(values || {}).length, 0) +
        Object.values(draft.nativeLimbOverrides || {}).reduce((count, values) => count + Object.keys(values).length, 0) +
        (draft.removedParts?.length ?? 0) +
        Object.keys(draft.combatOverrides || {}).length +
        (draft.appearance ? 1 : 0) +
        Object.values(draft.forgeFields || {}).reduce((count, fields) => count + Object.keys(fields).length, 0) +
        (draft.spawningAttacks?.length ?? 0) +
        Object.keys(draft.sounds ?? {}).length +
        Object.keys(draft.actions ?? {}).length +
        (draft.spawnRequirements ? 1 : 0) +
        behaviorCount(draft.behaviors)
    );
}

const PRESET_ALIASES: Partial<Record<string, string>> = {'big-striker': 'giant'};
const PRESET_TO_EDITOR_PART: Record<string, EnemyPartId> = {
    head: 'head',
    body: 'torso',
    'left-arm': 'leftArm',
    'right-arm': 'rightArm',
    'left-leg': 'leftLeg',
    'right-leg': 'rightLeg',
    neck: 'neck',
    'tumor-1': 'tumor1',
    'tumor-2': 'tumor2',
    'tumor-3': 'tumor3',
    'tumor-4': 'tumor4',
    'tumor-5': 'tumor5',
    'tumor-6': 'tumor6',
    'tumor-7': 'tumor7',
    'tumor-8': 'tumor8'
};
const EDITOR_PART_NAMES: Record<EnemyPartId, string> = {
    head: 'Head',
    torso: 'Torso',
    leftArm: 'Left arm',
    rightArm: 'Right arm',
    leftLeg: 'Left leg',
    rightLeg: 'Right leg',
    core: 'Core',
    leftAppendage: 'Left appendage',
    rightAppendage: 'Right appendage',
    neck: 'Neck',
    tumor1: 'Tumor 1',
    tumor2: 'Tumor 2',
    tumor3: 'Tumor 3',
    tumor4: 'Tumor 4',
    tumor5: 'Tumor 5',
    tumor6: 'Tumor 6',
    tumor7: 'Tumor 7',
    tumor8: 'Tumor 8'
};
const GENERIC_WEIGHTS: Record<EnemyPartId, number> = {
    head: 20,
    torso: 40,
    leftArm: 10,
    rightArm: 10,
    leftLeg: 10,
    rightLeg: 10,
    core: 70,
    leftAppendage: 15,
    rightAppendage: 15,
    neck: 0,
    tumor1: 12.5,
    tumor2: 12.5,
    tumor3: 7.5,
    tumor4: 7.5,
    tumor5: 7.5,
    tumor6: 7.5,
    tumor7: 7.5,
    tumor8: 7.5
};
const HUMANOID_PARTS: EnemyPartId[] = ['head', 'torso', 'leftArm', 'rightArm', 'leftLeg', 'rightLeg'];
const FLYING_PARTS: EnemyPartId[] = ['core', 'leftAppendage', 'rightAppendage'];

function builtinPreset(prototypeId: string): EnemyPreset | undefined {
    const id = PRESET_ALIASES[prototypeId] ?? prototypeId;
    return builtinEnemyPresets.find(preset => preset.id === id);
}

function sourcePart(prototypeId: string, partId: EnemyPartId): EnemyPart | undefined {
    return builtinPreset(prototypeId)?.parts.find(part => PRESET_TO_EDITOR_PART[part.id] === partId);
}

/** Parts shown and projected to the Gear workshop. Native-layout presets keep their verified special parts. */
export function enemyPartIds(prototypeId: string, anatomy: 'humanoid' | 'flying' | 'squid' | 'body' = 'humanoid', nativeLayout = true): EnemyPartId[] {
    const preset = nativeLayout ? builtinPreset(prototypeId) : undefined;
    const verified = preset?.parts.flatMap(part => (PRESET_TO_EDITOR_PART[part.id] ? [PRESET_TO_EDITOR_PART[part.id]] : [])) ?? [];
    // 预设里的部位顺序只是录入顺序；编辑器和工坊都按 ENEMY_PART_IDS 的固定顺序列出，头部在前。
    if (verified.length) return [...new Set(verified)].sort((a, b) => ENEMY_PART_IDS.indexOf(a) - ENEMY_PART_IDS.indexOf(b));
    if (anatomy === 'flying' || anatomy === 'squid') return [...FLYING_PARTS];
    if (anatomy === 'body') return ['core'];
    return [...HUMANOID_PARTS];
}

/** 部位表里的人形身体部位只有躯干一个（坦克、母体的整块身体）：这时「躯干」指除肿瘤外的整只身体，四肢和头都算在内。预览选区和导出的外观目标都按它判。 */
export function enemySoleBodyPart(partIds: readonly string[]): boolean {
    return partIds.includes('torso') && !partIds.some(id => id !== 'torso' && (HUMANOID_PARTS as string[]).includes(id));
}

/**
 * 每个对象的着色与发光，按游戏认的对象列出，一个对象一条；预览和导出都读这一份。
 * 只有躯干一个身体部位的敌人，「躯干」和「核心」是同一个对象（除肿瘤外的整只身体，游戏里叫 `core`），两条合成一条 `core`：
 * 逐项合并，两条都写了的项用「躯干」的（部位表里列出、作者在面板和预览里改的是它），「躯干」没写的项用「核心」的，哪一项都不丢。
 */
export function enemyBodyLooks(looks: readonly EnemyLook[], partIds: readonly string[]): EnemyLook[] {
    if (!enemySoleBodyPart(partIds)) return structuredClone([...looks]);
    const core = looks.find(look => look.target === 'core'),
        torso = looks.find(look => look.target === 'torso');
    const rest = structuredClone(looks.filter(look => look !== core && look !== torso));
    return core || torso ? [...rest, structuredClone({...core, ...torso, target: 'core' as const})] : rest;
}
/** 一个部位在 `enemyBodyLooks` 里的那一条（没有是 undefined）：单身体部位的敌人问「躯干」，拿到的是合并后的整只身体。 */
export function enemyBodyLook(looks: readonly EnemyLook[], partIds: readonly string[], part: EnemyLookTarget): ModelPartAppearance | undefined {
    const target = part === 'torso' && enemySoleBodyPart(partIds) ? 'core' : part,
        row = enemyBodyLooks(looks, partIds).find(look => look.target === target);
    if (!row) return undefined;
    const {target: _target, ...look} = row;
    return look;
}

/** 计算器的部位基准。原生部位尚须逐实例采集，页面的原版参考只读 partReferenceValue。 */
function partDefaults(prototype: ProfilePrototype, partId: EnemyPartId, base?: Readonly<Record<string, JsonValue>>): EnemyPartProfile {
    const own = (id: string) => numberOrNull(base && Object.hasOwn(base, id) ? base[id] : nativeValue(prototype, id));
    const health = own('balancing.Health.BodypartHealth') ?? own('balancing.Health.HealthMax') ?? 1;
    const weakspot = own('balancing.Health.WeakspotDamageMulti') ?? 1;
    const source = sourcePart(prototype.id, partId);
    const originalHealth = numberOrNull(nativeValue(prototype, 'balancing.Health.BodypartHealth'));
    const scaled = (id: string) => {
        const original = numberOrNull(nativeValue(prototype, id)),
            changed = own(id);
        return original !== null && original > 0 && changed !== null ? changed / original : 1;
    };
    const weakspotScale = scaled('balancing.Health.WeakspotDamageMulti'),
        armorScale = scaled('balancing.Health.ArmorDamageMulti');
    const partHealth = source?.hp === undefined ? health : source.hp * (originalHealth && originalHealth > 0 ? health / originalHealth : 1);
    return {
        health: partHealth,
        damageMultiplier: source
            ? source.multiplier * (source.weakspot ? weakspotScale : source.multiplier < 1 ? armorScale : 1)
            : partId === 'head'
              ? weakspot
              : 1,
        armorMultiplier: source?.destroyedMultiplier === undefined ? 1 : source.destroyedMultiplier * (source.destroyedMultiplier < 1 ? armorScale : 1),
        weakspot: source?.weakspot ?? partId === 'head',
        armored: source ? !source.weakspot && source.multiplier !== 1 : false,
        weight: source?.weight ?? GENERIC_WEIGHTS[partId],
        breakable: source ? source.hp !== undefined : true,
        maxDamage: source?.maxDamage === undefined ? 0 : nativeLimbDamageCap(partHealth)
    };
}

export function partValue<K extends EnemyPartValue>(draft: EnemyDraft | null, prototype: ProfilePrototype, partId: EnemyPartId, field: K): EnemyPartProfile[K] {
    const value = draft?.partOverrides?.[partId]?.[field];
    if (value !== undefined) return value as EnemyPartProfile[K];
    if (field === 'maxDamage') return (partNativeDamageCap(draft, prototype, partId) ?? 0) as EnemyPartProfile[K];
    return partDefaults(prototype, partId, draft ? {...draft.baseValues, ...draft.values} : undefined)[field];
}

/** The original capped limb family survives authored health, type and breakability changes. */
export function partNativeDamageCap(draft: EnemyDraft | null, prototype: ProfilePrototype, part: EnemyPartId): number | undefined {
    if (sourcePart(prototype.id, part)?.maxDamage === undefined) return undefined;
    return nativeLimbDamageCap(partValue(draft, prototype, part, 'health'));
}

/** 官方值缺失时不把计算器预设当作游戏值；只有确实没有原版对应项的字段使用 Forge 默认。 */
export function partReferenceValue<K extends EnemyPartValue>(
    draft: EnemyDraft,
    prototype: ProfilePrototype,
    part: EnemyPartId,
    field: K
): EnemyPartProfile[K] | undefined {
    if (field === 'weight' || (field === 'armorMultiplier' && sourcePart(prototype.id, part)?.destroyedMultiplier !== undefined))
        return partDefaults(prototype, part, draft.baseValues)[field];
    if (field === 'maxDamage' && sourcePart(prototype.id, part)?.maxDamage !== undefined) return partDefaults(prototype, part, draft.baseValues)[field];
    const paths: Partial<Record<EnemyPartValue, string>> = {
        health: 'Health',
        damageMultiplier: 'CustomMulti',
        armorMultiplier: 'DestroyedMultiplier',
        maxDamage: 'MaxDamage',
        breakable: 'Breakable',
        weakspot: 'LimbType',
        armored: 'LimbType'
    };
    const record = vanillaEnemyField(sourceEnemyId(prototype, draft.sourceVariant), 'enemy.forge.eec.Model.Limb.Limbs.' + paths[field], undefined, {
        part,
        otherParts: ENEMY_PART_IDS.filter(id => id !== part)
    });
    if (record?.status === 'no-vanilla') return (field === 'maxDamage' ? 0 : field === 'armorMultiplier' ? 1 : undefined) as EnemyPartProfile[K] | undefined;
    const value = record?.value;
    if (field === 'weakspot' || field === 'armored')
        return typeof value === 'string' ? ((value === (field === 'weakspot' ? 'Weakspot' : 'Armor')) as EnemyPartProfile[K]) : undefined;
    return typeof value === (field === 'breakable' ? 'boolean' : 'number') ? (value as EnemyPartProfile[K]) : undefined;
}

export function setPartValue<K extends EnemyPartValue>(
    draft: EnemyDraft,
    prototype: ProfilePrototype,
    partId: EnemyPartId,
    field: K,
    value: EnemyPartProfile[K] | undefined,
    now?: number
): EnemyDraft {
    const partOverrides: EnemyPartOverrides = structuredClone(draft.partOverrides || {});
    const values = {...(partOverrides[partId] || {})};
    const baseline =
        field === 'maxDamage'
            ? (partNativeDamageCap(draft, prototype, partId) ?? partReferenceValue(draft, prototype, partId, field))
            : partReferenceValue(draft, prototype, partId, field);
    // Explicit positive caps and destroyed multipliers change broken-hit behavior even when equal to a native fallback.
    const explicitRule = field === 'armorMultiplier' || (field === 'maxDamage' && typeof value === 'number' && value > 0);
    if (value === undefined || (!explicitRule && value === baseline)) delete values[field];
    else values[field] = value;
    if (Object.keys(values).length) partOverrides[partId] = values;
    else delete partOverrides[partId];
    const next: EnemyDraft = {...draft, updatedAt: now ?? Date.now()};
    if (Object.keys(partOverrides).length) next.partOverrides = partOverrides;
    else delete next.partOverrides;
    return next;
}

export function partType(profile: Pick<EnemyPartProfile, 'weakspot' | 'armored'>): EnemyPartType {
    return profile.weakspot ? 'weakspot' : profile.armored ? 'armored' : 'normal';
}

/** 一次改完部位类型：弱点与护甲互斥，两个开关在同一份草稿里一起写，撤销也只算一步。 */
export function setPartType(draft: EnemyDraft, prototype: ProfilePrototype, partId: EnemyPartId, type: EnemyPartType, now?: number): EnemyDraft {
    const weakspot = setPartValue(draft, prototype, partId, 'weakspot', type === 'weakspot', now);
    return setPartValue(weakspot, prototype, partId, 'armored', type === 'armored', now);
}

export function combatDefaults(prototype: ProfilePrototype, enemyId = sourceEnemyId(prototype, null)): EnemyCombatProfile {
    const value = vanillaEnemyField(enemyId, 'enemy.forge.enemyCombat.BackDamageMultiplier')?.value;
    if (typeof value !== 'number' || !Number.isFinite(value)) throw Error('ENEMY_VANILLA_MISSING:' + enemyId + ':BackDamageMultiplier');
    return {backDamageMultiplier: value};
}

export function combatValue(draft: EnemyDraft | null, prototype: ProfilePrototype, field: EnemyCombatValue): number {
    const value = draft?.combatOverrides?.[field];
    return typeof value === 'number' ? value : combatDefaults(prototype, sourceEnemyId(prototype, draft?.sourceVariant ?? null))[field];
}

export function setCombatValue(draft: EnemyDraft, prototype: ProfilePrototype, field: EnemyCombatValue, value: number, now?: number): EnemyDraft {
    const combatOverrides = {...(draft.combatOverrides ?? {})};
    if (value === combatDefaults(prototype, sourceEnemyId(prototype, draft.sourceVariant))[field]) delete combatOverrides[field];
    else combatOverrides[field] = value;
    const next: EnemyDraft = {...draft, updatedAt: now ?? Date.now()};
    if (Object.keys(combatOverrides).length) next.combatOverrides = combatOverrides;
    else delete next.combatOverrides;
    return next;
}

/** One authoritative projection consumed by the Gear workshop calculator and preset list. */
export function enemyPresetFromDraft(
    draft: EnemyDraft,
    prototype: ProfilePrototype,
    partIds: readonly EnemyPartId[] = enemyPartIds(prototype.id)
): EnemyPreset {
    const healthParameter = prototype.parameters.find(parameter => parameter.id === 'balancing.Health.HealthMax');
    const hp = numberOrNull(healthParameter ? draftValue(draft, healthParameter) : undefined) ?? 1;
    const parts: EnemyPart[] = partIds.map(partId => {
        const source = sourcePart(prototype.id, partId);
        const profile: EnemyPartProfile = {
            health: partValue(draft, prototype, partId, 'health'),
            damageMultiplier: partValue(draft, prototype, partId, 'damageMultiplier'),
            armorMultiplier: partValue(draft, prototype, partId, 'armorMultiplier'),
            weakspot: partValue(draft, prototype, partId, 'weakspot'),
            armored: partValue(draft, prototype, partId, 'armored'),
            weight: partValue(draft, prototype, partId, 'weight'),
            breakable: partValue(draft, prototype, partId, 'breakable'),
            maxDamage: partValue(draft, prototype, partId, 'maxDamage')
        };
        if (profile.weakspot && profile.armored) throw Error('Part ' + partId + ' cannot be both a weakspot and armored');
        return projectEnemyCombatPart(
            {
                id: partId,
                name: source?.name ?? EDITOR_PART_NAMES[partId],
                multiplier: profile.weakspot || profile.armored ? profile.damageMultiplier : 1,
                weakspot: profile.weakspot,
                weight: profile.weight,
                ...(profile.breakable ? {hp: profile.health, destroyedMultiplier: profile.armorMultiplier} : {})
            },
            {
                health: profile.health,
                breakable: profile.breakable,
                maxDamage: draft.partOverrides?.[partId]?.maxDamage,
                destroyedMultiplier: draft.partOverrides?.[partId]?.armorMultiplier
            },
            source?.maxDamage !== undefined
        );
    });
    const native = partIds.includes('core') || draft.nativeLimbOverrides !== undefined ? nativeEnemyLimbs(draft, prototype) : [];
    const nativeParts: EnemyPart[] = native.map(limb => {
        const value = nativeLimbValue(draft, limb);
        if (value.multiplier === undefined) throw Error('native-limb-multiplier-unavailable');
        // Calculator hit weights are authored modeling weights, not native damage values.
        return {
            id: nativeLimbAddress(limb.id),
            name: t('enemy.nativeLimb.name', {number: limb.id}),
            multiplier: value.multiplier,
            weakspot: value.type === 'weakspot',
            weight: 1
        };
    });
    return validateEnemyPreset({
        id: draft.id,
        name: draft.name,
        hp,
        backDamageMultiplier: combatValue(draft, prototype, 'backDamageMultiplier'),
        parts: nativeParts.length ? nativeParts : parts
    });
}

export function resetPart(draft: EnemyDraft, partId: EnemyPartId, now?: number): EnemyDraft {
    if (!draft.partOverrides?.[partId]) return draft;
    const partOverrides = structuredClone(draft.partOverrides);
    delete partOverrides[partId];
    const next: EnemyDraft = {...draft, updatedAt: now ?? Date.now()};
    if (Object.keys(partOverrides).length) next.partOverrides = partOverrides;
    else delete next.partOverrides;
    return next;
}

export function setDraftValue(draft: EnemyDraft, parameterId: string, value: JsonValue, now?: number): EnemyDraft {
    const values = {...draft.values};
    if (Object.hasOwn(draft.baseValues, parameterId) && canonicalResourceJson(value) === canonicalResourceJson(draft.baseValues[parameterId]))
        delete values[parameterId];
    else values[parameterId] = value;
    return {...draft, values, updatedAt: now ?? Date.now()};
}

/** Replace the authored look through the same validation boundary used by save/export. Generation tools use this
 * instead of constructing the Forge profile blocks themselves. */
export function setDraftAppearance(draft: EnemyDraft, appearance: EnemyAppearance, ownModel: string, now?: number): EnemyDraft {
    const value = structuredClone(appearance),
        issues = appearanceIssues(
            value,
            ownModel,
            Object.hasOwn(draft.values, CUSTOMIZATION_ID) ? draft.values[CUSTOMIZATION_ID] : draft.baseValues[CUSTOMIZATION_ID]
        );
    if (issues.length) throw Error('DRAFT_APPEARANCE:' + issues.join('; '));
    return {...draft, appearance: value, updatedAt: now ?? Date.now()};
}

export function resetParameter(draft: EnemyDraft, parameterId: string, now?: number): EnemyDraft {
    if (!Object.hasOwn(draft.values, parameterId)) return draft;
    const values = {...draft.values};
    delete values[parameterId];
    return {...draft, values, updatedAt: now ?? Date.now()};
}

/** 删掉或恢复一个原版部位；列表保持固定顺序，空了就整个去掉。 */
/** 一组动作换成 `action`（动作库里的动画，或游戏片段 {game:{enemy,clip}}）；null 换回游戏自己的。 */
export function setDraftAction(draft: EnemyDraft, slot: EnemyActionSlot, action: EnemyActionChoice | null, now: number): EnemyDraft {
    const problems = action ? enemyActionProblems({[slot]: action}) : [];
    if (problems.length) throw Error('DRAFT_ACTION:' + problems.join('; '));
    const {[slot]: _cleared, ...rest} = draft.actions ?? {},
        actions = action ? {...rest, [slot]: structuredClone(action)} : rest;
    const next: EnemyDraft = {...draft, updatedAt: now, actions};
    if (!Object.keys(actions).length) delete next.actions;
    return next;
}

export function setPartRemoved(draft: EnemyDraft, part: EnemyRemovablePart, removed: boolean, now: number): EnemyDraft {
    const kept = new Set(draft.removedParts ?? []);
    if (removed) kept.add(part);
    else kept.delete(part);
    const next: EnemyDraft = {...draft, updatedAt: now},
        list = ENEMY_REMOVABLE_PARTS.filter(id => kept.has(id));
    if (list.length) next.removedParts = list;
    else delete next.removedParts;
    return next;
}
/** 不存在了的原版部位（不画、无影子、不受击）：作者删掉的，加上被挂件顶替的。隐形只管画不画，不在这里。 */
export const enemyGoneParts = (draft: Pick<EnemyDraft, 'removedParts' | 'appearance'>): string[] => [
    ...(draft.removedParts ?? []),
    ...(draft.appearance?.attachments ?? []).flatMap(row => (row.replaces ? [row.replaces] : []))
];

/** 模型骨骼 → 人形区域。GTFO 的 humanoid 骨架使用稳定的 Left/Right + Arm/Leg 命名。 */
export function enemyBoneRegion(name: string): EnemyLimbRegion {
    const value = name.toLowerCase();
    if (value.includes('left') && /(shoulder|arm|hand)/.test(value)) return 'leftArm';
    if (value.includes('right') && /(shoulder|arm|hand)/.test(value)) return 'rightArm';
    if (value.includes('left') && /(leg|foot|toe)/.test(value)) return 'leftLeg';
    if (value.includes('right') && /(leg|foot|toe)/.test(value)) return 'rightLeg';
    if (/head|neck|jaw|mandible|mouth/.test(value)) return 'head';
    return 'torso';
}
/** 预览区域 → 部位行：模型点选、视口悬停与导出检查共用同一条反向映射；没有 torso 的骨架取第一个非头部部位。 */
export function enemyPartForRegion<T extends string>(region: string | null | undefined, partIds: readonly T[]): T | null {
    if (!partIds.length) return null;
    if (region && partIds.includes(region as T)) return region as T;
    if (region === 'shell' && partIds.includes('torso' as T)) return 'torso' as T;
    if (region === 'head' && partIds.includes('head' as T)) return 'head' as T;
    return partIds.includes('torso' as T) ? ('torso' as T) : (partIds.find(id => id !== 'head') ?? partIds[0]!);
}
/** 挂在已删部位上的附加物（挂点骨骼所在的部位被删了）：挂点没了，作者要改挂到别处。没有人形骨架（有 core）的敌人不按骨骼分部位。 */
export function enemyAttachmentsOnRemoved(
    draft: Pick<EnemyDraft, 'removedParts' | 'appearance'>,
    partIds: readonly string[]
): {row: EnemyModelAttachment; part: string}[] {
    const removed = draft.removedParts ?? [];
    if (!removed.length || partIds.includes('core')) return [];
    return (draft.appearance?.attachments ?? []).flatMap(row => {
        const bone = row.host.childPath.at(-1),
            host = bone ? enemyPartForRegion(enemyBoneRegion(bone), partIds) : null;
        const part = removed.find(value => value === host);
        return part ? [{row, part}] : [];
    });
}

export function resetAll(draft: EnemyDraft, now?: number): EnemyDraft {
    if (!editedCount(draft)) return draft;
    const next: EnemyDraft = {...draft, values: {}, updatedAt: now ?? Date.now()};
    delete next.partOverrides;
    delete next.nativeLimbOverrides;
    delete next.removedParts;
    delete next.combatOverrides;
    delete next.appearance;
    delete next.forgeFields;
    delete next.spawningAttacks;
    delete next.sounds;
    delete next.actions;
    delete next.spawnRequirements;
    delete next.behaviors;
    return next;
}

interface DraftIssue {
    parameterId: string;
    code: string;
    detail: string;
}

const SIZE_RANGE_ID = 'enemyData.ModelDatas[0].SizeRange';
/** 原生数据拿它们当除数、半径或缩放，零或负数不是一个能运行的敌人：检查里直接拦，并说清楚是哪一项。 */
const NATIVE_INFEASIBLE: Readonly<Record<string, string>> = {
    'balancing.Health.HealthMax': 'enemy.infeasible.healthMax',
    'balancing.EnemyCollisionRadius': 'enemy.infeasible.collisionRadius',
    [SIZE_RANGE_ID]: 'enemy.infeasible.sizeRange'
};

function hasEnemyDraftShape(value: unknown): value is EnemyDraft {
    if (!isRecord(value) || value.format !== DRAFT_FORMAT || value.version !== DRAFT_VERSION) return false;
    if (
        typeof value.id !== 'string' ||
        typeof value.name !== 'string' ||
        typeof value.prototypeId !== 'string' ||
        typeof value.profileFormat !== 'string' ||
        typeof value.profileGameRevision !== 'string'
    )
        return false;
    if (!isRecord(value.baseValues) || !isRecord(value.values) || typeof value.createdAt !== 'number' || typeof value.updatedAt !== 'number') return false;
    const source = value.sourceVariant;
    if (source === null) return true;
    return isRecord(source) && ['enemyIdText', 'name', 'balancingIdText', 'movementId', 'behaviorId'].every(key => typeof source[key] === 'string');
}

/** 读不出这份敌人作品的具体原因，已写成当前语言，作品库原样显示。 */
export class EnemyDraftReadError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'EnemyDraftReadError';
    }
}

/** Only the current draft format crosses into the editor; opening never rewrites authored values. */
export function readEnemyDraft(value: unknown, profile: EnemyProfile, _catalog?: ForgeContentCatalog): EnemyDraft {
    if (isRecord(value)) {
        if (value.format !== DRAFT_FORMAT || value.version !== DRAFT_VERSION)
            throw new EnemyDraftReadError(t('enemy.unreadable.draftFormat', {format: String(value.format), version: String(value.version)}));
        if (!isCurrentEnemyDraftHeader(value)) throw new EnemyDraftReadError(t('enemy.unreadable.retiredFormat'));
        if (value.profileFormat !== profile.format || value.profileGameRevision !== profile.gameRevision)
            throw new EnemyDraftReadError(t('enemy.unreadable.gameRevision', {saved: String(value.profileGameRevision), current: profile.gameRevision}));
    }
    if (!hasEnemyDraftShape(value)) throw new EnemyDraftReadError(t('enemy.unreadable.shape'));
    const result = validateDraft(value, profile);
    if (!result.valid)
        throw Error(
            'Invalid enemy project: ' +
                result.issues
                    .slice(0, 3)
                    .map(issue => issue.code + ': ' + issue.detail)
                    .join('; ')
        );
    return value;
}

/** The appearance's problems against the game's `appearance` reader and the vanilla model list, or none. */
function appearanceIssues(appearance: unknown, ownModel: string, customization?: unknown): string[] {
    if (!isRecord(appearance)) return ['appearance is not an object'];
    const issues: string[] = [];
    const extra = Object.keys(appearance).find(
        key => !['parts', 'materials', 'attachments', 'glowColor', 'glowTransition', 'pulses', 'materialFloats', 'placement', 'looks'].includes(key)
    );
    if (extra) issues.push('unknown appearance key ' + extra);
    if (appearance.looks !== undefined) {
        const looks = appearance.looks,
            seen = new Set<string>();
        if (!Array.isArray(looks) || !looks.length) issues.push('looks must list at least one target');
        else
            for (const row of looks) {
                if (!isRecord(row) || typeof row.target !== 'string' || !(ENEMY_LOOK_TARGETS as readonly string[]).includes(row.target)) {
                    issues.push('looks names an unknown target');
                    continue;
                }
                if (seen.has(row.target)) issues.push('looks names ' + row.target + ' twice');
                seen.add(row.target);
                const {target, ...look} = row;
                try {
                    validateModelPartAppearance(look);
                } catch (error) {
                    issues.push('looks ' + target + ': ' + errorMessage(error));
                    continue;
                }
                if (target === 'full' && look.glow !== undefined) issues.push('looks full has colour only; the whole enemy glow is glowColor');
            }
    }
    if (!Object.keys(appearance).length) issues.push('appearance is empty');
    for (const key of ['parts', 'materials'] as const) {
        const list = appearance[key];
        if (list === undefined) continue;
        if (!Array.isArray(list) || !list.length || list.length > ENEMY_APPEARANCE_REGIONS.length) {
            issues.push(key + ' must list 1–7 regions');
            continue;
        }
        const seen = new Set<string>();
        for (const entry of list) {
            if (
                !isRecord(entry) ||
                Object.keys(entry).some(field => field !== 'region' && field !== 'model') ||
                typeof entry.region !== 'string' ||
                !(ENEMY_APPEARANCE_REGIONS as readonly string[]).includes(entry.region) ||
                typeof entry.model !== 'string'
            ) {
                issues.push(key + ' entry must be {region, model}');
                continue;
            }
            if (seen.has(entry.region)) issues.push(key + ' names region ' + entry.region + ' twice');
            seen.add(entry.region);
            if (!isCoreSkeletonModel(entry.model)) issues.push(`${key} ${entry.region}: ${entry.model} is not a vanilla model with the 19 core bones`);
        }
        if (!isCoreSkeletonModel(ownModel)) issues.push(`${key}: this enemy's own model cannot be assembled from parts`);
    }
    if (appearance.attachments !== undefined)
        try {
            readModelAttachments(appearance.attachments, 'enemy');
        } catch (error) {
            issues.push(errorMessage(error));
        }
    if (
        appearance.glowColor !== undefined &&
        (!Array.isArray(appearance.glowColor) || ![3, 4].includes(appearance.glowColor.length) || !appearance.glowColor.every(isFiniteNumber))
    )
        issues.push('glowColor must be three or four finite numbers');
    if (appearance.glowTransition !== undefined) {
        if (enemyNumberProblem(GLOW_TRANSITION_RULE(), appearance.glowTransition))
            issues.push('glowTransition must be a finite number of seconds, zero or more');
        if (appearance.glowColor === undefined) issues.push('glowTransition needs glowColor');
    }
    if (appearance.pulses !== undefined) {
        if (!Array.isArray(appearance.pulses) || !appearance.pulses.length) issues.push('pulses must list at least one entry');
        else
            for (const [index, pulse] of appearance.pulses.entries()) {
                const at = 'pulse ' + (index + 1);
                if (
                    !isRecord(pulse) ||
                    Object.keys(pulse).some(key => !['color', 'pattern', 'duration', 'modes', 'alwaysPulse', 'keepOnDead', 'randomizeTime'].includes(key))
                ) {
                    issues.push(at + ' has unknown keys');
                    continue;
                }
                if (!Array.isArray(pulse.color) || pulse.color.length !== 3 || !pulse.color.every(isFiniteNumber))
                    issues.push(at + ' color must be three finite numbers');
                const pattern = typeof pulse.pattern === 'string' ? glowPatternProblem(pulse.pattern) : 'empty';
                if (pattern) issues.push(at + ' pattern: ' + pattern);
                if (enemyNumberProblem(PULSE_DURATION_RULE(), pulse.duration))
                    issues.push(at + ' duration must be a finite number of seconds greater than zero');
                if (
                    !Array.isArray(pulse.modes) ||
                    !pulse.modes.length ||
                    new Set(pulse.modes).size !== pulse.modes.length ||
                    !pulse.modes.every(mode => (ENEMY_PULSE_MODES() as readonly unknown[]).includes(mode))
                )
                    issues.push(at + ' modes must name at least one of ' + ENEMY_PULSE_MODES().join('/'));
                for (const key of ['alwaysPulse', 'keepOnDead', 'randomizeTime'] as const)
                    if (pulse[key] !== undefined && pulse[key] !== true) issues.push(at + ' ' + key + ' is written only when on');
            }
    }
    if (appearance.materialFloats !== undefined) {
        if (!Array.isArray(appearance.materialFloats) || !appearance.materialFloats.length) issues.push('materialFloats must list at least one entry');
        else {
            const names = new Set<string>();
            for (const entry of appearance.materialFloats) {
                if (
                    !isRecord(entry) ||
                    Object.keys(entry).some(key => key !== 'name' && key !== 'value') ||
                    typeof entry.name !== 'string' ||
                    !entry.name.trim() ||
                    entry.name !== entry.name.trim() ||
                    entry.name.length > MAX_MATERIAL_NAME() ||
                    typeof entry.value !== 'number' ||
                    !Number.isFinite(entry.value)
                ) {
                    issues.push('materialFloats entry must be {name, value} with a trimmed name and a finite value');
                    continue;
                }
                if (names.has(entry.name)) issues.push('materialFloats names ' + entry.name + ' twice');
                names.add(entry.name);
            }
        }
    }
    if (appearance.placement !== undefined) {
        if (!isRecord(appearance.placement)) issues.push('placement is not an object');
        else
            for (const [region, local] of Object.entries(appearance.placement)) {
                if (!(ENEMY_PLACEMENT_TARGETS as readonly string[]).includes(region)) {
                    issues.push('placement names unknown region ' + region);
                    continue;
                }
                try {
                    validateResourceTransform(local as ResourceTransform);
                } catch (error) {
                    issues.push('placement ' + region + ': ' + errorMessage(error));
                }
            }
    }
    if (!issues.length) issues.push(...enemyAppearanceCompatibilityIssues(appearance as EnemyAppearance, customization));
    return issues;
}

// 校验只覆盖草稿自身的可判定问题：未知原型、未知或只读字段、与原始值形状不符的输入。
// 不检查游戏语义（没有托管程序集与运行时验证，E1 不做这种声称）。
export function validateDraft(draft: EnemyDraft, profile: EnemyProfile): {valid: boolean; issues: DraftIssue[]} {
    const issues: DraftIssue[] = [];
    try {
        canonicalResourceJson(draft);
    } catch (error) {
        return {valid: false, issues: [{parameterId: '', code: 'DRAFT_JSON', detail: errorMessage(error)}]};
    }
    if (!draft || typeof draft !== 'object' || draft.format !== DRAFT_FORMAT || draft.version !== DRAFT_VERSION) {
        return {valid: false, issues: [{parameterId: '', code: 'DRAFT_FORMAT', detail: String(draft && draft.format)}]};
    }
    if (typeof draft.name !== 'string' || !draft.name.trim()) issues.push({parameterId: '', code: 'DRAFT_NAME', detail: ''});
    if (!Number.isSafeInteger(draft.createdAt) || draft.createdAt < 0 || !Number.isSafeInteger(draft.updatedAt) || draft.updatedAt < draft.createdAt)
        issues.push({parameterId: '', code: 'DRAFT_TIMESTAMP', detail: ''});
    const known = new Set([
        'sounds',
        'actions',
        'format',
        'version',
        'id',
        'name',
        'prototypeId',
        'sourceVariant',
        'profileFormat',
        'profileGameRevision',
        'baseValues',
        'values',
        'createdAt',
        'updatedAt',
        'appearance',
        'partOverrides',
        'nativeLimbOverrides',
        'removedParts',
        'combatOverrides',
        'forgeFields',
        'spawningAttacks',
        'behaviors',
        'spawnRequirements',
        'origin',
        'previewShot',
        'contentIds'
    ]);
    if (draft.previewShot !== undefined && !isWorkPreviewShot(draft.previewShot))
        issues.push({parameterId: 'previewShot', code: 'DRAFT_PREVIEW_SHOT', detail: ''});
    if (draft.contentIds !== undefined && !isWorkContentIds(draft.contentIds)) issues.push({parameterId: 'contentIds', code: 'DRAFT_CONTENT_IDS', detail: ''});
    if (draft.origin !== undefined)
        try {
            workOriginSchema.parse(draft.origin);
        } catch (error) {
            issues.push({parameterId: 'origin', code: 'DRAFT_PUBLICATION_SOURCE', detail: errorMessage(error)});
        }
    if (draft.sounds !== undefined)
        for (const problem of enemySoundProblems(draft.sounds)) issues.push({parameterId: 'sounds', code: 'DRAFT_SOUND', detail: problem});
    if (draft.actions !== undefined)
        for (const problem of enemyActionProblems(draft.actions)) issues.push({parameterId: 'actions', code: 'DRAFT_ACTION', detail: problem});
    if (draft.spawnRequirements !== undefined)
        try {
            spawnRequirementsSchema.parse(draft.spawnRequirements);
        } catch (error) {
            issues.push({parameterId: 'spawnRequirements', code: 'DRAFT_SPAWN_REQUIREMENTS', detail: errorMessage(error)});
        }
    // 挂错宿主的行为存不进来；还没做完的行为（后面没接动作、必填输入没填）照样能存，检查与导出拦它。
    if (draft.behaviors !== undefined)
        try {
            for (const {document} of readBehaviorLibrary(draft.behaviors).definitions) {
                const misfit = behaviorHostMisfit(document, {kind: 'enemy'});
                if (misfit && misfit.code !== 'no-action')
                    issues.push({
                        parameterId: 'behaviors',
                        code: 'DRAFT_BEHAVIOR',
                        detail: behaviorHostMisfitText(behaviorHostMisfitParams(misfit, document, draft.name))
                    });
            }
        } catch (error) {
            issues.push({
                parameterId: 'behaviors',
                code: 'DRAFT_BEHAVIOR',
                detail: error instanceof BehaviorDocumentReadError ? behaviorDocumentReadFailureText(error.context) : errorMessage(error)
            });
        }
    for (const key of Object.keys(draft)) if (!known.has(key)) issues.push({parameterId: key, code: 'DRAFT_UNKNOWN_FIELD', detail: key});
    for (const problem of enemyForgeProblems(draft.forgeFields))
        issues.push({
            parameterId: 'forgeFields',
            code: 'DRAFT_FORGE_FIELD',
            detail: problem.code === 'controller-overrides' ? t('enemy.invalidControllerFormat') : problem.path + ': ' + problem.code
        });
    if (typeof draft.id !== 'string' || !draft.id.trim()) issues.push({parameterId: '', code: 'DRAFT_ID', detail: ''});
    if (draft.profileFormat !== profile.format || draft.profileGameRevision !== profile.gameRevision)
        issues.push({parameterId: '', code: 'DRAFT_PROFILE_MISMATCH', detail: ''});
    if (
        !draft.values ||
        typeof draft.values !== 'object' ||
        Array.isArray(draft.values) ||
        !draft.baseValues ||
        typeof draft.baseValues !== 'object' ||
        Array.isArray(draft.baseValues)
    ) {
        return {valid: false, issues: [...issues, {parameterId: '', code: 'DRAFT_VALUES', detail: ''}]};
    }
    const prototype = prototypeById(profile, draft.prototypeId);
    if (!prototype) {
        issues.push({parameterId: '', code: 'DRAFT_UNKNOWN_PROTOTYPE', detail: String(draft.prototypeId)});
        return {valid: issues.length === 0, issues};
    }
    const abilityParameter = prototype.parameters.find(row => row.id === ABILITIES_ID),
        abilityValue = abilityParameter ? draftValue(draft, abilityParameter) : [];
    const abilities = (Array.isArray(abilityValue) ? abilityValue : []) as unknown as import('./enemy-authoring-reference.ts').NativeEnemyAbility[];
    for (const problem of enemySpawningProblems(draft.spawningAttacks, abilities))
        issues.push({
            parameterId: 'spawningAttacks',
            code: 'DRAFT_SPAWNING_ATTACK',
            detail: problem.name ? t('enemy.spawning.missing', {name: problem.name}) : problem.path + ': ' + problem.code
        });
    // 游戏绑不上这只敌人的身体（不是人形、骨架对不上），动作在这里就拒绝，原因码就是游戏端的拒绝码，依据与游戏同一份事实（enemy-actions.ts）。
    const actionRefusal = enemyActionCatalog(prototype.actions).refusal;
    if (draft.actions !== undefined && actionRefusal) issues.push({parameterId: 'actions', code: actionRefusal, detail: enemyActionRefusalText(actionRefusal)});
    const knownVariant = draft.sourceVariant === null || prototype.variants.some(entry => entry.enemyIdText === draft.sourceVariant?.enemyIdText);
    for (const {} of nativeLimbOverrideProblems(draft, prototype))
        issues.push({parameterId: 'nativeLimbOverrides', code: 'DRAFT_PART_VALUE', detail: t('enemy.nativeLimb.invalidSaved')});
    if (draft.removedParts !== undefined) {
        const available = new Set<string>(enemyPartIds(prototype.id));
        if (
            !Array.isArray(draft.removedParts) ||
            !draft.removedParts.length ||
            draft.removedParts.some((part, index) => !isRemovablePart(part) || !available.has(part) || draft.removedParts!.indexOf(part) !== index)
        )
            issues.push({parameterId: 'removedParts', code: 'DRAFT_PART_VALUE', detail: t('enemy.removedParts.invalidSaved')});
    }
    const allowed = knownVariant ? draftEditableIds(prototype, draft.sourceVariant) : new Set(editableParameters(prototype).map(parameter => parameter.id));
    for (const key of Object.keys(draft.values))
        if (!prototype.parameters.some(parameter => parameter.id === key)) issues.push({parameterId: key, code: 'DRAFT_UNKNOWN_OVERRIDE', detail: key});
    for (const key of Object.keys(draft.baseValues)) if (!allowed.has(key)) issues.push({parameterId: key, code: 'DRAFT_UNKNOWN_BASE', detail: key});
    for (const key of allowed) if (!Object.hasOwn(draft.baseValues, key)) issues.push({parameterId: key, code: 'DRAFT_MISSING_BASE', detail: key});
    if (draft.sourceVariant !== null) {
        const variant = prototype.variants.find(entry => entry.enemyIdText === draft.sourceVariant?.enemyIdText);
        if (
            !variant ||
            draft.sourceVariant.name !== variant.name ||
            draft.sourceVariant.balancingIdText !== variant.balancingIdText ||
            draft.sourceVariant.movementId !== String(variant.movementId) ||
            draft.sourceVariant.behaviorId !== String(variant.behaviorId) ||
            Object.keys(draft.sourceVariant).some(
                key => !['enemyIdText', 'name', 'balancingIdText', 'movementId', 'behaviorId', 'sameModelPrefab', 'modelCustomization'].includes(key)
            ) ||
            (draft.sourceVariant.sameModelPrefab !== undefined && draft.sourceVariant.sameModelPrefab !== variant.sameModelPrefab) ||
            (draft.sourceVariant.modelCustomization !== undefined && draft.sourceVariant.modelCustomization !== variant.modelCustomization)
        ) {
            issues.push({parameterId: '', code: 'DRAFT_VARIANT_SOURCE', detail: ''});
        }
    }
    if (draft.partOverrides !== undefined) {
        const numericFields = new Set<EnemyPartValue>(ENEMY_PART_NUMERIC_VALUES),
            booleanFields = new Set<EnemyPartValue>(ENEMY_PART_BOOLEAN_VALUES);
        if (!draft.partOverrides || typeof draft.partOverrides !== 'object' || Array.isArray(draft.partOverrides))
            issues.push({parameterId: 'partOverrides', code: 'DRAFT_PARTS', detail: ''});
        else
            for (const [partId, values] of Object.entries(draft.partOverrides)) {
                if (!(ENEMY_PART_IDS as readonly string[]).includes(partId) || !values || typeof values !== 'object' || Array.isArray(values)) {
                    issues.push({parameterId: 'partOverrides.' + partId, code: 'DRAFT_PARTS', detail: partId});
                    continue;
                }
                for (const [field, value] of Object.entries(values)) {
                    const id = field as EnemyPartValue,
                        valid = numericFields.has(id) ? enemyPartNumberValid(id, value) : booleanFields.has(id) && typeof value === 'boolean';
                    if (!valid) issues.push({parameterId: 'partOverrides.' + partId + '.' + field, code: 'DRAFT_PART_VALUE', detail: String(value)});
                }
            }
    }
    if (draft.combatOverrides !== undefined) {
        if (!draft.combatOverrides || typeof draft.combatOverrides !== 'object' || Array.isArray(draft.combatOverrides))
            issues.push({parameterId: 'combatOverrides', code: 'DRAFT_COMBAT', detail: ''});
        else
            for (const [field, value] of Object.entries(draft.combatOverrides))
                if (
                    !(ENEMY_COMBAT_VALUES as readonly string[]).includes(field) ||
                    enemyNumberProblem(enemyNumberRule(enemyField('enemy.forge.enemyCombat.BackDamageMultiplier')), value)
                )
                    issues.push({parameterId: 'combatOverrides.' + field, code: 'DRAFT_COMBAT_VALUE', detail: String(value)});
    }
    if (draft.appearance !== undefined && knownVariant) {
        for (const detail of appearanceIssues(
            draft.appearance,
            draftModelFile(draft, prototype),
            Object.hasOwn(draft.values, CUSTOMIZATION_ID) ? draft.values[CUSTOMIZATION_ID] : draft.baseValues[CUSTOMIZATION_ID]
        ))
            issues.push({parameterId: 'appearance', code: 'DRAFT_APPEARANCE', detail});
    }
    const seed = createDraft({
        profile,
        prototypeId: prototype.id,
        variant: draft.sourceVariant === null ? null : prototype.variants.find(entry => entry.enemyIdText === draft.sourceVariant?.enemyIdText) || null,
        id: 'validation',
        now: 0
    });
    for (const key of allowed)
        if (Object.hasOwn(draft.baseValues, key) && canonicalResourceJson(seed.baseValues[key]) !== canonicalResourceJson(draft.baseValues[key]))
            issues.push({parameterId: key, code: 'DRAFT_BASE_SOURCE', detail: key});
    for (const parameter of prototype.parameters) {
        const edited = Object.hasOwn(draft.values, parameter.id);
        if (!edited && !allowed.has(parameter.id)) continue;
        if (!allowed.has(parameter.id)) {
            issues.push({parameterId: parameter.id, code: 'DRAFT_READONLY_FIELD', detail: parameter.state});
            continue;
        }
        const kind = editKind(parameter.valueShape);
        const value = draftValue(draft, parameter) ?? parameter.value;
        if (kind === 'bool') {
            if (typeof value !== 'boolean') issues.push({parameterId: parameter.id, code: 'DRAFT_SHAPE_BOOL', detail: String(value)});
            continue;
        }
        if (kind === 'number') {
            const rule = openedNumberIssue(parameter.id, value);
            if (!Number.isFinite(value)) issues.push({parameterId: parameter.id, code: 'DRAFT_SHAPE_NUMBER', detail: String(value)});
            else if (parameter.id === ENEMY_MATERIAL_ID && !enemyMaterialChoices(profile).some(choice => choice.material === value))
                issues.push({parameterId: parameter.id, code: 'DRAFT_VANILLA_CHOICE', detail: String(value)});
            else if (rule)
                issues.push({
                    parameterId: parameter.id,
                    code: 'DRAFT_LIMIT_RANGE',
                    detail: NATIVE_INFEASIBLE[parameter.id] ? t(NATIVE_INFEASIBLE[parameter.id]!) : rule
                });
            continue;
        }
        if (kind === 'abilities') {
            for (const detail of abilityListIssues(value)) issues.push({parameterId: parameter.id, code: 'DRAFT_ABILITY', detail});
            continue;
        }
        if (kind === 'controllers') {
            // 至少选一种姿态：游戏出生时从选中的里面选，一个都没有就没得选。
            if (typeof value !== 'number' || !Number.isInteger(value) || (value & enemyControllerBits(parameter.id)) === 0)
                issues.push({parameterId: parameter.id, code: 'DRAFT_SHAPE_CONTROLLERS', detail: String(value)});
            continue;
        }
        if (kind === 'choice') {
            const editor = nativeEnemyField(parameter.id)!.editor;
            const valid = editor.options
                ? typeof value === typeof parameter.value && editor.options.some(option => option.value === String(value))
                : editor.optionsSource === 'vanilla'
                  ? nativeParameterChoices(profile, parameter.id).some(choice => choice.value === value)
                  : isVanillaChoice(parameter, value);
            if (!valid) issues.push({parameterId: parameter.id, code: 'DRAFT_VANILLA_CHOICE', detail: JSON.stringify(value)});
            continue;
        }
        if (kind === 'range') {
            // 原生的 {Min, Max} 只要两个有限数；下限大于上限时游戏照样在两者之间取值，只在界面上提示。
            if (
                !isRecord(value) ||
                typeof value.Min !== 'number' ||
                typeof value.Max !== 'number' ||
                !Number.isFinite(value.Min) ||
                !Number.isFinite(value.Max) ||
                Object.keys(value).some(key => !['Min', 'Max'].includes(key))
            )
                issues.push({parameterId: parameter.id, code: 'DRAFT_SHAPE_RANGE', detail: JSON.stringify(value)});
            continue;
        }
        if (kind === 'vector2' || kind === 'vector3') {
            const axes = vectorAxes[kind];
            if (!isRecord(value)) {
                issues.push({parameterId: parameter.id, code: 'DRAFT_SHAPE_VECTOR', detail: JSON.stringify(value)});
                continue;
            }
            const keys = Object.keys(value);
            if (
                keys.length !== axes.length ||
                keys.some(key => !axes.includes(key)) ||
                axes.some(axis => typeof value[axis] !== 'number' || !Number.isFinite(value[axis]))
            ) {
                issues.push({parameterId: parameter.id, code: 'DRAFT_SHAPE_VECTOR', detail: JSON.stringify(value)});
                continue;
            }
            // 原生 Vector 每个分量是浮点：有限即可。体型区间超出原版、下限大于上限都只在界面上提示；体型倍数为零或负数时模型缩没了，游戏不收。
            if (parameter.id === SIZE_RANGE_ID && axes.some(axis => (value[axis] as number) <= 0))
                issues.push({parameterId: parameter.id, code: 'DRAFT_LIMIT_RANGE', detail: t(NATIVE_INFEASIBLE[SIZE_RANGE_ID]!)});
            continue;
        }
        issues.push({parameterId: parameter.id, code: 'DRAFT_SHAPE_UNSUPPORTED', detail: parameter.valueShape});
    }
    if (!issues.length)
        try {
            enemyPresetFromDraft(draft, prototype);
        } catch (error) {
            issues.push({parameterId: 'partOverrides', code: 'DRAFT_WEAPON_PRESET', detail: errorMessage(error)});
        }
    return {valid: issues.length === 0, issues};
}

// 影响面直接来自 E0 记录的共享块成员：说明“改这些字段会同时改变哪些敌人”，不改动任何原版块。

interface PrototypeChoice {
    id: string;
    displayName: string;
    nativeName: string;
    healthMax: number | null;
    weakspotDamageMulti: number | null;
    variantCount: number;
    editableCount: number;
    readOnlyCount: number;
}

export function prototypeChoices(profile: EnemyProfile): PrototypeChoice[] {
    return profile.prototypes.map(prototype => ({
        id: prototype.id,
        displayName: prototype.displayName,
        nativeName: prototype.native?.primaryEnemyName || '',
        healthMax: numberOrNull(nativeValue(prototype, 'balancing.Health.HealthMax')),
        weakspotDamageMulti: numberOrNull(nativeValue(prototype, 'balancing.Health.WeakspotDamageMulti')),
        variantCount: prototype.variants.length,
        editableCount: editableParameters(prototype).length,
        readOnlyCount: prototype.parameters.filter(parameter => parameter.state === VIEW_STATE).length
    }));
}
