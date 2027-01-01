import type {JsonValue} from '../contracts.ts';
import {deepCopyForgeJson, isRecord} from '../json.ts';
import {ABILITIES_ID} from './enemy-authoring-fields.ts';
import type {NativeEnemyAbility} from './enemy-authoring-reference.ts';
import {attackVanillaUses} from './enemy-attack-forms.ts';
import {draftValue, enemyProfileResource, isDraftEditable, rangeOf, setDraftValue, type EnemyDraft, type ProfilePrototype} from './enemy-editor-model.ts';
import {
    ENEMY_ABILITY_GROUP_PREFABS,
    enemyForgeFields,
    withEnemyForgeValue,
    type EnemyAbilityParameterGroup,
    type EnemyForgeValue
} from './enemy-forge-fields.ts';
import {reindexEnemySpawningAttacks, type EnemySpawningAttack} from './enemy-spawning.ts';

// 攻击方式列表（原生 AI_Abilities）的写法：检查器和聊天助手的命令共用。改列表时，去掉的那种能力自己的那组参数一起清空，
// 刷怪攻击的设置跟着攻击的新序号走。

const sameAbilityIdentity = (a: NativeEnemyAbility, b: NativeEnemyAbility) => a.AbilityType === b.AbilityType && a.AbilityPrefab === b.AbilityPrefab;
/** Native lists have no author IDs: use type/prefab and occurrence for transient selection. */
export function abilitySelectionIds(rows: readonly NativeEnemyAbility[]): string[] {
    return rows.map(
        (row, index) =>
            'ability:' + JSON.stringify([row.AbilityType, row.AbilityPrefab, rows.slice(0, index).filter(other => sameAbilityIdentity(other, row)).length])
    );
}
export const sameAttack = sameAbilityIdentity;

/** 一份攻击方式列表里有哪几种带参数的能力：按原版能力资源名认。 */
export function abilityGroupsOf(value: JsonValue | undefined): Set<EnemyAbilityParameterGroup> {
    const prefabs = (Array.isArray(value) ? value : []).flatMap(row =>
        isRecord(row) && typeof row.AbilityPrefab === 'string' ? [row.AbilityPrefab.split('/').pop()!] : []
    );
    return new Set(
        (Object.entries(ENEMY_ABILITY_GROUP_PREFABS()) as [EnemyAbilityParameterGroup, string][])
            .filter(([, prefix]) => prefabs.some(name => name.startsWith(prefix)))
            .map(([group]) => group)
    );
}

/** The attacks of the draft, in order. */
export function draftAttacks(draft: EnemyDraft, prototype: ProfilePrototype): NativeEnemyAbility[] {
    const parameter = prototype.parameters.find(row => row.id === ABILITIES_ID);
    const value = parameter ? draftValue(draft, parameter) : [];
    return (Array.isArray(value) ? value : []) as unknown as NativeEnemyAbility[];
}

// ---- 出手距离 ----

/**
 * 普通敌人只用槽 1（近处）和槽 2（远处）的攻击，够不够得着看它自己行为块的这两项（build 20403457，`EB_InCombat*`）：
 * 目标距离小于上限才出手，上限是 0 的那一槽永远不出手。换到别的身体上的攻击因此要连同来源敌人的出手距离一起带过来。
 */
const ATTACK_REACH_FIELDS: Record<number, string | undefined> = {1: 'behavior.MeleeAttackDistance', 2: 'behavior.RangedAttackDistance'};
export interface AttackReach {
    /** 攻击在列表里的序号。 */
    index: number;
    /** 这一槽的出手距离字段。 */
    field: string;
    /** 来源敌人的原版值；原版哪只都没有时为空。 */
    value?: {Min: number; Max: number};
}
/** 原版用这种攻击的敌人的出手距离：先看也放在这个槽位的，没有就看它们自己放的那个槽位；几只不一样时取最常见的。 */
function sourceReach(ability: Pick<NativeEnemyAbility, 'AbilityType' | 'AbilityPrefab'>): AttackReach['value'] {
    const uses = attackVanillaUses(ability.AbilityPrefab),
        sameSlot = uses.filter(use => use.slot === ability.AbilityType);
    for (const pool of [sameSlot, uses]) {
        const counts = new Map<string, {value: {Min: number; Max: number}; count: number}>();
        for (const use of pool) {
            const field = ATTACK_REACH_FIELDS[use.slot];
            for (const prototype of field ? enemyProfileResource.get().prototypes : []) {
                const variant = prototype.variants.find(row => row.enemyIdText === use.enemy);
                if (!variant) continue;
                const {min, max} = rangeOf(variant.values[field!] ?? prototype.parameters.find(row => row.id === field)?.value);
                if (max <= 0) continue;
                const key = min + ':' + max,
                    row = counts.get(key);
                if (row) row.count++;
                else counts.set(key, {value: {Min: min, Max: max}, count: 1});
            }
        }
        const best = [...counts.values()].sort((a, b) => b.count - a.count)[0];
        if (best) return best.value;
    }
    return undefined;
}
/** 开着、但这只敌人那一槽的出手距离是 0 所以永远不出手的攻击。 */
export function unreachableAttacks(draft: EnemyDraft, prototype: ProfilePrototype): AttackReach[] {
    return draftAttacks(draft, prototype).flatMap((row, index) => {
        const field = ATTACK_REACH_FIELDS[row.AbilityType],
            parameter = field ? prototype.parameters.find(entry => entry.id === field) : undefined;
        if (!row.Enabled || !field || !parameter || rangeOf(draftValue(draft, parameter)).max > 0) return [];
        const value = sourceReach(row);
        return [{index, field, ...(value ? {value} : {})}];
    });
}
/** 给够不着的攻击填上来源敌人的原版出手距离；`only` 限定填哪几条。 */
export function fillAttackReach(
    draft: EnemyDraft,
    prototype: ProfilePrototype,
    now: number,
    only: (index: number) => boolean = () => true
): {draft: EnemyDraft; filled: AttackReach[]} {
    const filled: AttackReach[] = [];
    let next = draft;
    for (const row of unreachableAttacks(draft, prototype)) {
        if (!only(row.index) || !row.value || filled.some(other => other.field === row.field) || !isDraftEditable(draft, prototype, row.field)) continue;
        next = setDraftValue(next, row.field, row.value, now);
        filled.push(row);
    }
    return {draft: next, filled};
}

interface ClearedAbilityParameter {
    block: string;
    path: string;
    value: EnemyForgeValue;
}
export interface AbilityUndo {
    documentId: string;
    values: EnemyDraft['values'];
    cleared: readonly ClearedAbilityParameter[];
    spawningAttacks?: EnemySpawningAttack[];
}

/** The ability groups a new list drops (and so clears the edited parameters of). */
export function droppedAbilityGroups(draft: EnemyDraft, prototype: ProfilePrototype, value: JsonValue): EnemyAbilityParameterGroup[] {
    const before = abilityGroupsOf(draftAttacks(draft, prototype) as unknown as JsonValue),
        after = abilityGroupsOf(value);
    return [...before].filter(
        group => !after.has(group) && enemyForgeFields().some(field => field.group === group && draft.forgeFields?.[field.block]?.[field.path] !== undefined)
    );
}

/** The draft with a new attack list. `dropped` are the groups whose parameters were cleared; `undo` is what a one-step undo of a removal needs;
 *  `reach` are the attack distances filled in for attacks that came in (or changed slot) on a body whose own distance for that slot is 0. */
export function writeAttacks(
    draft: EnemyDraft,
    prototype: ProfilePrototype,
    value: JsonValue,
    now: number
): {draft: EnemyDraft; dropped: EnemyAbilityParameterGroup[]; undo: AbilityUndo; reach: AttackReach[]} {
    const dropped = droppedAbilityGroups(draft, prototype, value),
        cleared: ClearedAbilityParameter[] = [];
    const beforeRows = draftAttacks(draft, prototype),
        afterRows = (Array.isArray(value) ? value : []) as unknown as NativeEnemyAbility[];
    let next = setDraftValue(draft, ABILITIES_ID, value, now),
        forgeFields = next.forgeFields;
    const spawningAttacks = reindexEnemySpawningAttacks(draft.spawningAttacks, abilitySelectionIds(beforeRows), abilitySelectionIds(afterRows));
    if (spawningAttacks) next.spawningAttacks = spawningAttacks;
    else delete next.spawningAttacks;
    for (const field of enemyForgeFields())
        if (dropped.includes(field.group as EnemyAbilityParameterGroup)) {
            const previous = draft.forgeFields?.[field.block]?.[field.path];
            if (previous !== undefined) cleared.push({block: field.block, path: field.path, value: deepCopyForgeJson(previous)});
            forgeFields = withEnemyForgeValue(forgeFields, field.block, field.path, undefined);
        }
    if (dropped.length) {
        next = {...next};
        if (forgeFields) next.forgeFields = forgeFields;
        else delete next.forgeFields;
    }
    const reached = fillAttackReach(next, prototype, now, index => !beforeRows.some(row => sameAbilityIdentity(row, afterRows[index]!)));
    next = reached.draft;
    return {
        draft: next,
        dropped,
        reach: reached.filled,
        undo: {documentId: draft.id, values: next.values, cleared, spawningAttacks: deepCopyForgeJson(draft.spawningAttacks)}
    };
}
