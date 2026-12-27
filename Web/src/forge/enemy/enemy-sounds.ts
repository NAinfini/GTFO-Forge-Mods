import {customSoundKey, readCustomSound, type CustomSound} from '../custom-sound.ts';
import {isRecord, errorMessage} from '../json.ts';

/** 声音表的每一行：一个原版事件，名字与 ForgeEnemy 的 `sounds` 键相同。来源三种：游戏声音（写进变体自己的字段，原版路径照常
 *  放，带 Wwise 的遮挡与混响）、我的、社区（这个事件只放这段声音，原版那段不再响）。
 *  休眠空闲按间隔反复：睡着时游戏每隔一段随机时间（敌人预制体自带的间隔）再发一次，开始察觉时也发一次；自定义声音在同一只敌人上放完才接下一次。
 *  不在表里的：爬梯（游戏代码不读这个字段，写什么都不响）、大触手三项（游戏发在触手自己的发声器上，找不到敌人身体，自定义声音跟不上）。 */
export const ENEMY_SOUND_SLOTS = [
    'hurtSmall',
    'hurtBig',
    'die',
    'hibernateDie',
    'attackWindUp',
    'attackFire',
    'meleeForward',
    'meleeBackward',
    'scream',
    'walk',
    'run',
    'jumpStart',
    'jumpInAir',
    'jumpLand',
    'heartbeatPulse',
    'hibernateIdle',
    'hibernateDetectionStart',
    'hibernateWakeUp',
    'stuckInGlue',
    'releaseFromGlue'
] as const;
export type EnemySoundSlot = (typeof ENEMY_SOUND_SLOTS)[number];

/** 字段表里已有的行：选游戏声音写的就是这个字段（草稿的 `values`），只有一份。没列的三行（腾空、两个近战）字段表没有。 */
const SLOT_PARAMETERS: Partial<Record<EnemySoundSlot, string>> = {
    hurtSmall: 'sfx.SFX_ID_hurtSmall',
    hurtBig: 'sfx.SFX_ID_hurtBig',
    die: 'sfx.SFX_ID_die',
    hibernateDie: 'sfx.SFX_ID_hibernateDie',
    attackWindUp: 'sfx.SFX_ID_attackWindUp',
    attackFire: 'sfx.SFX_ID_attackFire',
    scream: 'sfx.SFX_ID_scream',
    walk: 'sfx.SFX_ID_walk',
    run: 'sfx.SFX_ID_run',
    jumpStart: 'sfx.SFX_ID_JumpStart',
    jumpLand: 'sfx.SFX_ID_JumpLand',
    heartbeatPulse: 'sfx.SFX_ID_heartbeatPulse',
    hibernateIdle: 'sfx.SFX_ID_hibernateIdle',
    hibernateDetectionStart: 'sfx.SFX_ID_hibernateDetectionStart',
    hibernateWakeUp: 'sfx.SFX_ID_hibernateWakeUp',
    stuckInGlue: 'sfx.SFX_ID_stuckInGlue',
    releaseFromGlue: 'sfx.SFX_ID_releaseFromGlue'
};
export const enemySoundParameter = (slot: EnemySoundSlot): string | undefined => SLOT_PARAMETERS[slot];

/** 草稿里一行的选择。声音记录和行为文档的 `audio` 同一种：本机音频带字节，社区音频和发布存下的只留引用。 */
export type EnemySoundChoice = CustomSound | {gameEvent: number};
export type EnemySounds = Partial<Record<EnemySoundSlot, EnemySoundChoice>>;
export const enemySoundIsCustom = (choice: EnemySoundChoice | undefined): choice is CustomSound => !!choice && 'reference' in choice;
export const enemyCustomSounds = (sounds: EnemySounds | undefined): CustomSound[] => Object.values(sounds ?? {}).filter(enemySoundIsCustom);

export function enemySoundProblems(value: unknown): string[] {
    if (!isRecord(value) || !Object.keys(value).length) return ['sounds must name at least one event'];
    const problems: string[] = [];
    for (const [slot, choice] of Object.entries(value)) {
        if (!(ENEMY_SOUND_SLOTS as readonly string[]).includes(slot)) {
            problems.push('unknown sound event ' + slot);
            continue;
        }
        if (isRecord(choice) && Object.hasOwn(choice, 'gameEvent')) {
            if (Object.keys(choice).length !== 1 || !Number.isSafeInteger(choice.gameEvent) || (choice.gameEvent as number) <= 0)
                problems.push(slot + ': invalid game sound');
            else if (SLOT_PARAMETERS[slot as EnemySoundSlot]) problems.push(slot + ': this event keeps its game sound in its field');
            continue;
        }
        try {
            readCustomSound(choice);
        } catch (error) {
            problems.push(slot + ': ' + errorMessage(error));
        }
    }
    return problems;
}

/** 包里的两部分：ForgeEnemy 读的 `{事件: 音频文件的 revision 或游戏声音编号}`（游戏端按 revision 在本包和依赖包里找文件），和要带进包的声音（几个事件选同一段只带一份）。 */
export function enemySoundExport(sounds: EnemySounds): {sounds: Record<string, string | number>; audio: CustomSound[]} {
    const audio = new Map<string, CustomSound>(),
        ids: Record<string, string | number> = {};
    for (const slot of ENEMY_SOUND_SLOTS) {
        const choice = sounds[slot];
        if (!choice) continue;
        if (!enemySoundIsCustom(choice)) {
            ids[slot] = choice.gameEvent;
            continue;
        }
        ids[slot] = choice.reference.revision;
        audio.set(customSoundKey(choice.reference), choice);
    }
    return {sounds: ids, audio: [...audio.values()]};
}
