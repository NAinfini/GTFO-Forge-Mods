import {defineDataResource} from '../lib/data-resource.ts';
import type {JsonValue} from '../contracts.ts';
import {deepCopyForgeJson, isRecord, isFiniteNumber} from '../json.ts';
import type {NativeEnemyAbility} from './enemy-authoring-reference.ts';
import type {SpawnRequirements} from '../spawn-space.ts';
import type {EnemyDraft} from './enemy-editor-model.ts';

export type EnemySpawnChoice =
    | {kind: 'group'; groupId: number; name: string}
    | {kind: 'enemy'; enemy: {kind: 'vanilla'; enemyId: number; name: string} | {kind: 'draft'; draftId: string; name: string}};
export interface EnemySpawningAttack {
    abilityIndex: number;
    waveIndex?: number;
    choice: EnemySpawnChoice;
    count?: number;
    delay?: number;
    interval?: number;
}
export interface CompiledEnemySpawningAttack {
    AbilityIndex: number;
    Group: JsonValue;
    Population?: JsonValue;
    WaveSettings?: JsonValue;
    WavePopulation?: JsonValue;
    WaveIndex?: number;
    Count?: number;
    Delay?: number;
    Interval?: number;
    SourceName?: string;
}
interface EnemySpawningProblem {
    path: string;
    code: string;
    name?: string;
}

interface EnemySpawningReference {
    gameRevision: number;
    groups: readonly {id: number; name: string; type: number; difficulty: number; spawnPlacementType: number; members: readonly {id: number; name: string}[]}[];
    enemies: readonly {id: number; name: string; enemyType: number}[];
    kraken: {
        waves: readonly {prefab: string; waveIndex: number; settings: number; count: number; delay: number; pathId: number; payloadSha256: string}[];
        population: Readonly<{id: number; enemy: number; cost: number}>;
    };
    singleEnemy: {groupFields: Record<string, JsonValue>; groupSourceId: number; populationSourceId: number};
}
const spawningResource = defineDataResource('data/catalogs/enemy-spawning-reference.json', value => {
    const reference = value as EnemySpawningReference;
    return {reference, groups: new Map(reference.groups.map(row => [row.id, row])), enemies: new Map(reference.enemies.map(row => [row.id, row]))};
});
export const getEnemySpawningReference = () => spawningResource.get().reference;
export const vanillaSpawnGroups = () => getEnemySpawningReference().groups;
export const vanillaSpawnEnemies = () => getEnemySpawningReference().enemies;
export const krakenSpawnWaves = () => getEnemySpawningReference().kraken.waves;
export const enemySpawningGameRevision = () => getEnemySpawningReference().gameRevision;
export const krakenSpawnPopulation = () => getEnemySpawningReference().kraken.population;
const BIRTHING = /\/EAB_Birthing[^/]*\.prefab$/;
const KRAKEN = /\/EAB_SquidBossSpawning[^/]*\.prefab$/;
const uint = (value: unknown) => Number.isSafeInteger(value) && Number(value) >= 0 && Number(value) <= 0xffffffff;
const count = (value: unknown) => Number.isSafeInteger(value) && Number(value) >= 0 && Number(value) <= 0x7fffffff;
const exact = (value: Record<string, unknown>, keys: readonly string[]) => Object.keys(value).every(key => keys.includes(key));

export function enemySpawningAbilityKind(ability: Pick<NativeEnemyAbility, 'AbilityPrefab'> | undefined): 'birthing' | 'kraken' | null {
    return ability && BIRTHING.test(ability.AbilityPrefab) ? 'birthing' : ability && KRAKEN.test(ability.AbilityPrefab) ? 'kraken' : null;
}
export const enemySpawningChoiceName = (choice: EnemySpawnChoice) => (choice.kind === 'group' ? choice.name : choice.enemy.name);
export const krakenSpawnDefault = (prefab: string, waveIndex = 0) => krakenSpawnWaves().find(row => row.prefab === prefab && row.waveIndex === waveIndex);

/** Draft validation is structural and revision-pinned for vanilla choices. Same-pack draft existence is checked at export. */
export function enemySpawningProblems(value: unknown, abilities: readonly NativeEnemyAbility[]): EnemySpawningProblem[] {
    if (value === undefined) return [];
    if (!Array.isArray(value)) return [{path: 'spawningAttacks', code: 'shape'}];
    const problems: EnemySpawningProblem[] = [],
        seen = new Set<string>();
    for (const [index, row] of value.entries()) {
        const at = `spawningAttacks[${index}]`;
        if (!isRecord(row) || !exact(row, ['abilityIndex', 'waveIndex', 'choice', 'count', 'delay', 'interval'])) {
            problems.push({path: at, code: 'shape'});
            continue;
        }
        if (!count(row.abilityIndex)) {
            problems.push({path: at + '.abilityIndex', code: 'ability-index'});
            continue;
        }
        const kind = enemySpawningAbilityKind(abilities[row.abilityIndex as number]);
        if (!kind) {
            problems.push({path: at + '.abilityIndex', code: 'ability', name: String(row.abilityIndex)});
            continue;
        }
        const wave = row.waveIndex ?? 0,
            key = `${row.abilityIndex}:${wave}`;
        if (!count(wave) || (kind === 'birthing' && row.waveIndex !== undefined)) {
            problems.push({path: at + '.waveIndex', code: 'wave-index'});
        }
        if (seen.has(key)) problems.push({path: at, code: 'duplicate'});
        seen.add(key);
        if (row.count !== undefined && !count(row.count)) problems.push({path: at + '.count', code: 'count'});
        // Seconds: a wait is never negative.
        if (row.delay !== undefined && !(isFiniteNumber(row.delay) && row.delay >= 0)) problems.push({path: at + '.delay', code: 'delay'});
        if (row.interval !== undefined && !(isFiniteNumber(row.interval) && row.interval >= 0)) problems.push({path: at + '.interval', code: 'interval'});
        const choice = row.choice;
        if (!isRecord(choice) || typeof choice.kind !== 'string') problems.push({path: at + '.choice', code: 'choice'});
        else if (choice.kind === 'group') {
            if (!exact(choice, ['kind', 'groupId', 'name']) || !uint(choice.groupId) || typeof choice.name !== 'string' || !choice.name.trim())
                problems.push({path: at + '.choice', code: 'group'});
            else if (!spawningResource.get().groups.has(choice.groupId as number))
                problems.push({path: at + '.choice', code: 'unknown-group', name: choice.name as string});
        } else if (choice.kind === 'enemy') {
            const enemy = choice.enemy;
            if (!exact(choice, ['kind', 'enemy']) || !isRecord(enemy) || typeof enemy.name !== 'string' || !enemy.name.trim())
                problems.push({path: at + '.choice', code: 'enemy'});
            else if (enemy.kind === 'vanilla') {
                if (!exact(enemy, ['kind', 'enemyId', 'name']) || !uint(enemy.enemyId)) problems.push({path: at + '.choice', code: 'enemy'});
                else if (!spawningResource.get().enemies.has(enemy.enemyId as number))
                    problems.push({path: at + '.choice', code: 'unknown-enemy', name: enemy.name as string});
            } else if (enemy.kind === 'draft') {
                if (!exact(enemy, ['kind', 'draftId', 'name']) || typeof enemy.draftId !== 'string' || !enemy.draftId.trim())
                    problems.push({path: at + '.choice', code: 'enemy'});
            } else problems.push({path: at + '.choice', code: 'enemy'});
        } else problems.push({path: at + '.choice', code: 'choice'});
    }
    return problems;
}

/** The draft with the spawn settings of one spawning attack (and wave) set, or removed when `value` is undefined. */
export function withSpawningAttack(
    draft: EnemyDraft,
    value: EnemySpawningAttack | undefined,
    abilityIndex: number,
    waveIndex: number,
    now: number
): EnemyDraft {
    const rows = (draft.spawningAttacks ?? []).filter(row => row.abilityIndex !== abilityIndex || (row.waveIndex ?? 0) !== waveIndex);
    if (value) rows.push(deepCopyForgeJson(value));
    rows.sort((a, b) => a.abilityIndex - b.abilityIndex || (a.waveIndex ?? 0) - (b.waveIndex ?? 0));
    const next = {...draft, updatedAt: now};
    if (rows.length) next.spawningAttacks = rows;
    else delete next.spawningAttacks;
    return next;
}

/** Keep attack configuration attached to the same ability identity when its native list is reordered. */
export function reindexEnemySpawningAttacks(
    attacks: readonly EnemySpawningAttack[] | undefined,
    beforeIds: readonly string[],
    afterIds: readonly string[]
): EnemySpawningAttack[] | undefined {
    const next = (attacks ?? []).flatMap(row => {
        const identity = beforeIds[row.abilityIndex],
            abilityIndex = identity === undefined ? -1 : afterIds.indexOf(identity);
        return abilityIndex < 0 ? [] : [{...deepCopyForgeJson(row), abilityIndex}];
    });
    return next.length ? next : undefined;
}

/** EnemyCostManager's two pinned suppliers must agree; a disagreement is not guessed. */
export function vanillaEnemySpawnCost(enemyId: number): number | undefined {
    const enemy = spawningResource.get().enemies.get(enemyId);
    if (!enemy) return;
    const values = birthReference.get().costSuppliers.map(row => row.costs.find(cost => cost.enemyType === enemy.enemyType)?.cost);
    return values.length && values.every(value => value === values[0]) ? values[0] : undefined;
}

type EnemySpawnSpaceResult = 'unknown' | 'different' | 'compatible';
/** Metadata-only warning: it never claims the parent location is legal ground or moves a child. */
export function compareEnemySpawnSpace(parent: SpawnRequirements | undefined, child: SpawnRequirements | undefined): EnemySpawnSpaceResult {
    if (!parent || !child) return 'unknown';
    const taller = child.height !== null && (parent.height === null || child.height > parent.height),
        wider = child.radius > parent.radius;
    const movement = child.movement !== parent.movement,
        nav = !!child.navProfile && child.navProfile !== parent.navProfile;
    const tags = child.requiredTags.some(tag => !parent.requiredTags.includes(tag)) || child.excludedTags.some(tag => !parent.excludedTags.includes(tag));
    return taller || wider || movement || nav || tags ? 'different' : 'compatible';
}

const birthReference = defineDataResource(
    'data/catalogs/enemy-birth-reference.json',
    value => value as {costSuppliers: {costs: {enemyType: number; cost: number}[]}[]}
);
