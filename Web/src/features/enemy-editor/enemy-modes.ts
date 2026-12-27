// 敌人工坊的三个模式：数值、攻击、外观。模式栏只切模式，检查器、视口叠加层和底部表格一起跟着换；
// 选中的东西不变（选着头部切到外观，就是头部的外观）。一个字段属于哪个模式也在这里定，问题和「改动」定位时先切过去。
import {ABILITIES_ID, TENTACLE_IDS} from '../../forge/enemy/enemy-authoring-fields.ts';
import {abilitySpecificField, fieldGroup} from './enemy-editing.ts';

export const ENEMY_MODES = ['stats', 'attack', 'appearance'] as const;
export type EnemyMode = (typeof ENEMY_MODES)[number];

/** 外壳给的模式 id 换成敌人的模式；没有或认不出时是数值。 */
export const enemyMode = (mode: string | null | undefined): EnemyMode =>
    (ENEMY_MODES as readonly string[]).includes(mode ?? '') ? (mode as EnemyMode) : 'stats';

/** 侦测攻击自己的字段（触须、尖叫）：在那一条攻击里改。 */
const DETECTION_FORGE_BLOCKS = ['eec.Detection.Feeler', 'eec.Ability.ScoutScream', 'eec.Detection.Screaming'];
export function detectionField(id: string): boolean {
    if (id.startsWith('parameter:')) return TENTACLE_IDS.includes(id.slice(10));
    if (id.startsWith('forge:')) {
        const block = id.slice(6).split(':')[0]!;
        return DETECTION_FORGE_BLOCKS.includes(block);
    }
    return false;
}

/** 一个字段定位 id 所在的模式。 */
export function fieldMode(id: string): EnemyMode {
    if (id.startsWith('appearance:') || id.includes('.look.') || id.endsWith('.host') || id === 'group:appearance') return 'appearance';
    if (id.startsWith('ability:') || id === 'parameter:' + ABILITIES_ID || abilitySpecificField(id) || detectionField(id) || id.startsWith('spawning:'))
        return 'attack';
    const group = fieldGroup(id);
    if (group === 'appearance') return 'appearance';
    if (group === 'attack') return 'attack';
    return 'stats';
}
