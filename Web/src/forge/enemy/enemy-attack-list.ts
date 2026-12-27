import type {JsonValue} from '../contracts.ts';
import {isRecord} from '../json.ts';
import {ABILITIES_ID} from './enemy-authoring-fields.ts';
import type {NativeEnemyAbility} from './enemy-authoring-reference.ts';
import {draftValue, setDraftValue, type EnemyDraft, type ProfilePrototype} from './enemy-editor-model.ts';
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

/** The draft with a new attack list. `dropped` are the groups whose parameters were cleared; `undo` is what a one-step undo of a removal needs. */
export function writeAttacks(
    draft: EnemyDraft,
    prototype: ProfilePrototype,
    value: JsonValue,
    now: number
): {draft: EnemyDraft; dropped: EnemyAbilityParameterGroup[]; undo: AbilityUndo} {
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
            if (previous !== undefined) cleared.push({block: field.block, path: field.path, value: structuredClone(previous)});
            forgeFields = withEnemyForgeValue(forgeFields, field.block, field.path, undefined);
        }
    if (dropped.length) {
        next = {...next};
        if (forgeFields) next.forgeFields = forgeFields;
        else delete next.forgeFields;
    }
    return {draft: next, dropped, undo: {documentId: draft.id, values: next.values, cleared, spawningAttacks: structuredClone(draft.spawningAttacks)}};
}
