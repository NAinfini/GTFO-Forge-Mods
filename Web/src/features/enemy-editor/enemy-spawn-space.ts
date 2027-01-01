import type {SpawnRequirements} from '../../forge/spawn-space.ts';
import {
    automaticEnemySpawnSpace,
    createDraft,
    prototypeById,
    type EnemyDraft,
    type EnemyProfile,
    type ProfilePrototype
} from '../../forge/enemy/enemy-editor-model.ts';
import {compareEnemySpawnSpace, vanillaSpawnGroups, type EnemySpawningAttack} from '../../forge/enemy/enemy-spawning.ts';
import {enemyBlockName} from './enemy-choice-labels.ts';

export interface SpawnFit {
    name: string;
    result: 'unknown' | 'different' | 'compatible';
}
const completeSpace = (draft: EnemyDraft, prototype: ProfilePrototype): SpawnRequirements | undefined => {
    if (draft.spawnRequirements) return draft.spawnRequirements;
    const automatic = automaticEnemySpawnSpace(prototype, draft);
    return automatic && automatic.height !== null ? {...automatic, height: automatic.height, navProfile: '', requiredTags: [], excludedTags: []} : undefined;
};
/** 一条刷怪攻击刷的每种敌人放不放得进母体的出生位置；没换过来源时是空表。`drafts` 是作者自己的敌人（含母体这只）。 */
export function spawnFits(
    draft: EnemyDraft,
    prototype: ProfilePrototype,
    attack: EnemySpawningAttack | undefined,
    drafts: readonly EnemyDraft[],
    profile: EnemyProfile
): SpawnFit[] {
    if (!attack) return [];
    const parent = completeSpace(draft, prototype),
        {choice} = attack;
    const vanilla = (enemyId: number): SpawnFit['result'] => {
        const own = profile.prototypes.find(row => row.variants.some(variant => variant.enemyIdText === String(enemyId))),
            variant = own?.variants.find(row => row.enemyIdText === String(enemyId));
        if (!own || !variant) return 'unknown';
        const child = createDraft({profile, prototypeId: own.id, variant, id: 'spawn-space', now: 0});
        return compareEnemySpawnSpace(parent, completeSpace(child, own));
    };
    if (choice.kind === 'group') {
        const members = vanillaSpawnGroups().find(row => row.id === choice.groupId)?.members ?? [];
        return members.length
            ? members.map(row => ({name: enemyBlockName(String(row.id), profile), result: vanilla(row.id)}))
            : [{name: choice.name, result: 'unknown'}];
    }
    const target = choice.enemy;
    if (target.kind === 'vanilla') return [{name: target.name, result: vanilla(target.enemyId)}];
    const child = drafts.find(row => row.id === target.draftId),
        own = child && prototypeById(profile, child.prototypeId);
    return [{name: target.name, result: child && own ? compareEnemySpawnSpace(parent, completeSpace(child, own)) : 'unknown'}];
}
