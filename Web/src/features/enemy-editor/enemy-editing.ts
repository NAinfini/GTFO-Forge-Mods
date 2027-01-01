// 敌人工坊里「改这只敌人」的全部动作：每一个都是编辑器外壳里的一笔编辑（同一条撤销历史），连续拖动或输入
// 同一个字段并成一笔。选中的部位就是外壳的选中（撤销时一起回来，Esc 清掉）；指着哪个部位、全局搜索框里的字、
// 哪一格输入不合法只是界面状态，不进作品。
import type {CustomSound} from '../../forge/custom-sound.ts';
import type {EnemySoundSlot} from '../../forge/enemy/enemy-sounds.ts';
import type {EnemyActionChoice, EnemyActionSlot} from '../../forge/enemy/enemy-actions.ts';
import type {InspectorPageId} from '../../shared/editor/inspector.tsx';
import type {EditorContext} from '../../shared/editor/definition.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {enemyFieldText, nativeEnemyField} from '../../forge/enemy/enemy-fields.ts';
import {ENEMY_GROUPS, panelGroup, soundField, type EnemyGroup} from '../../forge/enemy/enemy-groups.ts';
import type {JsonValue} from '../../forge/contracts.ts';
import {deepCopyForgeJson, isRecord, errorMessage, jsonEqual} from '../../forge/json.ts';
import type {ResourceTransform} from '../../forge/resource-contracts.ts';
import {enemyAttachmentLimbs} from '../../forge/model-assembly.ts';
import type {EnemyModelAttachment, EnemyModelHost, EnemyReplaceablePart, ModelAttachmentSource} from '../../forge/model-assembly.ts';
import type {mountEnemyPreview} from './enemy-editor-preview.ts';
import type {EnemyAttachmentFit} from '../../forge/enemy/commands/enemy-command-context.ts';
import {flattenComposedModel, validateModelPartAppearance, type ModelPartAppearance} from '../../forge/composed-model.ts';
import {validateResourceTransform} from '../../forge/resource-schema.ts';
import {notify} from '../../shared/ui/toast.tsx';
import {enemyForgeFields, type EnemyAbilityParameterGroup, type EnemyForgeValue, type EnemyForgeScalar} from '../../forge/enemy/enemy-forge-fields.ts';
import {
    automaticEnemySpawnSpace,
    combatDefaults,
    draftEditableIds,
    draftModelFile,
    draftValue,
    editKind,
    ENEMY_LIMB_REGIONS,
    ENEMY_MATERIAL_ID,
    enemyBodyLook,
    enemyLookOf,
    prototypeById,
    isRemovablePart,
    enemyGoneParts,
    enemyAttachmentsOnRemoved,
    enemyBoneRegion,
    enemyPartForRegion,
    type EnemyAppearanceRegion,
    type EnemyCombatValue,
    type EnemyDraft,
    type EnemyGlowPulse,
    type EnemyLookTarget,
    type EnemyMaterialFloat,
    type EnemyPartId,
    type EnemyPartNumericValue,
    type EnemyPartType,
    type EnemyPartValue,
    type EnemyPlacementTarget,
    type EnemyRemovablePart,
    type ProfilePrototype
} from '../../forge/enemy/enemy-editor-model.ts';
import {
    abilityGroupsOf,
    abilitySelectionIds,
    droppedAbilityGroups,
    sameAttack,
    type AbilityUndo,
    type AttackReach
} from '../../forge/enemy/enemy-attack-list.ts';
import {enemyCommands, runEnemyCommand} from '../../forge/enemy/commands/enemy-commands.ts';
import type {EnemyCommandEnv} from '../../forge/enemy/commands/enemy-command-context.ts';
import {CommandFailure, type CommandResult} from '../../forge/lib/page-commands.ts';
import {loadModelPartsLibrary} from '../../forge/model-parts-library.ts';
import {listComposedModels} from '../../shared/storage/composed-models.ts';
import {resolveModelSource} from '../../shared/editor/model-source-picker.tsx';
import {behaviorToMount} from '../logic/behavior-sources.ts';
import {loadAudioNames} from '../audio/audio-names.ts';
import {vanillaEnemyField, vanillaNativeRow} from '../../forge/vanilla-values.ts';
import {resolvedMaterialModel, enemyEntryForModel} from './enemy-appearance-resolution.ts';
import {enemyMaterialProperties} from './enemy-material-properties.ts';
import {appearanceModelName, choiceOptions, enemyBlockName, hitMaterialOptions} from './enemy-choice-labels.ts';
import {hostRequest} from '../glance/hosted-behaviors.ts';
import {documentKeyId} from '../../shared/storage/document-store.ts';
import {templateChoice} from '../logic/behavior-fit.ts';
import {forgeTemplates} from '../logic/template-catalog.ts';
import {
    ABILITIES_ID,
    DETECTION_ABILITY,
    draftInvisible,
    invisibleByCustomization,
    isCoreSkeletonModel,
    sourceEnemyId
} from '../../forge/enemy/enemy-authoring-fields.ts';
import type {NativeEnemyAbility} from '../../forge/enemy/enemy-authoring-reference.ts';
import type {EnemyVisualEntry} from '../../forge/enemy/enemy-visual-library.ts';
import {
    appearanceRegionModel,
    editEnemyAppearance,
    enemyPreviewSources,
    ownPlacement,
    visualModelFile,
    type EnemyPreviewScene
} from './enemy-appearance-sources.ts';
import {ENEMY_PROPORTION_BONES, enemyPartRegion, type EnemyPreviewRegion, type EnemyProportions} from './enemy-editor-hover.ts';
import {enemyPartIdsFor, type EnemySources, type EnemyWorkspace} from './enemy-workspace.ts';
import {nativeEnemyLimbCount, nativeEnemyLimbs, type NativeEnemyLimbOverride, type NativeEnemyLimbType} from '../../forge/enemy/enemy-native-limbs.ts';
import {type EnemySpawningAttack} from '../../forge/enemy/enemy-spawning.ts';
import {enemySourceStamp} from '../../forge/enemy/enemy-source.ts';
import {bytesToBase64} from '../../forge/base64.ts';
import {sha256Bytes} from '../../forge/lib/hash.ts';
import type {WorkPreviewShot} from '../../forge/map/map-preview-image.ts';
import {enemySkinRefusal, type EnemySkinRefusal} from '../../forge/enemy/enemy-skin-mapping.ts';
import {enemySkinBinding, enemySkinBindingRefusal, withSkinOffset} from '../../forge/enemy/enemy-skin-binding.ts';
import type {Vector3} from '../../forge/enemy/enemy-skin-link.ts';
import {loadImportedModel} from '../../shared/storage/imported-models.ts';
import {getAudioClip} from '../../shared/storage/audio-library.ts';
import {getAnimation} from '../../shared/storage/animation-library.ts';
import {duplicatedAttachment, newAttachment, replacedAttachment, withDeform, withoutDeform} from '../../forge/enemy/enemy-attachment-edit.ts';

/** Why a model part cannot follow the bones, in the author's language (the switch's note and the command's refusal). */
export function deformRefusalText(refusal: {kind: 'source'} | EnemySkinRefusal): string {
    return refusal.kind === 'pose'
        ? t('enemy.modelAttachment.deformPose', {cm: Math.max(1, Math.round(refusal.positionError * 100))})
        : refusal.kind === 'unmapped'
          ? t('enemy.modelAttachment.deformUnmapped')
          : t('enemy.modelAttachment.deformSource');
}

/** Something published to the community, or the reason it could not be taken. */
async function fromCommunity<T>(load: () => Promise<T>, what: string, list: string): Promise<T> {
    try {
        return await load();
    } catch (error) {
        throw new CommandFailure(
            'NOT_FOUND',
            'The published ' + what + ' could not be taken (' + errorMessage(error) + '); find one with ' + list + ', from community',
            'community'
        );
    }
}
/** The behavior lock of an enemy: its own host, with the way back to the workshop. */
export const enemyBehaviorLock = (draft: Pick<EnemyDraft, 'id'>, documentKey: string) =>
    hostRequest({kind: 'enemy', ref: draft.id, back: '/enemy-editor?project=' + encodeURIComponent(documentKeyId(documentKey))});

/** 分组名：「改动」里的「在哪里」与搜索结果共用。 */
export type EnemyPanel = EnemyGroup;

/** 组名：「改动」里的「在哪里」与搜索结果共用。 */
export function groupLabel(group: EnemyPanel): string {
    return t('enemy.panel.' + group);
}

/** 字段定位用的 id（`editorField`）：问题、「改动」与搜索点一行时跳到这里。 */
export const fieldId = {
    parameter: (id: string) => 'parameter:' + id,
    part: (part: EnemyPartId) => 'part:' + part,
    /** 右栏里选中部位的某一格（类型、可破坏、耐久……）。 */
    partField: (part: EnemyPartId, field: string) => `part.${part}.${field}`,
    combat: (field: EnemyCombatValue) => 'combat:' + field,
    forge: (block: string, path: string, controller?: number) => `forge:${block}:${path}${controller === undefined ? '' : ':' + controller}`,
    group: (group: EnemyGroup) => 'group:' + group
};

/** 攻击方式自己的参数组（生子、扑击、雾团）：跟着那条攻击方式选中时在右栏，也在「攻击参数」弹窗里。 */
const ABILITY_PARAMETER_GROUPS: readonly EnemyAbilityParameterGroup[] = ['birthing', 'pouncer', 'fogSphere'];
export function abilitySpecificField(id: string): boolean {
    if (!id.startsWith('forge:')) return false;
    const [block, path] = id.slice(6).split(':');
    const field = enemyForgeFields().find(row => row.block === block && row.path === path);
    return !!field && (ABILITY_PARAMETER_GROUPS as readonly string[]).includes(field.group);
}

/** 右栏只有一页：选中什么就画什么，搜索、差异和检查都定位到这一页（先选中字段所在的对象）。 */
export const ENEMY_PAGE: InspectorPageId = 'values';

/** 一个字段属于哪一组（原生、Forge 块与「组」字段 id）；认不出时是 null。 */
export function fieldGroup(id: string): EnemyGroup | null {
    let group: string | undefined;
    if (id.startsWith('group:')) group = id.slice(6);
    else if (id.startsWith('parameter:')) group = soundField(id.slice(10)) ? 'sound' : nativeEnemyField(id.slice(10))?.editor.group;
    else if (id.startsWith('forge:')) {
        const [block, path] = id.slice(6).split(':');
        group = enemyForgeFields().find(field => field.block === block && field.path === path)?.editor.group;
    }
    return ENEMY_GROUPS.find(candidate => candidate === panelGroup(group ?? '')) ?? null;
}

// ---- 「组成」树里的对象 ----
// 选中 id：整只是空选中；部位是部位 id；采集到的肢体是 `limb:N`；攻击是 `ability:[…]`（见 abilitySelectionIds）；
// 挂上的部件是 `attachment:<部件 id>`；行为是 `behavior:<挂载 id>`；三个分组本身也能选（右栏是那一组的总览）。
const ENEMY_GROUP_NODES = {parts: 'group:parts', attacks: 'group:attacks', behaviors: 'group:behaviors'} as const;
export type EnemyGroupNode = keyof typeof ENEMY_GROUP_NODES;
export const attachmentSelection = (id: string) => 'attachment:' + id;
const behaviorSelection = (id: string) => 'behavior:' + id;
export const limbSelection = (id: number) => 'limb:' + id;
/** 原版肢体所在骨骼里有中文名的那些（人形敌人的身体骨骼）。 */
const LIMB_BONES = [
    'Hips',
    'Hip',
    'Spine2',
    'LeftShoulder_MouthRig',
    'RightShoulder_MouthRig',
    'Spine',
    'Chest',
    'Neck',
    'Head',
    'LeftUpperArm',
    'LeftLowerArm',
    'RightUpperArm',
    'RightLowerArm',
    'LeftUpperLeg',
    'LeftLowerLeg',
    'RightUpperLeg',
    'RightLowerLeg'
] as const;
type LimbBone = (typeof LIMB_BONES)[number];

export type EnemySelected =
    | {kind: 'body'}
    | {kind: 'part'; part: EnemyPartId}
    | {kind: 'limb'; id: number}
    | {kind: 'attack'; index: number; ability: NativeEnemyAbility}
    | {kind: 'attachment'; row: EnemyModelAttachment}
    | {kind: 'behavior'; id: string}
    | {kind: 'group'; group: EnemyGroupNode};

/** 画布手柄能拖的对象：外观摆放的目标（整只、六段身体、肿瘤）或一个挂上的部件。 */
export type EnemyStageTarget = EnemyPlacementTarget | `attachment:${string}`;

export interface EnemyDialog {
    id: string;
    field?: string;
    targets?: readonly string[];
}
/** 编辑器里常驻的弹窗：加攻击（lg 卡片选择器）、挂附加物（targets 是那个部位，空串是整只）、替换附加物的模型（targets 是那几个附加物）、换底座。 */
export const ENEMY_DIALOGS = {addAttack: 'add-attack', attach: 'attach', replace: 'replace-model', rebase: 'rebase'} as const;

/** 编辑器里不进作品的界面状态。 */
/** 底部栏：开没开、哪一页。 */
export interface EnemyDockState {
    open: boolean;
    tab: string;
}
export interface EnemyUi {
    sources: EnemySources;
    workspace: EnemyWorkspace;
    refreshBirthLevels: () => void;
    /** 这件作品在本机库里的键。 */
    documentKey: string;
    signal: AbortSignal;
    signedIn: boolean;
    /** 现在打开的弹窗（`ENEMY_DIALOGS`），一次只开一个；`targets` 是它要作用的对象。 */
    dialog: EnemyDialog | null;
    /** 底部栏：开没开、在哪一页（`problems`、`table`、`changes`）。工坊自己要把某一页带到眼前时（顶栏「已改 N」）改它。 */
    dock: EnemyDockState;
    setDock: (dock: EnemyDockState | ((current: EnemyDockState) => EnemyDockState)) => void;
    /** 检查器里正聚焦的字段（定位 id）：距离字段聚焦时视口画出对应的环。 */
    focusField: string | null;
    setFocusField: (field: string | null) => void;
    /** 外观模式里正在看的发光状态（Forge 字段 path）；null 是默认色。 */
    glowState: string | null;
    setGlowState: (path: string | null) => void;
    /** 按住「原版」时预览画原版的样子。 */
    showOriginal: boolean;
    setShowOriginal: (value: boolean) => void;
    stageTransform: {target: EnemyStageTarget; value: ResourceTransform} | null;
    setStageTransform: (value: EnemyUi['stageTransform']) => void;
    openDialog: (id: string | null, field?: string, targets?: readonly string[]) => void;
    /** 预览里一个区域的主骨骼在模型里的路径（挂部件、改挂用）；模型没加载好或找不到时是 null。 */
    attachHost: (region: EnemyPreviewRegion) => EnemyModelHost | null;
    /** 原版肢体所在骨骼（按采集到的对象名找）在模型里的路径；模型没加载好、没有这根骨骼或重名时是 null。 */
    attachBone: (name: string) => EnemyModelHost | null;
    /** 一根挂点骨骼和它下面的所有骨骼（模型里真实的层级，深度从 0 起）；挂点找不到或重名时是空表。 */
    boneChoices: (host: EnemyModelHost) => readonly {name: string; host: EnemyModelHost; depth: number}[];
    /** 预览每建好一次加一；挂点列表依赖已加载的模型，靠它重新计算。 */
    previewBuild: number;
    previewBuilt: () => void;
    /** 新增前从真实预览几何计算一次默认摆放，使可见中心落在所选挂点。 */
    initialAttachmentFit: (source: ModelAttachmentSource) => Promise<EnemyAttachmentFit>;
    /** 画布上的 3D 预览（看图命令用）；画布没挂上时是 null。 */
    preview: () => ReturnType<typeof mountEnemyPreview> | null;
    /** 画布把镜头带到这个部件。 */
    flyTo: (attachmentId: string) => void;
    /** 撤销上一笔（「全部还原」后的提示条用）。 */
    undo: () => void;
    hover: EnemyPartId | null;
    setHover: (part: EnemyPartId | null) => void;
    /** 暂时不合法的输入格（不写进作品，只标红）；`setInvalid('*',false)` 全部清掉。 */
    invalid: ReadonlySet<string>;
    setInvalid: (key: string, invalid: boolean) => void;
    /** 预览的线框显示：只是看的方式，不进作品。 */
    wire: boolean;
    setWire: (wire: boolean | ((wire: boolean) => boolean)) => void;
    /** 「预览裂纹」：这个部件在画布上显示到第几档裂纹（0 是完好）；只是看的方式，不进作品。 */
    crack: {id: string; stage: number} | null;
    setCrack: (crack: {id: string; stage: number} | null) => void;
    /** 视口工具条与 F 键：把整只敌人摆回画面正中。 */
    frame: () => void;
    /** 站内跳转（放进关卡之后打开地图）。 */
    navigate: (href: string) => void;
    report: (error: unknown) => void;
}

const sameAbilityIdentity = sameAttack;
export {abilitySelectionIds};

type EnemyAppearanceList = 'parts' | 'materials';
type AbilityEditUndo = AbilityUndo;
interface EnemyModelChoice {
    model: string;
    entry: EnemyVisualEntry;
}
const isLimbRegion = (region: string): region is Exclude<EnemyAppearanceRegion, 'full'> => (ENEMY_LIMB_REGIONS as readonly string[]).includes(region);
/** 除了 updatedAt 内容都一样：同一引用的顶层键直接算一样，只序列化引用变了的那几个。 */
const sameContent = (a: EnemyDraft, b: EnemyDraft) =>
    [...new Set([...Object.keys(a), ...Object.keys(b)])].every(key => {
        const x = a[key as keyof EnemyDraft],
            y = b[key as keyof EnemyDraft];
        return key === 'updatedAt' || x === y || jsonEqual(x, y);
    });

/** 这一次渲染里的敌人：读作品与原版，并把每个动作变成外壳里的一笔编辑。 */
export class EnemyEdit {
    constructor(
        readonly context: EditorContext<EnemyDraft>,
        readonly ui: EnemyUi
    ) {}
    /** 只读的一份：外壳的 `describe` 只给作品不给上下文，认对象、起名字用它；任何改动或选中都会报错。 */
    static reading(draft: EnemyDraft, ui: EnemyUi): EnemyEdit {
        const refuse = () => {
            throw Error('Read-only enemy view');
        };
        return new EnemyEdit(
            {
                kind: 'enemy',
                document: draft,
                latest: () => draft,
                selection: [],
                problems: [],
                tier: 'wide',
                edit: refuse,
                seal: refuse,
                select: refuse,
                showPage: refuse,
                locate: refuse,
                openBehavior: refuse,
                showLibrary: refuse,
                reveal: refuse,
                mode: null
            },
            ui
        );
    }

    get draft(): EnemyDraft {
        return this.context.document;
    }
    get sources(): EnemySources {
        return this.ui.sources;
    }
    currentPrototype(): ProfilePrototype {
        const prototype = prototypeById(this.sources.profile, this.draft.prototypeId);
        if (!prototype) throw Error('DRAFT_UNKNOWN_PROTOTYPE:' + this.draft.prototypeId);
        return prototype;
    }
    parameter(id: string) {
        return this.currentPrototype().parameters.find(row => row.id === id);
    }
    private currentVisual() {
        return this.sources.visualLibrary.entries.find(entry => entry.actorId === this.currentPrototype().rig.actorId) ?? null;
    }
    partIds(): EnemyPartId[] {
        return enemyPartIdsFor(this.sources, this.currentPrototype());
    }
    /** 当前作品能改的字段：来源块没有声音块时脚步声不在其中。 */
    editableIds(): Set<string> {
        return draftEditableIds(this.currentPrototype(), this.draft.sourceVariant);
    }
    /** 作品本体的原版模型文件（变体可能与原型主块不同）。 */
    ownModel(): string | null {
        try {
            return draftModelFile(this.draft, this.currentPrototype());
        } catch {
            return null;
        }
    }
    /** 预览要加载的来源；外观库里缺模型时为 null。 */
    previewSources(isolate: EnemyPlacementTarget | null = null): EnemyPreviewScene | null {
        const own = this.currentVisual(),
            model = this.ownModel();
        return own && model
            ? enemyPreviewSources(
                  this.draft.appearance,
                  model,
                  own,
                  this.sources.visualLibrary,
                  draftInvisible(this.draft),
                  isolate,
                  enemyGoneParts({...this.draft, removedParts: this.removedParts()})
              )
            : null;
    }
    previewRegion(partId: string | null): EnemyPreviewRegion | null {
        return enemyPartRegion(partId, this.partIds(), this.currentVisual()?.anatomy === 'humanoid');
    }
    /** 模型上高亮的区域：选中部位所在的那一段；整只时不高亮。 */
    highlightRegion(): EnemyPreviewRegion | null {
        const part = this.activePart();
        return part && !this.isRemoved(part) ? this.previewRegion(part) : null;
    }

    // ---- 选中 ----
    /** 选中的部位；没选或它不属于这只敌人时是 null（整只）。 */
    activePart(): EnemyPartId | null {
        const id = this.context.selection.at(-1);
        return id && (this.partIds() as string[]).includes(id) ? (id as EnemyPartId) : null;
    }
    /** 新增附加物默认挂的地方：选中的部位或原版肢体；没选是 null（整只）。 */
    activeHost(): string | null {
        const id = this.context.selection.at(-1);
        return id && this.limbs().some(limb => limbSelection(limb.id) === id) ? id : this.activePart();
    }
    /** 选中一个对象（null 是整只），窄屏同时展开属性。 */
    selectObject(id: string | null) {
        this.ui.setHover(null);
        this.context.select(id);
        this.context.reveal('inspector');
    }
    selectPart(id: EnemyPartId | null) {
        this.selectObject(id);
    }
    /** 模型点选：点没选中的部位就选它，再点一次（或点空处）回到整只。 */
    togglePart(id: EnemyPartId | null) {
        this.selectPart(id && id !== this.activePart() ? id : null);
    }
    setHover(part: EnemyPartId | null) {
        if (part !== this.ui.hover) this.ui.setHover(part);
    }

    /** 「组成」里部位一组列的东西：有核心加肢体的敌人（克拉肯这类）列采集到的真实肢体，其余列部位。 */
    limbs() {
        return this.partIds().includes('core') ? nativeEnemyLimbs(this.draft, this.currentPrototype()) : [];
    }
    attachments(): readonly EnemyModelAttachment[] {
        return this.draft.appearance?.attachments ?? [];
    }
    /** 一个选中 id 说的是哪个对象；不在这件作品里时是 null。 */
    objectOf(id: string | null | undefined): EnemySelected | null {
        if (!id) return {kind: 'body'};
        if ((Object.values(ENEMY_GROUP_NODES) as string[]).includes(id))
            return {kind: 'group', group: (Object.keys(ENEMY_GROUP_NODES) as EnemyGroupNode[]).find(key => ENEMY_GROUP_NODES[key] === id)!};
        if ((this.partIds() as string[]).includes(id)) return {kind: 'part', part: id as EnemyPartId};
        if (id.startsWith('limb:')) {
            const limb = this.limbs().find(row => limbSelection(row.id) === id);
            return limb ? {kind: 'limb', id: limb.id} : null;
        }
        if (id.startsWith('attachment:')) {
            const row = this.attachments().find(value => attachmentSelection(value.id) === id);
            return row ? {kind: 'attachment', row} : null;
        }
        if (id.startsWith('behavior:')) {
            const reference = this.draft.behaviors?.references.find(row => behaviorSelection(row.id) === id);
            return reference ? {kind: 'behavior', id: reference.id} : null;
        }
        if (id.startsWith('ability:')) {
            const rows = this.abilities(),
                index = abilitySelectionIds(rows).indexOf(id);
            return index < 0 ? null : {kind: 'attack', index, ability: rows[index]!};
        }
        return null;
    }
    /** 主选中（最后一个）的对象。 */
    selected(): EnemySelected {
        return this.objectOf(this.context.selection.at(-1)) ?? {kind: 'body'};
    }
    /** 右键菜单作用的对象：点在选中的对象上是整个选中（只取和它同一种的），否则只是它自己。 */
    menuTargets(id: string | null): EnemySelected[] {
        const own = this.objectOf(id);
        if (!own) return [];
        const ids = id && this.context.selection.includes(id) ? this.context.selection : [id];
        return ids.map(other => this.objectOf(other)).filter((row): row is EnemySelected => !!row && row.kind === own.kind);
    }
    /** 一个挂上的部件挂在哪：挂点骨骼是某个原版肢体所在的骨骼时是那个肢体，否则按骨骼→部位表归到部位；挂在整只上时是 null。 */
    attachmentHost(row: EnemyModelAttachment): string | null {
        const bone = row.host.childPath.at(-1);
        if (!bone) return null;
        const limb = this.hostLimbs().find(value => value.object === bone);
        if (limb && (this.limbs().length || !this.partOwnsBone(bone))) return limbSelection(limb.id);
        return this.limbs().length ? null : enemyPartForRegion(enemyBoneRegion(bone), this.partIds());
    }
    /** 部件在行为里的部位编号：原版部位数，加上前面每个部件占的受击块数（套在骨架上的模型每块一个编号）；不受击、没有采集数据时是 null。 */
    attachmentNumbers(row: EnemyModelAttachment): {first: number; count: number} | null {
        const base = nativeEnemyLimbCount(this.draft, this.currentPrototype()),
            rows = this.attachments(),
            at = rows.findIndex(value => value.id === row.id),
            count = enemyAttachmentLimbs(row);
        if (base === null || at < 0 || !count) return null;
        return {first: base + rows.slice(0, at).reduce((sum, value) => sum + enemyAttachmentLimbs(value), 0), count};
    }
    /** 采集到的原版肢体（任何有采集数据的敌人）；挂点用它们所在的骨骼。 */
    private hostLimbs() {
        return nativeEnemyLimbs(this.draft, this.currentPrototype());
    }
    /** 这根骨骼正是某个部位的主骨骼：这时挂点说成那个部位，不再重复列一个肢体。 */
    private partOwnsBone(bone: string): boolean {
        return this.partIds().some(part => {
            const path = this.partHost(part)?.childPath;
            return path?.at(-1) === bone;
        });
    }
    /** 这根骨骼属于已删的部位：它还在模型里，但整段已不存在，不能再当挂点。 */
    private boneRemoved(bone: string): boolean {
        if (this.limbs().length) return false;
        const part = enemyPartForRegion(enemyBoneRegion(bone), this.partIds());
        return !!part && this.isRemoved(part);
    }
    /** 「挂在」能选的地方：整只，加上各部位，以及模型里找得到骨骼的原版肢体（有核心加肢体的敌人只列肢体）。 */
    hostChoices(): {value: string; label: string}[] {
        const choices = [{value: '', label: t('enemy.composition.wholeEnemy')}],
            coreLayout = this.limbs().length > 0;
        if (!coreLayout) for (const part of this.partIds()) if (!this.isRemoved(part)) choices.push({value: part as string, label: t(`enemy.part.${part}`)});
        for (const limb of this.hostLimbs()) {
            if (!limb.object || this.boneRemoved(limb.object) || !this.ui.attachBone(limb.object) || (!coreLayout && this.partOwnsBone(limb.object))) continue;
            const label = this.limbHostName(limb.id);
            if (!choices.some(choice => choice.label === label)) choices.push({value: limbSelection(limb.id), label});
        }
        return choices;
    }
    /** 挂点的名字（整只、部位或原版肢体）。 */
    hostLabel(target: string | null): string {
        if (target === null) return t('enemy.appearanceWhole');
        const limb = this.hostLimbs().find(row => limbSelection(row.id) === target);
        if (limb) return this.limbHostName(limb.id);
        const part = target as EnemyPartId;
        return t(`enemy.part.${part}`);
    }
    /** 原版肢体的名字：编号加上它所在骨骼的中文名（认得的骨骼才有）。 */
    limbHostName(id: number): string {
        const object = this.hostLimbs().find(limb => limb.id === id)?.object,
            number = t('enemy.nativeLimb.name', {number: id});
        if (!object || !(LIMB_BONES as readonly string[]).includes(object)) return number;
        const bone = object as LimbBone;
        return t(`enemy.limbBone.${bone}`);
    }

    // ---- 编辑 ----
    /** 每一笔编辑算出新作品之后的收尾：出生空间跟着原型自动取值；内容没变就保持原样；攻击列表的结构变了就放掉攻击的选中。 */
    private settle(draft: EnemyDraft, computed: EnemyDraft): EnemyDraft {
        let next = computed;
        if (next.spawnRequirements) {
            const automatic = automaticEnemySpawnSpace(this.currentPrototype(), next);
            if (automatic)
                next = {
                    ...next,
                    spawnRequirements: {
                        ...next.spawnRequirements,
                        radius: automatic.radius,
                        height: automatic.height ?? next.spawnRequirements.height,
                        movement: automatic.movement
                    }
                };
        }
        if (sameContent(next, draft)) return draft;
        const parameter = this.parameter(ABILITIES_ID),
            beforeValue = parameter ? draftValue(draft, parameter) : [],
            afterValue = parameter ? draftValue(next, parameter) : [];
        const before = (Array.isArray(beforeValue) ? beforeValue : []) as unknown as NativeEnemyAbility[],
            after = (Array.isArray(afterValue) ? afterValue : []) as unknown as NativeEnemyAbility[];
        const selected = before[abilitySelectionIds(before).indexOf(this.context.selection.at(-1) ?? '')];
        if (selected && before.filter(row => sameAbilityIdentity(row, selected)).length > 1) {
            const structural =
                before.length !== after.length ||
                before.some(
                    (row, index) => !after[index] || !sameAbilityIdentity(row, after[index]!) || (after.includes(row) && after.indexOf(row) !== index)
                ) ||
                (Object.hasOwn(draft.values, ABILITIES_ID) && !Object.hasOwn(next.values, ABILITIES_ID));
            if (structural) this.context.select(null);
        }
        return next;
    }

    /** 这只敌人的模型支持的材质数值：名字、原版的值与见过的值（界面的「材质数值」与聊天助手共用）。 */
    supportedMaterialFloats() {
        const own = this.ownModel();
        const ownEntry = this.sources.visualLibrary.entries.find(entry => entry.actorId === this.currentPrototype().rig.actorId) ?? null;
        const models = own ? [...new Set(ENEMY_LIMB_REGIONS.map(region => resolvedMaterialModel(this.draft.appearance, region, own)))] : [];
        const fields = models.flatMap(model => {
            const entry = enemyEntryForModel(this.sources.visualLibrary, model, ownEntry);
            const prototype = model === own ? this.currentPrototype() : this.sources.profile.prototypes.find(row => row.rig.actorId === entry?.actorId);
            if (!prototype) return [];
            const source = sourceEnemyId(prototype, model === own ? this.draft.sourceVariant : null);
            return [
                {
                    model,
                    source,
                    modelDatas: vanillaNativeRow('Enemy', Number(source))?.ModelDatas,
                    field: vanillaEnemyField(source, 'enemy.forge.eec.Model.Material.MaterialSets.FloatProperties.Value', undefined, {model})
                }
            ];
        });
        return {fields, supported: enemyMaterialProperties(fields)};
    }
    /** 挂点：预览模型建好之后才有骨骼；最多等 20 秒，等不到就说明原因，不挂到别处。 */
    private attachHostWhenReady(part: string | null): Promise<EnemyModelHost> {
        return this.whenPreviewReady(() => (part === null ? {kind: 'enemy' as const, childPath: []} : this.partHost(part)));
    }
    /** 一段骨骼作挂点：同样等预览建好，名字对不上时说明这个部位有哪些骨骼。 */
    private async boneHostWhenReady(part: string, bone: string): Promise<EnemyModelHost> {
        const rows = await this.whenPreviewReady(() => this.boneRows(part));
        const found = rows.find(row => row.id === bone);
        if (!found)
            throw new CommandFailure('NOT_FOUND', 'Bone ' + bone + ' on ' + part + ' not found; the bones are ' + rows.map(row => row.id).join(', '), 'bone');
        return found.host;
    }
    private async whenPreviewReady<T>(find: () => T | null): Promise<T> {
        const deadline = Date.now() + 20000;
        for (;;) {
            const host = find();
            if (host) return host;
            if (Date.now() >= deadline)
                throw new CommandFailure(
                    'FAILED',
                    'The 3D preview of the enemy is not showing, so the place for the part cannot be found. Open the enemy on a wide screen and try again',
                    'host'
                );
            this.ui.signal.throwIfAborted();
            await new Promise(resolve => setTimeout(resolve, 150));
        }
    }
    // ---- 命令：检查器与聊天助手共用的唯一编辑入口 ----
    /** 命令的外部输入：这只敌人的原型与部位，下拉字段的选项。 */
    commandEnv(): EnemyCommandEnv {
        const prototype = this.currentPrototype();
        const own = this.ownModel();
        return {
            prototype,
            partIds: this.partIds(),
            limbLayout: this.limbs().length > 0,
            now: Date.now,
            editAppearance: (draft, change) => {
                if (!own) throw Error(t('enemy.appearanceChoiceUnavailable'));
                try {
                    return editEnemyAppearance(draft, own, change, Date.now());
                } catch (error) {
                    const message = errorMessage(error);
                    if (message.startsWith('DRAFT_APPEARANCE:')) throw new CommandFailure('INVALID', message.slice('DRAFT_APPEARANCE:'.length).trim());
                    throw error;
                }
            },
            modelChoices: () =>
                this.appearanceAssembles()
                    ? this.modelChoices().map(row => ({model: row.model, name: appearanceModelName(row.entry, this.sources.profile)}))
                    : [],
            effectDocument: (draft, templateId) => {
                const template = forgeTemplates().find(row => row.id === templateId),
                    lock = enemyBehaviorLock(draft, this.ui.documentKey);
                if (!template) throw Error(templateId);
                if (!lock) throw Error(t('enemy.storeUnavailable'));
                const choice = templateChoice(template, {host: {kind: 'enemy'}, name: draft.name, lock});
                if (!choice.document) throw Error(choice.problem ?? templateId);
                return choice.document;
            },
            materialFloats: () => this.supportedMaterialFloats().supported,
            spawnDrafts: () =>
                this.ui.workspace.rows
                    .map(row => row.draft)
                    .filter(row => row.id !== this.draft.id)
                    .map(row => ({id: row.id, name: row.name})),
            enemyName: enemyId => enemyBlockName(String(enemyId), this.sources.profile),
            attachHost: part => this.attachHostWhenReady(part),
            boneHost: (part, bone) => this.boneHostWhenReady(part, bone),
            librarySound: async id => {
                const sound = await getAudioClip(id);
                if (!sound) throw new CommandFailure('NOT_FOUND', 'No such sound in the audio library; search enemy_sounds', 'mine');
                return sound;
            },
            libraryAnimation: async id => {
                const animation = await getAnimation(id);
                if (!animation) throw new CommandFailure('NOT_FOUND', 'No such animation in the animation library; search enemy_actions', 'mine');
                return animation;
            },
            attachmentSkin: async source => {
                try {
                    return await this.skinOf(source);
                } catch (error) {
                    throw new CommandFailure('INVALID', errorMessage(error), 'source');
                }
            },
            deformRefusal: row => {
                const refusal = this.deformRefusal(row);
                return refusal ? deformRefusalText(refusal) : null;
            },
            hostChoices: () => this.hostChoices(),
            attachmentSource: async id =>
                resolveModelSource(
                    id,
                    await loadModelPartsLibrary(this.ui.signal),
                    async key => (await listComposedModels()).models.map(row => row.model).find(model => model.reference.id === key),
                    'search enemy_attachments'
                ),
            attachmentFit: source => this.ui.initialAttachmentFit(source),
            communitySound: async id => {
                const {communitySound} = await import('../audio/sound-files.ts');
                return fromCommunity(() => communitySound(id, this.ui.signal), 'sound ' + id, 'enemy_sounds');
            },
            communityAnimation: async id => {
                const {communityAnimation} = await import('../animation/animation-files.ts');
                return fromCommunity(() => communityAnimation(id, this.ui.signal), 'animation ' + id, 'enemy_actions');
            },
            gameSound: async id => (await loadAudioNames()).has('event:' + id),
            behaviorToMount: (draft, choice) =>
                behaviorToMount(
                    {host: {kind: 'enemy'}, name: draft.name, lock: enemyBehaviorLock(draft, this.ui.documentKey)},
                    choice,
                    this.ui.signal,
                    'enemy_behaviors'
                ),
            choices: id => {
                const parameter = this.parameter(id);
                if (!parameter) return null;
                if (id === ENEMY_MATERIAL_ID) return hitMaterialOptions(this.sources.profile);
                const kind = editKind(parameter.valueShape);
                return kind === 'choice' || kind === 'controllers' ? choiceOptions(parameter, this.sources.profile) : null;
            }
        };
    }
    /** 执行一条敌人命令，成功是外壳里的一笔编辑（`group` 把一轮助手的编辑并成一步撤销），失败作品不变。
     *  `input` 是失败时标红的那一格；没有它时失败报一条提示（`silent` 不报，助手自己在聊天里写）。 */
    command(
        id: string,
        args: Record<string, unknown>,
        options: {merge?: string; group?: string; input?: string; silent?: boolean} = {}
    ): CommandResult<unknown> {
        let outcome = null as CommandResult<unknown> | null;
        try {
            const env = this.commandEnv();
            this.context.edit(
                live => {
                    const run = runEnemyCommand(live, env, id, args);
                    outcome = run.ok ? {ok: true, value: run.value, warnings: run.warnings} : run;
                    return run.ok ? this.settle(live, run.draft!) : live;
                },
                {...(options.merge ? {merge: options.merge} : {}), ...(options.group ? {group: options.group} : {})}
            );
        } catch (error) {
            outcome = {ok: false, error: {code: 'FAILED', message: errorMessage(error)}};
        }
        // The shell turned the edit away (the assistant is working): it has said so itself.
        const ran = outcome as CommandResult<unknown> | null;
        const result: CommandResult<unknown> = ran ?? {ok: false, error: {code: 'STALE', message: 'The editor did not take the change'}};
        if (ran && options.input) this.ui.setInvalid(options.input, !ran.ok);
        else if (ran && !ran.ok && !options.silent) this.ui.report(Error(ran.error.message));
        return result;
    }
    /** 同 command，但命令可以先读异步资源（等预览几何、读模型库、读行为工坊）：先在一份拷贝上准备并执行，作品在此期间被改过就拒绝，不覆盖别人的改动。 */
    async commandAsync(id: string, args: Record<string, unknown>, options: {group?: string} = {}): Promise<CommandResult<unknown>> {
        const run = await this.batch([{command: id, args}], options);
        return run.ok ? {ok: true, value: run.value[0] ?? null, warnings: run.warnings} : run;
    }
    /** commandAsync，失败时像同步的 command 一样报一条提示。 */
    private async commandReporting(id: string, args: Record<string, unknown>) {
        const result = await this.commandAsync(id, args);
        if (!result.ok) this.ui.report(Error(result.error.message));
    }
    /** 一批命令（`forge.batch`、聊天、检查器里一次改几处）：在作品此刻的一份拷贝上依次执行，全部成功才作为一笔编辑提交；
     *  有命令要先读资源时作品在此期间被改过就拒绝。 */
    async batch(steps: unknown, options: {merge?: string; group?: string} = {}): Promise<CommandResult<unknown[]>> {
        try {
            return await enemyCommands.batch(this.batchHost(options), steps);
        } catch (caught) {
            return {ok: false, error: {code: 'FAILED', message: errorMessage(caught)}};
        }
    }
    /** 检查器里一次改几处（都不读资源）：同步执行，成为一笔撤销；失败时报一条提示。 */
    private commandBatch(steps: readonly {command: string; args: Record<string, unknown>}[], merge?: string): boolean {
        const result = enemyCommands.batchSync(this.batchHost(merge ? {merge} : {}), steps);
        if (!result.ok) this.ui.report(Error(result.error.message));
        return result.ok;
    }
    private batchHost(options: {merge?: string; group?: string}) {
        const start = this.context.latest();
        return {
            env: () => this.commandEnv(),
            begin: () => ({draft: {...start}}),
            commit: (draft: EnemyDraft) => {
                const outcome = {taken: false, changed: false};
                this.context.edit(
                    current => {
                        outcome.taken = true;
                        outcome.changed = current !== start;
                        return outcome.changed ? current : this.settle(current, draft);
                    },
                    {...(options.merge ? {merge: options.merge} : {}), ...(options.group ? {group: options.group} : {})}
                );
                return !outcome.taken
                    ? {code: 'FAILED' as const, message: 'The editor did not take the change'}
                    : outcome.changed
                      ? {code: 'STALE' as const, message: 'The enemy changed while the steps were being prepared; try again'}
                      : null;
            }
        };
    }
    setInvalid(key: string, invalid: boolean) {
        this.ui.setInvalid(key, invalid);
    }
    /** 「更新预览图」：把舞台此刻的画面存进作品，记下作品当前的内容摘要。作品之后再改，这张图就算过期，
     *  放进关卡图片板时会被拒绝，要求重新更新。画面截不出（舞台上没有模型）时什么也不存，返回 false。 */
    async savePreviewShot(capture: () => Promise<Blob | null>): Promise<boolean> {
        const blob = await capture();
        if (!blob) return false;
        const [{WORK_CAPTURE_WIDTH, WORK_CAPTURE_HEIGHT}, stamp, bytes] = await Promise.all([
            import('../../shared/render/work-capture.ts'),
            enemySourceStamp(this.draft),
            blob.arrayBuffer().then(buffer => new Uint8Array(buffer))
        ]);
        const shot: WorkPreviewShot = {
            digest: stamp.digest,
            sha256: await sha256Bytes(bytes),
            width: WORK_CAPTURE_WIDTH,
            height: WORK_CAPTURE_HEIGHT,
            data: bytesToBase64(bytes)
        };
        return this.command('enemy.setPreviewShot', {shot}).ok;
    }
    /** 数字、开关、范围与下拉字段各有自己的命令（见下面四个）；其余形状（向量、步态位集、外观定制）按游戏的形状写，攻击方式列表另走一条。 */
    applyNativeEdit(parameterId: string, value: JsonValue) {
        if (parameterId === ABILITIES_ID) return this.applyAbilities(value);
        this.command('enemy.setValue', {field: parameterId, value}, {merge: 'native:' + parameterId, input: parameterId});
    }
    setNumber(parameterId: string, value: number) {
        this.command('enemy.setNumber', {field: parameterId, value}, {merge: 'native:' + parameterId, input: parameterId});
    }
    setSwitch(parameterId: string, on: boolean) {
        this.command('enemy.setSwitch', {field: parameterId, on}, {merge: 'native:' + parameterId, input: parameterId});
    }
    setRange(parameterId: string, min: number, max: number) {
        this.command('enemy.setRange', {field: parameterId, min, max}, {merge: 'native:' + parameterId, input: parameterId});
    }
    setChoice(parameterId: string, option: string) {
        this.command('enemy.setChoice', {field: parameterId, option}, {merge: 'native:' + parameterId, input: parameterId});
    }
    /** 改攻击方式：去掉某种能力时，它自己的那组参数（生育、扑击、雾团）一起清空并提示，一步撤销能整个退回。 */
    private applyAbilities(value: JsonValue) {
        const dropped = droppedAbilityGroups(this.draft, this.currentPrototype(), value);
        const run = this.command('enemy.setAttacks', {attacks: value}, {merge: dropped.length ? undefined : 'native:' + ABILITIES_ID, input: ABILITIES_ID});
        if (!run.ok) return;
        const written = run.value as {dropped: EnemyAbilityParameterGroup[]; undo: AbilityEditUndo; reach: readonly AttackReach[]};
        this.noteReach(written.reach);
        if (written.dropped.length)
            notify(
                t('enemy.abilityParametersCleared', {
                    groups: written.dropped.map(group => t('enemy.forgeFields.group.' + group)).join(t('enemy.listSeparator'))
                }),
                {id: 'enemy-ability-parameters'}
            );
        return written.undo;
    }
    /** 这只敌人自己够不着的攻击：填上来源敌人的原版出手距离。 */
    fillAttackReach(index: number) {
        const run = this.command('enemy.fillAttackReach', {index});
        if (run.ok) this.noteReach((run.value as {reach?: readonly AttackReach[]}).reach ?? []);
    }
    private noteReach(reach: readonly Pick<AttackReach, 'field' | 'value'>[]) {
        for (const {field, value} of reach) {
            const parameter = this.parameter(field);
            if (parameter && value)
                notify(t('enemy.attackReach.filled', {field: enemyFieldText(nativeEnemyField(parameter.id)!), min: value.Min, max: value.Max}), {
                    id: 'enemy-attack-reach:' + field
                });
        }
    }
    /** 撤销删掉的一种攻击方式及随它清掉的参数；攻击列表有新改动时拒绝旧提示，避免覆盖后来主动还原的值。 */
    reinsertAbility(index: number, row: NativeEnemyAbility, undo: AbilityEditUndo): boolean {
        const run = this.command('enemy.restoreAttack', {index, attack: row, undo}, {silent: true});
        if (!run.ok) this.ui.report(Error(run.error.code === 'STALE' ? t('enemy.abilityUndoChanged') : run.error.message));
        return run.ok;
    }
    /** 攻击方式里现在有哪几种带参数的能力。 */
    abilityGroups(): Set<EnemyAbilityParameterGroup> {
        const parameter = this.parameter(ABILITIES_ID);
        return abilityGroupsOf(parameter ? draftValue(this.draft, parameter) : undefined);
    }
    setSpawningAttack(value: EnemySpawningAttack | undefined, abilityIndex: number, waveIndex = 0) {
        this.command(
            'enemy.setSpawningAttack',
            {ability: abilityIndex, wave: waveIndex, ...(value ? {spawn: value} : {})},
            value ? {merge: `spawning:${abilityIndex}:${waveIndex}`} : {}
        );
    }
    setPartNumber(partId: EnemyPartId, field: EnemyPartNumericValue, amount: number) {
        this.command('enemy.setPartValue', {part: partId, field, amount}, {merge: `part:${partId}:${field}`, input: `part.${partId}.${field}`});
    }
    setPartBreakable(partId: EnemyPartId, breakable: boolean) {
        this.command('enemy.setPartBreakable', {part: partId, breakable}, {merge: `part:${partId}:breakable`, input: `part.${partId}.breakable`});
    }
    applyPartType(partId: EnemyPartId, type: EnemyPartType) {
        this.command('enemy.setPartType', {part: partId, type});
    }
    applyNativeLimb(id: number, field: keyof NativeEnemyLimbOverride, value: NativeEnemyLimbType | number | undefined) {
        this.command('enemy.setNativeLimb', value === undefined ? {limb: id, clear: field} : {limb: id, [field]: value}, {merge: `native-limb:${id}:${field}`});
    }
    applyCombatEdit(field: EnemyCombatValue, value: number) {
        this.command('enemy.setCombat', {field, value}, {merge: 'combat:' + field, input: 'combat.' + field});
    }
    /** 其余 Forge 块字段：`undefined` 就是回到游戏自己的值。连续拖动或输入同一个字段并成一笔撤销。 */
    setForgeField(block: string, path: string, value: EnemyForgeValue | undefined) {
        this.setForgeFields([{block, path, value}], value === undefined ? undefined : `forge:${block}:${path}`);
    }
    setForgeControllerField(path: string, animationController: number, value: EnemyForgeScalar | undefined) {
        this.command(
            'enemy.setGaitField',
            {path, gait: animationController, ...(value === undefined ? {} : {value})},
            value === undefined ? {} : {merge: `forge:controller:${path}:${animationController}`}
        );
    }
    /** 几项 Forge 字段一起改（成对的下限与上限一起还原）：一笔撤销。 */
    setForgeFields(entries: readonly {block: string; path: string; value: EnemyForgeValue | undefined}[], merge?: string) {
        if (!entries.length) return;
        this.command(
            'enemy.setForgeFields',
            {fields: entries.map(entry => ({block: entry.block, path: entry.path, ...(entry.value === undefined ? {} : {value: entry.value})}))},
            merge ? {merge} : {}
        );
    }
    /** 抬头里改名：连续输入并成一笔撤销。 */
    rename(name: string) {
        this.command('enemy.rename', {name}, {merge: 'name'});
    }
    /** 改名收尾：去掉首尾空格，空名字回到原版敌人的名字，然后封口。 */
    commitName(fallback: string) {
        const name = this.draft.name.trim() || fallback;
        if (name !== this.draft.name) this.rename(name);
        this.context.seal();
    }
    /** 去掉这只敌人身上的全部行为（区别里「还原」行为那一行）。 */
    clearBehaviors() {
        this.command('enemy.removeBehaviors', {all: true});
    }
    resetAll() {
        this.ui.setInvalid('*', false);
        this.command('enemy.resetAll', {});
    }
    resetParameter(parameterId: string) {
        this.ui.setInvalid(parameterId, false);
        if (parameterId === ABILITIES_ID) {
            const parameter = this.parameter(parameterId);
            if (parameter) this.applyAbilities(this.draft.baseValues[parameterId] ?? parameter.value);
            return;
        }
        this.command('enemy.resetField', {field: parameterId});
    }
    resetPart(partId: EnemyPartId) {
        this.command('enemy.resetPart', {part: partId});
    }

    // ---- 删除原版部位 ----
    /** 这只敌人身上能删的原版部位：游戏里解析得到肢体的那些；躯干是机身，核心与附肢游戏里解析不到，都不能删。 */
    removable(part: string): part is EnemyRemovablePart {
        return isRemovablePart(part) && (this.partIds() as string[]).includes(part);
    }
    removedParts(): EnemyRemovablePart[] {
        return (this.draft.removedParts ?? []).filter(part => this.removable(part));
    }
    isRemoved(part: string): boolean {
        return this.removedParts().some(row => row === part);
    }
    removePart(part: EnemyRemovablePart) {
        if (this.removable(part) && !this.isRemoved(part)) this.command('enemy.setPartRemoved', {part, removed: true});
    }
    /** 这个事件以后只放这段声音；之前选的游戏声音不留。 */
    async setSound(slot: EnemySoundSlot, sound: CustomSound) {
        await this.commandReporting('enemy.setSound', {slot, sound});
    }
    /** 这个事件放这条游戏声音：有字段的写字段，原版路径照常放。 */
    async setGameSound(slot: EnemySoundSlot, id: number) {
        await this.commandReporting('enemy.setSound', {slot, gameEvent: id});
    }
    /** 这个动作组以后只放这段动作；游戏里的动画机照常跑，攻击时机和判定不变。 */
    async setAction(slot: EnemyActionSlot, action: EnemyActionChoice) {
        await this.commandReporting('enemy.setAction', {slot, action});
    }
    clearAction(slot: EnemyActionSlot) {
        this.command('enemy.clearAction', {slot});
    }
    clearSound(slot: EnemySoundSlot) {
        this.command('enemy.clearSound', {slot});
    }
    restorePart(part: EnemyRemovablePart) {
        if (this.isRemoved(part)) this.command('enemy.setPartRemoved', {part, removed: false});
    }
    /** 挂在已删部位上的附加物：挂点没了，作者要改挂到别处，这里不替他挑。 */
    attachmentsOnRemoved(): {row: EnemyModelAttachment; part: EnemyRemovablePart}[] {
        return enemyAttachmentsOnRemoved({...this.draft, removedParts: this.removedParts()}, this.partIds()) as {
            row: EnemyModelAttachment;
            part: EnemyRemovablePart;
        }[];
    }
    resetPartField(partId: EnemyPartId, field: EnemyPartValue) {
        this.ui.setInvalid(`part.${partId}.${field}`, false);
        this.command('enemy.resetPartField', {part: partId, field});
    }
    resetCombatField(field: EnemyCombatValue) {
        const prototype = this.currentPrototype();
        this.ui.setInvalid('combat.' + field, false);
        this.command('enemy.setCombat', {field, value: combatDefaults(prototype, sourceEnemyId(prototype, this.draft.sourceVariant))[field]});
    }
    /** 把一组整个还原成原版：一笔撤销。外观连同拼装与摆放一起还原。 */
    resetGroup(group: EnemyGroup) {
        this.ui.setInvalid('*', false);
        this.command('enemy.resetGroup', {group});
    }

    // ---- 外观 ----
    /** 能换部位与材质：本体得是带 19 根核心骨骼的原版模型（游戏按这些骨骼拼装）。 */
    appearanceAssembles(): boolean {
        const model = this.ownModel();
        return !!model && isCoreSkeletonModel(model);
    }
    /** 可以拿来换部位或换皮的原版模型：每个模型文件一项，都带核心骨架。 */
    modelChoices(): EnemyModelChoice[] {
        const seen = new Set<string>(),
            rows: EnemyModelChoice[] = [];
        for (const entry of this.sources.visualLibrary.entries) {
            const model = visualModelFile(entry);
            if (!model || seen.has(model) || !entry.coreSkeleton || !isCoreSkeletonModel(model)) continue;
            seen.add(model);
            rows.push({model, entry});
        }
        return rows;
    }
    /** 外观面板正在改的区域，跟着选中的部位：没选是整只；人形肢体是那一段；只有一块身体的骨架也是整只；其余部位不能单独换外形。 */
    appearanceRegion(): EnemyAppearanceRegion | null {
        return this.appearanceRegionOf(this.activePart());
    }
    appearanceRegionOf(part: EnemyPartId | null): EnemyAppearanceRegion | null {
        const region = part ? this.previewRegion(part) : null;
        if (!part || region === 'shell') return 'full';
        return this.appearanceAssembles() && region && isLimbRegion(region) ? region : null;
    }
    regionModel(list: EnemyAppearanceList, region: EnemyAppearanceRegion): string | null {
        return appearanceRegionModel(this.draft.appearance?.[list], region) ?? null;
    }
    setRegionModel(list: EnemyAppearanceList, region: EnemyAppearanceRegion, model: string | null) {
        if (model !== null && !this.modelChoices().some(row => row.model === model)) throw Error(t('enemy.appearanceChoiceUnavailable'));
        this.command('enemy.setRegionModel', {list, region, model: model ?? 'follow'});
    }
    /** 发光颜色（RGB 或 RGBA）与渐变秒数；颜色为 null 时回到原版发光。 */
    setGlow(color: [number, number, number] | [number, number, number, number] | null, transition?: number | null) {
        const steps: {command: string; args: Record<string, unknown>}[] = [
            {command: 'enemy.setLookEntry', args: {entry: 'glowColor', ...(color ? {value: color} : {})}}
        ];
        if (transition !== undefined)
            steps.push({command: 'enemy.setLookEntry', args: {entry: 'glowTransition', ...(transition !== null ? {value: transition} : {})}});
        this.commandBatch(steps, 'appearance:glow');
    }
    /** 脉冲发光整张表；空表就是不写。 */
    setPulses(pulses: EnemyGlowPulse[]) {
        this.command('enemy.setLookList', {list: 'pulses', entries: pulses}, {merge: 'appearance:pulses'});
    }
    /** 撤销删掉的一段脉冲：按原位置插回。 */
    reinsertPulse(index: number, pulse: EnemyGlowPulse) {
        const list = [...(this.draft.appearance?.pulses ?? [])];
        list.splice(Math.min(index, list.length), 0, deepCopyForgeJson(pulse));
        this.command('enemy.setLookList', {list: 'pulses', entries: list});
    }
    /** 材质浮点属性整张表；空表就是不写。 */
    setMaterialFloats(entries: EnemyMaterialFloat[]) {
        this.command('enemy.setLookList', {list: 'materialFloats', entries}, {merge: 'appearance:materialFloats'});
    }
    setModelAttachments(entries: EnemyModelAttachment[]) {
        return this.command('enemy.setLookList', {list: 'attachments', entries}, {merge: 'appearance:attachments'}).ok;
    }
    removeAppearanceAttachment(index: number) {
        this.setModelAttachments((this.draft.appearance?.attachments ?? []).filter((_, at) => at !== index));
    }
    /** 部位（或 limb:编号 的原版肢体）的骨骼；模型没加载好或没有可认的骨骼时是 null。 */
    partHost(target: string): EnemyModelHost | null {
        const limb = this.hostLimbs().find(row => limbSelection(row.id) === target);
        if (limb) return limb.object ? this.ui.attachBone(limb.object) : null;
        const region = this.previewRegion(target);
        return region ? this.ui.attachHost(region) : null;
    }
    /** 部件挂在哪：null 是整只（模型根）；部位或肢体是它的骨骼，找不到时报错，不悄悄挂到别处。 */
    private hostOf(part: string | null): EnemyModelHost {
        const host = part === null ? {kind: 'enemy' as const, childPath: []} : this.partHost(part);
        if (!host) throw Error(t('enemy.composition.hostUnavailable'));
        return host;
    }
    /** 新增前先取得来源可见中心；第一笔作品改动就把源根补偿写下，已有挂件不会被重排。 */
    async addAttachment(part: string | null, source: ModelAttachmentSource) {
        // 带骨架的导入模型套在整只的人形骨架上（站在模型根上，不缩放），跟着骨骼动；其余按挂点摆。
        const skin = await this.skinOf(source);
        this.ui.signal.throwIfAborted();
        const host = skin ? this.hostOf(null) : this.hostOf(part),
            fit = skin ? null : await this.ui.initialAttachmentFit(source);
        this.ui.signal.throwIfAborted();
        if (fit) validateResourceTransform(fit.transform);
        const id = 'model:' + crypto.randomUUID(),
            latest = EnemyEdit.reading(this.context.latest(), this.ui);
        if (!jsonEqual(latest.hostOf(skin ? null : part), host)) {
            this.ui.report(Error(t('enemy.composition.hostUnavailable')));
            return;
        }
        if (!this.setModelAttachments([...latest.attachments(), newAttachment(id, source, host, fit, skin)])) return;
        this.context.seal();
        this.selectObject(attachmentSelection(id));
    }
    /** 复制几个部件：副本挨着原件稍微挪开一点，选中副本。 */
    duplicateAttachments(ids: readonly string[]) {
        const copies: string[] = [],
            rows = this.attachments().flatMap(row => {
                if (!ids.includes(row.id)) return [row];
                const copy = duplicatedAttachment(row, 'model:' + crypto.randomUUID());
                copies.push(copy.id);
                return [row, copy];
            });
        this.setModelAttachments(rows);
        this.context.seal();
        this.context.select(copies.map(attachmentSelection));
    }
    removeAttachments(ids: readonly string[]) {
        this.setModelAttachments(this.attachments().filter(row => !ids.includes(row.id)));
        this.context.seal();
    }
    /** 换模型：新模型和这只敌人的骨架之间没有核对过的映射时，随骨骼变形一并取消。 */
    /** 受击网格按新模型重新取。 */
    async replaceAttachments(ids: readonly string[], source: ModelAttachmentSource) {
        const skin = await this.skinOf(source);
        this.ui.signal.throwIfAborted();
        const {hitMesh} = await this.ui.initialAttachmentFit(source);
        this.ui.signal.throwIfAborted();
        const latest = EnemyEdit.reading(this.context.latest(), this.ui);
        latest.setModelAttachments(
            latest
                .attachments()
                .map(row =>
                    ids.includes(row.id)
                        ? replacedAttachment(row, {source, hitMesh, skin, whole: latest.hostOf(null)}, next => !!latest.deformRefusal(next))
                        : row
                )
        );
        this.context.seal();
    }
    /** 这个模型顶替的原版部位：那个部位不存在了（不画、无影子、不受击）；null 放回去。 */
    setReplaces(id: string, part: EnemyReplaceablePart | null) {
        this.updateAttachment(id, row => {
            const {replaces: _old, ...rest} = row;
            return part ? {...rest, replaces: part} : rest;
        });
        this.context.seal();
    }
    /** 改挂到另一个部位（null 是整只）：摆放留着，按新挂点的坐标算。随骨骼变形的部件只挂整只，挂到部位上就改回刚性。 */
    reattach(ids: readonly string[], part: string | null) {
        const host = this.hostOf(part);
        this.setModelAttachments(
            this.attachments().map(row => {
                // 套在骨架上的模型只挂整只。
                if (!ids.includes(row.id) || row.skin) return row;
                const next = {...row, host};
                return part !== null && next.deform ? withoutDeform(next) : next;
            })
        );
        this.context.seal();
    }
    /**
     * 这个部件为什么不能随骨骼变形；能时是 null。只有整只原版敌人模型能变形，而且它和这只敌人自己的骨架之间
     * 要有核对过的骨骼映射（enemy-skin-mapping.ts，与导出、游戏读同一份）。
     */
    deformRefusal(row: EnemyModelAttachment): {kind: 'source'} | EnemySkinRefusal | null {
        const source = row.source,
            model = this.ownModel();
        if (source.kind !== 'native' || source.selection !== null || !model) return {kind: 'source'};
        return enemySkinRefusal(source.locator.resourceName, model);
    }
    /**
     * 这个来源若是一件带骨架的导入模型，它套在这只敌人人形骨架上的绑定（默认人形映射，偏移为零）；不是时 null。
     * 带骨架却套不上（这只敌人没有人形骨架，或缺髋、脊柱、上臂、大腿）时报错，不悄悄当成普通挂件。
     */
    async skinOf(source: ModelAttachmentSource) {
        if (source.kind !== 'composed') return null;
        const flat = flattenComposedModel(source.snapshot);
        if (flat.parts.length || flat.importedParts.length !== 1) return null;
        const model = await loadImportedModel(flat.importedParts[0]!.resource);
        if (!model?.descriptor.skin) return null;
        const own = this.ownModel(),
            refusal = own ? enemySkinBindingRefusal(model, own) : {kind: 'host' as const};
        if (refusal)
            throw Error(
                refusal.kind === 'joints' ? t('enemy.modelAttachment.skinJoints', {joints: refusal.missing.join(', ')}) : t('enemy.modelAttachment.skinHost')
            );
        return enemySkinBinding(model, own!);
    }
    /** 套在骨架上的模型某一根骨头的位置偏移（米，模型自己的坐标；它下面的骨头一起动）。 */
    setSkinOffset(id: string, bone: string, offset: Vector3) {
        this.updateAttachment(id, row => (row.skin ? {...row, skin: withSkinOffset(row.skin, bone, offset)} : row));
        this.context.seal();
    }
    /** 打开随骨骼变形：部件改挂整只（摆放仍是静止姿势下相对整只的位置）；不能变形时不改并报原因。 */
    setDeform(id: string, on: boolean) {
        const row = this.attachments().find(value => value.id === id);
        if (!row) return;
        if (on && this.deformRefusal(row)) return;
        this.updateAttachment(id, value => (on ? withDeform(value, this.hostOf(null)) : withoutDeform(value)));
        this.context.seal();
    }
    /** 一个部位下面的骨骼段（第一项是部位本身），各有一个命令里用的稳定名字（骨骼路径，重名的加序号）；部位是整只、预览没建好或没有骨骼时是 null。 */
    boneRows(part: string | null): {id: string; name: string; depth: number; host: EnemyModelHost}[] | null {
        const base = part === null ? null : this.partHost(part);
        if (!base) return null;
        const seen = new Map<string, number>();
        return this.ui.boneChoices(base).map(bone => {
            const path = bone.host.childPath.join('/'),
                n = seen.get(path) ?? 0;
            seen.set(path, n + 1);
            return {id: n ? path + '#' + n : path, name: bone.name, depth: bone.depth, host: bone.host};
        });
    }
    /** 部件所在部位下面能细选的骨骼段（模型里真实的层级；第一项是部位本身）；模型没加载好、挂在整只上或挂点在别处时是 null。
     *  current 是部件现在挂的那一项；挂点在模型里找不到（改了模型）时是 -1。 */
    boneChoices(row: EnemyModelAttachment): {items: {value: string; label: string}[]; hosts: EnemyModelHost[]; current: number} | null {
        const rows = this.boneRows(this.attachmentHost(row));
        if (!rows?.length) return null;
        const known = LIMB_BONES as readonly string[];
        const name = (bone: string) => (known.includes(bone) ? t(`enemy.limbBone.${bone as LimbBone}`) : bone);
        const items = rows.map((bone, index) => ({
            value: String(index),
            label: '\u00A0\u00A0'.repeat(bone.depth) + (index === 0 ? t('enemy.composition.boneWhole', {name: name(bone.name)}) : name(bone.name))
        }));
        const same = (a: EnemyModelHost, b: EnemyModelHost) =>
            a.childPath.join('/') === b.childPath.join('/') && (!a.childIndices || !b.childIndices || a.childIndices.join('.') === b.childIndices.join('.'));
        return {items, hosts: rows.map(bone => bone.host), current: rows.findIndex(bone => same(bone.host, row.host))};
    }
    /** 把部件改挂到某一段骨骼上：摆放数值留着，按新骨骼算位置。 */
    reattachBone(ids: readonly string[], host: EnemyModelHost) {
        this.setModelAttachments(this.attachments().map(row => (ids.includes(row.id) ? {...row, host} : row)));
        this.context.seal();
    }
    updateAttachment(id: string, change: (row: EnemyModelAttachment) => EnemyModelAttachment) {
        this.setModelAttachments(this.attachments().map(row => (row.id === id ? change(deepCopyForgeJson(row)) : row)));
    }
    /** 几条攻击一起启用或停用：一笔撤销。 */
    setAbilitiesEnabled(indices: readonly number[], on: boolean) {
        const rows = this.abilities();
        this.applyNativeEdit(ABILITIES_ID, rows.map((row, index) => (indices.includes(index) ? {...row, Enabled: on} : row)) as unknown as JsonValue);
        this.context.seal();
    }
    /** 删掉几条攻击（它们自己的参数随之清掉）：返回能否用撤销退回。 */
    removeAbilities(indices: readonly number[]) {
        const rows = this.abilities();
        const undo = this.applyAbilities(rows.filter((_, index) => !indices.includes(index)) as unknown as JsonValue);
        this.context.seal();
        return !!undo;
    }
    /** 从这只敌人身上拿掉几条行为。 */
    removeBehaviors(ids: readonly string[]) {
        this.command('enemy.removeBehaviors', {mounts: [...ids]});
    }
    placementChanged(): boolean {
        return !!this.draft.appearance?.placement;
    }

    /** 摆放跟着选中的部位：没选是整只；肿瘤是那一个肿瘤；人形肢体是那一段；无人形骨架的附肢不能单独摆。 */
    placementTarget(): EnemyPlacementTarget | null {
        return this.placementTargetOf(this.activePart());
    }
    placementTargetOf(part: EnemyPartId | null): EnemyPlacementTarget | null {
        const region = part ? this.previewRegion(part) : null;
        if (!part || region === 'shell') return 'full';
        if (part.startsWith('tumor')) return part as EnemyPlacementTarget;
        return region && isLimbRegion(region) ? region : null;
    }
    appearanceTransform(target: EnemyPlacementTarget): ResourceTransform {
        return ownPlacement(this.draft.appearance, target);
    }
    applyAppearanceTransform(target: EnemyPlacementTarget, value: ResourceTransform) {
        validateResourceTransform(value);
        this.command('enemy.setLookEntry', {entry: 'placement', target, value}, {merge: 'appearance:placement:' + target});
    }
    placed(target: EnemyPlacementTarget): boolean {
        return !!this.draft.appearance?.placement?.[target];
    }
    /** 一个目标（整只 `full`、部位或肿瘤）自己的颜色与发光；没单独设过是 undefined（部位沿用整只）。 */
    partLook(target: EnemyLookTarget): ModelPartAppearance | undefined {
        return enemyLookOf(this.draft.appearance, target);
    }
    /** 画在一个部位上的颜色与发光，和导出的是同一份（`enemyBodyLooks`）。 */
    drawnLook(part: EnemyLookTarget): ModelPartAppearance | undefined {
        return enemyBodyLook(this.draft.appearance?.looks ?? [], this.partIds(), part);
    }
    /** 写下（或用 undefined 清掉）一个目标自己的颜色与发光；连续拖动合成一笔。 */
    setPartLook(target: EnemyLookTarget, look: ModelPartAppearance | undefined) {
        const kept = look && Object.keys(look).length ? look : undefined;
        if (kept) validateModelPartAppearance(kept);
        this.command('enemy.setLookEntry', {entry: 'look', target, ...(kept ? {value: kept} : {})}, {merge: 'appearance:look:' + target});
    }
    /** 部位没有自己的值时沿用的：整只的颜色（`full`）与整只默认发光（亮度按 1 显示）。 */
    wholeLook(): ModelPartAppearance | undefined {
        const appearance = this.draft.appearance,
            glow = appearance?.glowColor,
            look: ModelPartAppearance = {};
        const tint = enemyLookOf(appearance, 'full')?.tint;
        if (tint) look.tint = [...tint];
        if (glow) look.glow = {color: [glow[0], glow[1], glow[2]], brightness: 1};
        return Object.keys(look).length ? look : undefined;
    }
    /** 画布上拖动手柄作用的对象：选中的挂上的部件（`attachment:<id>`），否则是选中部位的摆放目标。 */
    stageTarget(): EnemyStageTarget | null {
        const picked = this.selected();
        return picked.kind === 'attachment' ? (attachmentSelection(picked.row.id) as EnemyStageTarget) : this.placementTarget();
    }
    /** 手柄拖完的结果写回作品：部件写自己的位姿，部位与整只写外观摆放。 */
    applyStageTransform(target: EnemyStageTarget, value: ResourceTransform) {
        if (target.startsWith('attachment:')) {
            validateResourceTransform(value);
            this.updateAttachment(target.slice('attachment:'.length), row => ({...row, transform: deepCopyForgeJson(value)}));
        } else this.applyAppearanceTransform(target as EnemyPlacementTarget, value);
    }

    /** 游戏里隐形：隐形怪的模型穿着原版隐形定制；别的模型整只（`full`）只画影子，肉囊照常显示。 */
    invisible(): boolean {
        if (invisibleByCustomization(this.ownModel())) return draftInvisible(this.draft);
        return enemyLookOf(this.draft.appearance, 'full')?.invisible === true;
    }
    /** 开关隐形，做法见 `invisibleByCustomization`。 */
    setInvisible(on: boolean) {
        this.command('enemy.setInvisible', {on});
    }

    private abilities(): NativeEnemyAbility[] {
        const parameter = this.parameter(ABILITIES_ID);
        if (!parameter) return [];
        const value = draftValue(this.draft, parameter);
        return (Array.isArray(value) ? value : []) as unknown as NativeEnemyAbility[];
    }
    /** 有没有侦测触手：触手参数只在攻击方式里有侦测（触手）这一项时起作用。 */
    scoutTentacles(): boolean {
        return this.abilities().some(row => row.AbilityType === DETECTION_ABILITY);
    }

    /** 来源敌人原版的部位缩放，按字段名；预览模型里烘进去的就是这一份。 */
    vanillaProportions(): Record<string, JsonValue | undefined> {
        const result: Record<string, JsonValue | undefined> = {};
        for (const field of new Set(Object.values(ENEMY_PROPORTION_BONES))) {
            const parameter = this.currentPrototype().parameters.find(row => row.id === 'enemyData.ModelDatas[0].' + field);
            if (parameter) result[field] = Object.hasOwn(this.draft.baseValues, parameter.id) ? this.draft.baseValues[parameter.id] : parameter.value;
        }
        return result;
    }

    /** 部位缩放相对原版的倍数，供预览把对应骨骼放大缩小。原版值是 0 的轴按一个很小的下限取值。 */
    proportions(): EnemyProportions {
        const draft = this.draft,
            prototype = this.currentPrototype(),
            result: EnemyProportions = {};
        const vector = (value: JsonValue | undefined): [number, number, number] | null => {
            if (!isRecord(value)) return null;
            const axes = [value.x, value.y, value.z];
            return axes.every(axis => typeof axis === 'number') ? (axes as [number, number, number]) : null;
        };
        const vanillaValues = this.vanillaProportions();
        for (const field of new Set(Object.values(ENEMY_PROPORTION_BONES))) {
            const parameter = prototype.parameters.find(row => row.id === 'enemyData.ModelDatas[0].' + field);
            if (!parameter) continue;
            const value = vector(draftValue(draft, parameter)),
                vanilla = vector(vanillaValues[field]);
            if (!value || !vanilla) continue;
            const factor = value.map((axis, index) => axis / Math.max(vanilla[index], 1e-4)) as [number, number, number];
            if (factor.some(axis => axis !== 1)) result[field] = factor;
        }
        return result;
    }
}
