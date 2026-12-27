import {CustomAnimationError, readCustomAnimation, type CustomAnimation} from '../custom-animation.ts';
import {CustomSoundError} from '../custom-sound.ts';
import {isRecord, errorMessage} from '../json.ts';
import {t} from '../../shared/i18n/i18n.ts';
import bodies from './enemy-action-bodies.json' with {type: 'json'};

/** 一只敌人的动作或音频记录读不进来（字节与版本号对不上等）：消息点名这只敌人，直接给作者看。 */
export class EnemyResourceError extends Error {}
/** 读一只敌人带的动作与音频记录（地图里的敌人块、备份里的敌人作品）；读不进来时换成点名敌人的 `EnemyResourceError`。 */
export function withEnemyName<T>(enemy: string, read: () => T): T {
    try {
        return read();
    } catch (error) {
        if (error instanceof CustomAnimationError || error instanceof CustomSoundError)
            throw new EnemyResourceError(t('authoringMessages.englisherrors.enemyResource', {enemy, problem: error.message}), {cause: error});
        throw error;
    }
}
/** 读入时被拒、消息已是给作者的话的资源记录：版本号对不上的动作或音频，或点名了敌人的那一条。入口照原样显示它。 */
export const isAuthorResourceRefusal = (error: unknown): error is Error =>
    error instanceof EnemyResourceError ||
    (error instanceof CustomAnimationError && error.code === 'animation-revision-mismatch') ||
    (error instanceof CustomSoundError && error.code === 'audio-revision-mismatch');

/** 动作表的每一行：一组原版动画状态，名字与 ForgeEnemy 的 `actions` 键相同。来源三种：游戏（别的敌人或这只敌人自己的原版片段，
 *  运行时从游戏里读，不进包）、我的、社区。游戏的动画机照常跑，换的只是身体的姿势，所以攻击时机、判定和移动都不变。 */
export const ENEMY_ACTION_SLOTS = [
    'idle',
    'walk',
    'run',
    'ranged',
    'melee',
    'hitLight',
    'hitHeavy',
    'death',
    'wake',
    'scream',
    'hibernate',
    'jump',
    'ladder'
] as const;
export type EnemyActionSlot = (typeof ENEMY_ACTION_SLOTS)[number];

/** 一个原版片段：`enemy` 是拥有它的敌人的游戏编号。 */
export interface EnemyGameAction {
    enemy: number;
    clip: string;
}
export type EnemyActionChoice = CustomAnimation | {game: EnemyGameAction};
export type EnemyActions = Partial<Record<EnemyActionSlot, EnemyActionChoice>>;
export const enemyActionIsCustom = (choice: EnemyActionChoice | null | undefined): choice is CustomAnimation => !!choice && 'reference' in choice;
export const enemyCustomActions = (actions: EnemyActions | undefined): CustomAnimation[] => Object.values(actions ?? {}).filter(enemyActionIsCustom);
export const enemyActionName = (choice: EnemyActionChoice) => (enemyActionIsCustom(choice) ? choice.name : choice.game.clip);

export function enemyActionProblems(value: unknown): string[] {
    if (!isRecord(value) || !Object.keys(value).length) return ['actions must name at least one action'];
    const problems: string[] = [];
    for (const [slot, choice] of Object.entries(value)) {
        if (!(ENEMY_ACTION_SLOTS as readonly string[]).includes(slot)) {
            problems.push('unknown action ' + slot);
            continue;
        }
        if (isRecord(choice) && Object.hasOwn(choice, 'game')) {
            const game = choice.game;
            if (
                Object.keys(choice).length !== 1 ||
                !isRecord(game) ||
                !Number.isSafeInteger(game.enemy) ||
                Number(game.enemy) <= 0 ||
                typeof game.clip !== 'string' ||
                !game.clip
            )
                problems.push(slot + ': invalid game action');
            continue;
        }
        try {
            readCustomAnimation(choice);
        } catch (error) {
            problems.push(slot + ': ' + errorMessage(error));
        }
    }
    return problems;
}

/** 包里的两部分：ForgeEnemy 读的 `{动作: 动作文件的 revision 或 {enemy, clip}}`（游戏端按 revision 在本包和依赖包里找文件），和要带进包的动作（几行选同一段只带一份）。 */
export function enemyActionExport(actions: EnemyActions): {actions: Record<string, string | EnemyGameAction>; animations: CustomAnimation[]} {
    const animations = new Map<string, CustomAnimation>(),
        rows: Record<string, string | EnemyGameAction> = {};
    for (const slot of ENEMY_ACTION_SLOTS) {
        const choice = actions[slot];
        if (!choice) continue;
        if (!enemyActionIsCustom(choice)) {
            rows[slot] = {enemy: choice.game.enemy, clip: choice.game.clip};
            continue;
        }
        rows[slot] = choice.reference.revision;
        animations.set(choice.reference.revision, choice);
    }
    return {actions: rows, animations: [...animations.values()]};
}

/** 动作目录（`enemy-editor-profiles.json` 每只敌人的 `actions`）里这张表用到的部分。 */
export interface EnemyActionClip {
    clip: string;
    category: string;
    duration: number;
}
/** 身体换不了动作的原因，即游戏端 ForgeVisual `Models.BindJoints` 的拒绝码：`no-humanoid-body` 不是人形身体，`skeleton` 骨架对不上。 */
export type EnemyActionRefusal = 'no-humanoid-body' | 'skeleton';
export interface EnemyActionCatalog {
    enemy: number | null;
    refusal: EnemyActionRefusal | null;
    clips: EnemyActionClip[];
}
const refusedBodies = bodies.refused as Record<string, EnemyActionRefusal>;
/** 目录一行在游戏里的片段名：目录的 `clip` 是导出文件名，导出工具给同名片段加了 `_数字` 后缀（`sourceNameResolution` 记着），
 *  游戏里按名字找的是原名。导出名与游戏名对不上、又没记原名的行，游戏里找不到，不给选。 */
function gameClipName(row: Record<string, unknown>): string | null {
    const clip = row.clip,
        resolution = String(row.sourceNameResolution ?? '');
    if (typeof clip !== 'string') return null;
    if (resolution.startsWith('Exact native clip name')) return clip;
    if (resolution.startsWith('AssetRipper suffix resolved')) return clip.replace(/_\d+$/, '');
    return null;
}
/** 哪些身体换不了，和游戏用同一份事实：同目录 `enemy-action-bodies.json` 记录游戏里绑定每种原版敌人身体时的拒绝码。目录里不是人形动画的（飞虫，探针不跑）算没有人形身体；目录没这只敌人的动作记录时不下结论。
 *  片段按游戏名列出，同名的只留一行（游戏按名字只取得到一段）。 */
export function enemyActionCatalog(actions: unknown): EnemyActionCatalog {
    if (!isRecord(actions)) return {enemy: null, refusal: null, clips: []};
    const named = new Map<string, EnemyActionClip>();
    for (const row of Array.isArray(actions.clips) ? actions.clips : []) {
        if (!isRecord(row) || typeof row.category !== 'string' || typeof row.duration !== 'number') continue;
        const clip = gameClipName(row);
        if (clip !== null && !named.has(clip)) named.set(clip, {clip, category: row.category, duration: row.duration});
    }
    const clips = [...named.values()];
    const enemy = typeof actions.enemyId === 'number' ? actions.enemyId : null;
    const refusal = actions.category !== 'sampled-actions-available' ? 'no-humanoid-body' : (enemy !== null && refusedBodies[enemy]) || null;
    return {enemy, refusal, clips};
}
/** 换不了的提示，玩家看的话。 */
export const enemyActionRefusalText = (refusal: EnemyActionRefusal) =>
    refusal === 'skeleton' ? t('enemy.actions.wrongSkeleton') : t('enemy.actions.notHuman');
/** 原版死亡窗口（秒）：`ES_Hitreact.ActivateState` 每次死亡在这个范围里随机一个，到点进布娃娃，和片段长度无关，所有敌人一样。 */
export const ENEMY_DEATH_WINDOW = {min: 0.1, max: 0.3} as const;
