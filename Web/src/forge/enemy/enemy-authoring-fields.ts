import {defineDataResource} from '../lib/data-resource.ts';
/**
 * The native enemy fields the editor opens beyond the E0 authoring profiles (attack slots, the look customization,
 * scout tentacles, detection and footsteps), read from `catalog/authoring/enemy-authoring-reference.json`.
 *
 * Every choice offered here is a value some vanilla `Enemy` block (or a block it links) really uses: a customization
 * another enemy wears, a footstep another enemy makes. Ability prefabs are the exception: every ability prefab the game
 * ships is accepted in any slot (`enemy-attack-forms.ts`), and one vanilla never ran is only flagged for an in-game check.
 * The reference is generated from the same `resources.assets` as the profiles; a different game revision is refused.
 *
 * Only types come from the model module, so the model can import this file without a cycle.
 */
import type {JsonValue} from '../contracts.ts';
import {vanillaEnemyNativeValue} from '../vanilla-values.ts';
import {nativeEnemyField, enemyNativeNumberIssue, enemyObservedRange} from './enemy-fields.ts';
import {
    ENEMY_DETECTION_FIELDS,
    ENEMY_SOUND_FIELDS,
    ENEMY_SOUND_INTERVAL_FIELD,
    ENEMY_TENTACLE_FIELDS,
    type EnemyAuthoringReference,
    type EnemySoundField,
    type EnemyReferenceEnemy,
    type NativeEnemyAbility
} from './enemy-authoring-reference.ts';
import type {EnemyDraft, NativeBlockRef, ProfileParameter, ProfilePrototype, ProfileVariant} from './enemy-editor-model.ts';
import {attackCardOf} from './enemy-attack-forms.ts';

export const enemyReference = () => authoringResource.get().reference;

export const ABILITIES_SHAPE = 'abilities';
export const CUSTOMIZATION_SHAPE = 'customization';
export const SOUND_SHAPE = 'sound';
export const ABILITIES_ID = 'enemyData.AI_Abilities';
export const CUSTOMIZATION_ID = 'enemyData.ModelDatas[0].ModelCustomization';
export const TENTACLE_IDS = ENEMY_TENTACLE_FIELDS.map(field => 'balancing.' + field);
const SFX_FIELDS = [...ENEMY_SOUND_FIELDS, ENEMY_SOUND_INTERVAL_FIELD] as const;
const SOUND_IDS = SFX_FIELDS.map(field => 'sfx.' + field);
/** The attack slot that runs the scout's tentacles: tentacle settings only matter while one is present. */
export const DETECTION_ABILITY = 7;

const EDITABLE = 'editable-candidate';
export function referenceEnemy(id: string): EnemyReferenceEnemy | undefined {
    return authoringResource.get().enemies.get(id);
}
/** The vanilla `Enemy` block a draft starts from: its source variant, else the prototype's primary block. */
export function sourceEnemyId(prototype: ProfilePrototype, variant: Pick<ProfileVariant, 'enemyIdText'> | {enemyIdText: string} | null): string {
    return variant ? variant.enemyIdText : String(prototype.native.primaryEnemyIdText);
}
export function agentAbilityName(value: number): string | undefined {
    return authoringResource.get().agentAbilities.get(value);
}
export function isCoreSkeletonModel(model: string): boolean {
    return authoringResource.get().coreSkeletonModels.has(model);
}

interface VanillaAbilityOption {
    type: number;
    prefab: string;
    users: string[];
}
/** Every (slot, prefab) pair vanilla uses, with the enemy blocks that use it, in first-use order. */
export const vanillaAbilityOptions = () => authoringResource.get().vanillaAbilityOptions;
/** 游戏里有这个能力预制件（任何槽位都收）：原版敌人没这样用过只是「要进游戏验证」，不是错误。 */
const isGameAbilityPrefab = (prefab: string): boolean => attackCardOf(prefab)?.prefab === prefab;
/** Whether this enemy block itself uses the prefab in vanilla; anything else is a combination vanilla never ran. */
export function sourceUsesAbility(enemyId: string, ability: Pick<NativeEnemyAbility, 'AbilityType' | 'AbilityPrefab'>): boolean {
    return !!referenceEnemy(enemyId)?.abilities.some(row => row.AbilityType === ability.AbilityType && row.AbilityPrefab === ability.AbilityPrefab);
}

/** One `AI_Abilities` list's problems, or none. Stored entries keep the native spelling and key set. */
export function abilityListIssues(value: JsonValue | undefined): string[] {
    if (!Array.isArray(value)) return ['not a list'];
    const issues: string[] = [];
    value.forEach((entry, index) => {
        const at = `#${index + 1}`;
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
            issues.push(at + ' is not an object');
            return;
        }
        const extra = Object.keys(entry).find(key => !['Enabled', 'AbilityPrefab', 'AbilityType', 'Cooldown', 'AbilityConditions'].includes(key));
        if (extra) issues.push(`${at} has unknown key ${extra}`);
        if (typeof entry.Enabled !== 'boolean') issues.push(at + ' Enabled is not a switch');
        if (typeof entry.AbilityType !== 'number' || !authoringResource.get().agentAbilities.has(entry.AbilityType))
            issues.push(`${at} AbilityType ${String(entry.AbilityType)} is not an AgentAbility`);
        if (typeof entry.AbilityPrefab !== 'string' || !isGameAbilityPrefab(entry.AbilityPrefab))
            issues.push(`${at} prefab ${String(entry.AbilityPrefab)} is not an ability prefab of the game`);
        if (typeof entry.Cooldown !== 'number' || !Number.isFinite(entry.Cooldown)) issues.push(`${at} Cooldown must be a finite number`);
        const conditions = entry.AbilityConditions;
        if (
            conditions !== undefined &&
            (!Array.isArray(conditions) ||
                conditions.some(condition => typeof condition !== 'number' || !authoringResource.get().abilityConditions.has(condition)))
        )
            issues.push(at + ' has an unknown AbilityCondition');
    });
    return issues;
}

export interface VanillaChoice<T extends string | number> {
    value: T;
    users: string[];
    blocks: string[];
}
/** Customizations vanilla `Enemy` blocks wear (the empty one included), with who wears each. */
export const customizationOptions = () => authoringResource.get().customizationOptions;
/** The customization every vanilla Shadow wears (on `Shadow_CB`): what makes them hard to see in game. */
export const SHADOW_CUSTOMIZATION = () => authoringResource.get().SHADOW_CUSTOMIZATION;
/** Whether a draft wears the shadow customization (its own value, else the one it started from). */
export function draftInvisible(draft: Pick<EnemyDraft, 'values' | 'baseValues'>): boolean {
    return (Object.hasOwn(draft.values, CUSTOMIZATION_ID) ? draft.values[CUSTOMIZATION_ID] : draft.baseValues[CUSTOMIZATION_ID]) === SHADOW_CUSTOMIZATION();
}
/** The model the vanilla Shadows wear the shadow customization on; elsewhere the pairing never ran in vanilla. */
const SHADOW_MODELS = () => authoringResource.get().SHADOW_MODELS;
/**
 * 隐形走哪条路。原版隐形定制（`CB_ShadowCustomization`，build 20403457 RVA 0x14BA960）只把敌人设成要标记才能侦测、近处总播动画，
 * 不碰材质：影子怪看不见靠的是 Shadow_CB 模型自己的材质。换上它还会替掉模型原来的定制，母体与坦克的肉囊（`CB_CustomPrefab`）跟着没了。
 * 所以只有影子怪的模型靠换定制隐形；别的模型隐形是除肉囊外每个部位只画影子（与部位外观的隐形同一条路），原来的定制和肉囊都留着。
 */
export const invisibleByCustomization = (model: string | null): boolean => !!model && SHADOW_MODELS().has(model);
/** 不靠换定制隐形时只画影子的部位：除肉囊外的全部部位。 */
export const invisibleBodyParts = <T extends string>(partIds: readonly T[]): T[] => partIds.filter(id => !id.startsWith('tumor'));
/** One footstep field's values across the vanilla `EnemySFX` blocks, with the enemies that make each sound. */
export function soundOptions(field: EnemySoundField): VanillaChoice<number>[] {
    const rows = new Map<number, VanillaChoice<number>>();
    for (const block of enemyReference().sfx) {
        const row = rows.get(block[field]) ?? {value: block[field], users: [], blocks: []};
        row.blocks.push(block.name);
        for (const enemy of enemyReference().enemies) if (enemy.sfxId === block.id && !row.users.includes(enemy.id)) row.users.push(enemy.id);
        rows.set(block[field], row);
    }
    return [...rows.values()];
}
export function soundField(parameterId: string): EnemySoundField | null {
    const field = parameterId.slice('sfx.'.length);
    return (ENEMY_SOUND_FIELDS as readonly string[]).includes(field) && parameterId.startsWith('sfx.') ? (field as EnemySoundField) : null;
}
export function isVanillaChoice(parameter: Pick<ProfileParameter, 'id' | 'valueShape'>, value: JsonValue | undefined): boolean {
    if (parameter.valueShape === CUSTOMIZATION_SHAPE) return customizationOptions().some(row => row.value === value);
    const field = soundField(parameter.id);
    // 游戏声音表里任何一条都能用，不限于原版敌人用过的那些；声音表的选择器列的就是整张表。
    return !!field && typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

/** Opened numbers that are counts or distances: never negative, the tentacle count whole. */
export const openedNumberIssue = enemyNativeNumberIssue;

/** The opened fields a draft from this vanilla block can edit: footsteps only when the block's sound block exists
 *  (Striker_Boss links an `EnemySFX` block vanilla does not ship). */
export function unavailableOpenedFields(enemyId: string): string[] {
    const enemy = referenceEnemy(enemyId);
    return enemy && enemyReference().sfx.some(block => block.id === enemy.sfxId) ? [] : [...SOUND_IDS];
}

/** The vanilla values of the opened fields for one `Enemy` block — a draft's base values for them. */
export function openedFieldSeed(enemyId: string): Record<string, JsonValue> {
    const enemy = referenceEnemy(enemyId);
    if (!enemy) throw Error('ENEMY_REFERENCE_MISSING:' + enemyId);
    const original = (block: string, path: string): JsonValue => {
        const value = vanillaEnemyNativeValue(enemyId, `enemy.${block}.${path}`);
        if (value === undefined) throw Error(`ENEMY_VANILLA_MISSING:${enemyId}:${block}.${path}`);
        return structuredClone(value) as JsonValue;
    };
    const values: Record<string, JsonValue> = {
        [ABILITIES_ID]: original('Enemy', 'AI_Abilities'),
        [CUSTOMIZATION_ID]: original('Enemy', 'ModelDatas[0].ModelCustomization')
    };
    const balancing = enemyReference().balancing.find(block => block.id === enemy.balancingId);
    if (balancing) for (const field of ENEMY_TENTACLE_FIELDS) values['balancing.' + field] = original('EnemyBalancing', field);
    const detection = enemyReference().detection.find(block => block.id === enemy.detectionId);
    if (!detection) throw Error('ENEMY_REFERENCE_DETECTION_MISSING:' + enemyId);
    for (const field of ENEMY_DETECTION_FIELDS) values['detection.' + field] = original('EnemyDetection', field);
    const sfx = enemyReference().sfx.find(block => block.id === enemy.sfxId);
    if (sfx) for (const field of SFX_FIELDS) values['sfx.' + field] = original('EnemySFX', field);
    return values;
}

function linkedBlockRef(kind: 'detection' | 'sfx', id: number): NativeBlockRef {
    const users = enemyReference().enemies.filter(enemy => (kind === 'detection' ? enemy.detectionId : enemy.sfxId) === id);
    return {
        blockKind: kind,
        blockId: id,
        blockIdText: String(id),
        sharedByEnemyIds: users.map(enemy => Number(enemy.id)),
        sharedByEnemyIdsText: users.map(enemy => enemy.id),
        shared: users.length > 1,
        sharedByEnemyNames: users.map(enemy => enemy.name)
    };
}

/** The prototype with the opened fields editable, in player words, valued from its primary vanilla block. */
export function withOpenedFields(prototype: ProfilePrototype): ProfilePrototype {
    const primary = String(prototype.native.primaryEnemyIdText),
        enemy = referenceEnemy(primary);
    if (!enemy) throw Error('ENEMY_REFERENCE_MISSING:' + primary);
    const seed = openedFieldSeed(primary);
    const abilities = prototype.parameters.find(parameter => parameter.id === ABILITIES_ID);
    if (!abilities) throw Error('PROFILE_PROTOTYPE_INVALID:' + prototype.id + ' has no AI_Abilities');
    const parameters = prototype.parameters.map(parameter => (Object.hasOwn(seed, parameter.id) ? {...parameter, value: seed[parameter.id]} : parameter));
    parameters.push({
        ...abilities,
        id: CUSTOMIZATION_ID,
        nativePath: `Blocks[persistentID=${primary}].ModelDatas[0].ModelCustomization`,
        value: enemy.customization
    });
    for (const [kind, fields, blocks, id] of [
        ['detection', ENEMY_DETECTION_FIELDS, enemyReference().detection, enemy.detectionId],
        ['sfx', SFX_FIELDS, enemyReference().sfx, enemy.sfxId]
    ] as const) {
        if (!blocks.some(block => block.id === id)) continue;
        for (const field of fields) {
            const parameterId = kind + '.' + field;
            parameters.push({
                ...abilities,
                id: parameterId,
                nativePath: `Blocks[persistentID=${id}].${field}`,
                block: linkedBlockRef(kind, id),
                value: seed[parameterId]
            });
        }
    }
    return {
        ...prototype,
        parameters: parameters.map(parameter => {
            const field = nativeEnemyField(parameter.id);
            if (!field) return {...parameter, state: 'display-only'};
            const range = enemyObservedRange(field),
                observed = range.min !== undefined || range.max !== undefined ? range : undefined;
            return {
                ...parameter,
                group: field.editor.group,
                label: field.editor.controlNameZh ?? field.nameZh,
                valueShape: field.editor.valueShape!,
                state: field.editor.writable ? EDITABLE : 'display-only',
                stateReason: field.helpZh,
                ...(observed ? {observed} : {}),
                unit: {symbol: field.unit ?? 'unverified', state: field.unit ? 'field-table' : 'unverified'}
            };
        })
    };
}

const authoringResource = defineDataResource('data/authoring/enemy-authoring-reference.json', value => {
    const reference = value as EnemyAuthoringReference;
    if (reference.format !== 'forge-enemy-authoring-reference') throw Error('Invalid enemy authoring reference');
    const enemies = new Map(reference.enemies.map(enemy => [enemy.id, enemy]));
    const agentAbilities = new Map(reference.enums.AgentAbility.map(row => [row.value, row.name]));
    const abilityConditions = new Set(reference.enums.AbilityCondition.map(row => row.value));
    const coreSkeletonModels = new Set(reference.coreSkeletonModels);

    const vanillaAbilityOptions: readonly VanillaAbilityOption[] = (() => {
        const rows = new Map<string, VanillaAbilityOption>();
        for (const enemy of reference.enemies)
            for (const ability of enemy.abilities) {
                const key = ability.AbilityType + '\0' + ability.AbilityPrefab,
                    row = rows.get(key);
                if (!row) rows.set(key, {type: ability.AbilityType, prefab: ability.AbilityPrefab, users: [enemy.id]});
                else if (!row.users.includes(enemy.id)) row.users.push(enemy.id);
            }
        return [...rows.values()];
    })();
    const customizationOptions: readonly VanillaChoice<string>[] = (() => {
        const rows = new Map<string, VanillaChoice<string>>();
        for (const enemy of reference.enemies) {
            const row = rows.get(enemy.customization) ?? {value: enemy.customization, users: [], blocks: []};
            row.users.push(enemy.id);
            rows.set(enemy.customization, row);
        }
        return [...rows.values()];
    })();
    const SHADOW_CUSTOMIZATION = (() => {
        const worn = new Set(reference.enemies.filter(enemy => /shadow/i.test(enemy.name)).map(enemy => enemy.customization));
        if (worn.size !== 1) throw Error('Vanilla Shadows no longer share one customization');
        return [...worn][0];
    })();
    const SHADOW_MODELS: ReadonlySet<string> = new Set(
        reference.enemies.filter(enemy => enemy.customization === SHADOW_CUSTOMIZATION).map(enemy => enemy.modelFile)
    );
    return {
        reference,
        enemies,
        agentAbilities,
        abilityConditions,
        coreSkeletonModels,
        vanillaAbilityOptions,
        customizationOptions,
        SHADOW_CUSTOMIZATION,
        SHADOW_MODELS
    };
});
