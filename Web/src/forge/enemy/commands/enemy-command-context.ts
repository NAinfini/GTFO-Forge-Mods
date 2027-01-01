import {CommandFailure, type AnyPageCommand} from '../../lib/page-commands.ts';
import type {GraphDocument} from '../../graph-document.ts';
import type {EnemyModelAttachment, EnemyModelHost, ModelAttachmentSource} from '../../model-assembly.ts';
import type {EnemySkinBinding} from '../enemy-skin-link.ts';
import type {CustomSound} from '../../custom-sound.ts';
import type {CustomAnimation} from '../../custom-animation.ts';
import type {ModelHitMesh} from '../../model-hit-mesh.ts';
import type {ResourceTransform} from '../../resource-contracts.ts';

export interface EnemyAttachmentFit {
    transform: ResourceTransform;
    hitMesh: ModelHitMesh | null;
}
import type {EnemyAppearance, EnemyDraft, EnemyPartId, ProfilePrototype} from '../enemy-editor-model.ts';

/** 敌人命令的草稿是作品本身的一份浅拷贝：命令用 `enemy-editor-model.ts` 里不改原对象的纯函数算出新作品，再把它的字段写回这份拷贝。 */
export type EnemyCommandDraft = EnemyDraft;

/** 命令读的外部输入：这只敌人的原型与部位，以及界面给出的下拉选项（选项的文字来自界面这一层）。 */
export interface EnemyCommandEnv {
    prototype: ProfilePrototype;
    /** 这只敌人身上能按名字说的部位。 */
    partIds: readonly EnemyPartId[];
    /** 由核心加采集肢体组成的敌人（克拉肯这类）：部位是编号的肢体，不能按名字改。 */
    limbLayout: boolean;
    /** 一个下拉字段的可选项（值已是文字）；不是下拉字段时是 null。 */
    choices(parameterId: string): readonly {value: string; label: string}[] | null;
    now(): number;
    /** 草稿的外观改好并收成最简；这只敌人没有认得的本体模型时原样返回。 */
    editAppearance(draft: EnemyDraft, change: (appearance: EnemyAppearance) => void): EnemyDraft;
    /** 能拿来换部位或换皮的原版模型：模型文件路径与玩家叫法。 */
    modelChoices(): readonly {model: string; name: string}[];
    /** 一份官方效果模板锁到这只敌人上的行为文档；挂不上时抛出原因。 */
    effectDocument(draft: EnemyDraft, templateId: string): GraphDocument;
    /** 材质数值里这只敌人的模型支持的属性：名字、原版的值（原版各处不一致时没有）与见过的值。 */
    materialFloats(): readonly {name: string; baseline: number | undefined; values: readonly number[]}[];
    /** 能当出生来源的作者敌人（工作区里别的作品）。 */
    spawnDrafts(): readonly {id: string; name: string}[];
    /** 原版敌人的名字（玩家的叫法）。 */
    enemyName(enemyId: number): string;
    /** 一个部位（null 是整只）在模型上挂东西的位置；预览还没建好时最多等一小会儿，等不到就抛出原因，不用别处代替。 */
    attachHost(part: string | null): Promise<EnemyModelHost>;
    /** 一个部位下的某段骨骼作挂点（bone 是 enemy_attachments 给这个部位列出的骨骼 id）；预览还没建好时最多等一小会儿，找不到就抛出原因，不用别处代替。 */
    boneHost(part: string, bone: string): Promise<EnemyModelHost>;
    /** 带骨架的导入模型套在这只敌人人形骨架上的绑定（偏移为零）；不是带骨架的模型时是 null；套不上时抛出原因。 */
    attachmentSkin(source: ModelAttachmentSource): Promise<EnemySkinBinding | null>;
    /** 部件为什么不能随骨骼变形（给玩家看的话）；能时是 null。 */
    deformRefusal(row: EnemyModelAttachment): string | null;
    /** 作者音频库里的一段声音（id 来自 enemy_sounds）；找不到时抛出原因。 */
    librarySound(id: string): Promise<CustomSound>;
    /** 作者动作库里的一段动画（id 来自 enemy_actions）；找不到时抛出原因。 */
    libraryAnimation(id: string): Promise<CustomAnimation>;
    /** 能挂东西的部位：值（部位 id、limb:编号，空串是整只）与名字。 */
    hostChoices(): readonly {value: string; label: string}[];
    /** 模型库里的原版模型（id）或作者存的模型（work:编号）作为挂件来源；找不到或不能挂时抛出原因。 */
    attachmentSource(id: string): Promise<ModelAttachmentSource>;
    /** 挂件的第一个摆放与受击形状：按来源的真实几何，使可见中心落在挂点；受击形状是模型的可见包围盒（没有几何时是 null）。 */
    attachmentFit(source: ModelAttachmentSource): Promise<EnemyAttachmentFit>;
    /** 社区里公开的一段声音（id 来自 enemy_sounds 的社区列表），只带引用与快照；取不到时抛出原因。 */
    communitySound(id: string): Promise<CustomSound>;
    /** 社区里公开的一段动画，同上。 */
    communityAnimation(id: string): Promise<CustomAnimation>;
    /** 游戏里有没有这个编号的声音事件。 */
    gameSound(id: number): Promise<boolean>;
    /** 能挂到这只敌人身上的行为：官方模板（连同要填的值）、行为工坊里存的、社区公开的，或锁到这只敌人的空白行为；挂不上时抛出原因。 */
    behaviorToMount(draft: EnemyDraft, choice: {from: EnemyBehaviorSource; id?: string; values?: Record<string, string>}): Promise<GraphDocument>;
}
export const enemyBehaviorSources = ['template', 'saved', 'community', 'blank'] as const;
export type EnemyBehaviorSource = (typeof enemyBehaviorSources)[number];
export type EnemyCommand = AnyPageCommand<EnemyCommandDraft, EnemyCommandEnv>;

/** 把算出的新作品写回命令的草稿：新作品里没有的键（删掉的覆盖项）也要从草稿里去掉。 */
export function replaceDraft(draft: EnemyCommandDraft, next: EnemyDraft): void {
    for (const key of Object.keys(draft)) if (!(key in next)) delete (draft as unknown as Record<string, unknown>)[key];
    Object.assign(draft, next);
}

export const notFound = (what: string, path: string) => new CommandFailure('NOT_FOUND', what + ' not found', path);
