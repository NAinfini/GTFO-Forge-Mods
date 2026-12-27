import {assertForgeJson, isRecord} from './json.ts';
import {graphEnumSets} from './generated/wire.ts';
import {targetingBudgets} from './target-contracts.ts';
import type {RecipientPolicy, EntityReference} from './target-contracts.ts';
import {formatVersion} from './forge-version.ts';

export function requireValue(ok: unknown, message: string): asserts ok {
    if (!ok) throw new Error(message);
}
export function fields(value: unknown, allowed: readonly string[], path: string): asserts value is Record<string, unknown> {
    requireValue(isRecord(value), `Invalid targeting object: ${path}`);
    for (const key of Object.keys(value)) requireValue(allowed.includes(key), `Unknown targeting field: ${path}.${key}`);
}
export function text(value: unknown, path: string): asserts value is string {
    requireValue(
        typeof value === 'string' && value.length > 0 && value.length <= targetingBudgets.text && value.trim() === value,
        `Invalid targeting text: ${path}`
    );
}
export function epoch(value: unknown, path: string): void {
    requireValue(typeof value === 'number' && Number.isSafeInteger(value) && value >= 0, `Invalid targeting epoch: ${path}`);
}
export function labels(value: unknown, path: string, nonempty = false): asserts value is string[] {
    requireValue(Array.isArray(value) && value.length <= targetingBudgets.labels && (!nonempty || value.length > 0), `Invalid targeting list: ${path}`);
    for (const item of value) text(item, path);
    requireValue(new Set(value).size === value.length, `Duplicate targeting label: ${path}`);
}
export function reference(value: unknown, path: string): asserts value is EntityReference {
    fields(value, ['id', 'worldEpoch', 'lifeEpoch'], path);
    text(value.id, path + '.id');
    epoch(value.worldEpoch, path + '.worldEpoch');
    epoch(value.lifeEpoch, path + '.lifeEpoch');
}
/** Policy never derives a target filter from the action name or the entity's kind. */
function assertRecipientPolicy(input: unknown): asserts input is RecipientPolicy {
    assertForgeJson(input, 'recipientPolicy');
    fields(input, ['schemaVersion', 'anchor', 'kinds', 'relations', 'lifeStates', 'requireTags', 'excludeTags', 'sort', 'maxTargets'], 'recipientPolicy');
    const p = input;
    requireValue(p.schemaVersion === formatVersion, 'Unsupported recipient policy version');
    requireValue(
        graphEnumSets.recipient_anchor.some(anchor => anchor === p.anchor),
        'Missing or invalid recipient anchor'
    );
    if (p.kinds !== 'any') labels(p.kinds, 'recipientPolicy.kinds', true);
    labels(p.relations, 'recipientPolicy.relations', true);
    requireValue(
        p.relations.every(r => graphEnumSets.recipient_relation.some(relation => relation === r)),
        'Invalid recipient relation'
    );
    labels(p.lifeStates, 'recipientPolicy.lifeStates', true);
    requireValue(
        p.lifeStates.every(s => graphEnumSets.recipient_life_state.some(state => state === s)),
        'Invalid recipient life state'
    );
    const requireTags = p.requireTags,
        excludeTags = p.excludeTags;
    labels(requireTags, 'recipientPolicy.requireTags');
    labels(excludeTags, 'recipientPolicy.excludeTags');
    requireValue(!requireTags.some(tag => excludeTags.includes(tag)), 'Contradictory recipient tags');
    requireValue(typeof p.sort === 'string' && ['stable-id', 'nearest', 'farthest'].includes(p.sort), 'Invalid recipient sort');
    requireValue(
        typeof p.maxTargets === 'number' && Number.isSafeInteger(p.maxTargets) && p.maxTargets >= 1 && p.maxTargets <= targetingBudgets.targets,
        'Recipient target budget exceeded or invalid'
    );
}
export function validateRecipientPolicy(input: unknown): RecipientPolicy {
    assertRecipientPolicy(input);
    return structuredClone(input);
}
