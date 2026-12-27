import {behaviorDocument, type BehaviorLibrary} from '../behavior-library.ts';
import type {GraphDocument} from '../graph-document.ts';

// 攻击附带效果：每种效果是一份官方可拆模板挂在这只敌人上。检查器的开关和聊天助手的命令用的是同一张表。

export interface EnemyAttackEffect {
    key: 'bleed' | 'infection' | 'knockback' | 'explosion' | 'stamina' | 'doorBreaker' | 'regeneration';
    /** The official templates that stand for the effect; the first is what switching it on mounts. */
    templates: readonly string[];
    /** The values shown in the inspector row: ids of the template's inputs. */
    basic: readonly string[];
    /** A basic value the game only takes in fixed steps (the door hit comes in two strengths): the allowed values with the name of each. */
    steps?: Readonly<Record<string, readonly (readonly [number, 'smashLight' | 'smashHeavy'])[]>>;
}
export const ENEMY_REGENERATION_TEMPLATE = 't-enemy-regeneration',
    ENEMY_DAMAGED_REGENERATION_TEMPLATE = 't-enemy-damaged-regeneration';
export const ENEMY_ATTACK_EFFECTS: readonly EnemyAttackEffect[] = [
    {key: 'bleed', templates: ['t-enemy-attack-bleed'], basic: ['bleed_chance', 'bleed_damage', 'bleed_interval', 'bleed_ticks']},
    {key: 'infection', templates: ['t-enemy-attack-infection'], basic: ['infection_amount']},
    {key: 'knockback', templates: ['t-enemy-attack-knockback'], basic: ['push_strength', 'push_vertical']},
    {key: 'explosion', templates: ['t-enemy-attack-explosion'], basic: ['blast_damage', 'blast_radius']},
    {key: 'stamina', templates: ['t-enemy-drain-stamina'], basic: ['drain_amount', 'drain_amount_in_combat']},
    {
        key: 'doorBreaker',
        templates: ['t-enemy-door-breaker'],
        basic: ['door_damage'],
        steps: {
            door_damage: [
                [1, 'smashLight'],
                [2, 'smashHeavy']
            ]
        }
    },
    {key: 'regeneration', templates: [ENEMY_REGENERATION_TEMPLATE, ENEMY_DAMAGED_REGENERATION_TEMPLATE], basic: ['heal_amount', 'heal_interval']}
];

export interface MountedEffect {
    referenceId: string;
    templateId: string;
    document: GraphDocument;
}
/** The official effect templates mounted on the enemy, with their documents. */
export function mountedEffects(library: BehaviorLibrary | undefined): MountedEffect[] {
    return (library?.references ?? []).flatMap(row => {
        const document = row.behavior === undefined ? null : behaviorDocument(library, row.id);
        return document?.nameSource?.kind === 'template' ? [{referenceId: row.id, templateId: document.nameSource.id, document}] : [];
    });
}
