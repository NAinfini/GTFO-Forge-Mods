import {t} from '../../shared/i18n/i18n.ts';

/** Population packing observed by the revision-34873 detached setup probe (177 cases).
 * This establishes lookup buckets, not enemy selection, random draws or gameplay. */
function nativePopulationKey(role: number, difficulty: number): number {
    nativeKeyInteger(role);
    nativeKeyInteger(difficulty);
    return (role & 0xff) | ((difficulty & 0xff) << 8);
}
/** The group cache is global and takes type+difficulty. The low-byte routing model is a traced
 * inference from the native signatures, not a measured group-cache probe. */
export function nativeEnemyGroupKey(type: number, difficulty: number): string {
    nativeKeyInteger(type);
    nativeKeyInteger(difficulty);
    return JSON.stringify([type, difficulty & 0xff]);
}
export function isNativeEnemySelector(value: unknown): value is number {
    return typeof value === 'number' && Number.isInteger(value) && value >= -2147483648 && value <= 2147483647;
}
function nativeKeyInteger(value: number): void {
    if (!isNativeEnemySelector(value)) throw new TypeError('Native enemy key component must be an Int32: ' + String(value));
}

const nativeGeneratedDifficultyMin = 8;

const nativeGeneratedGroupLimit = 248;

export interface NativeEnemyGroupSource {
    /** Canonical semantic source identity, never a name or an allocated/native number. */
    identity: string;
    revision: string;
    definition: string;
    label: string;
    levelId?: string;
    zoneId?: string;
    budgetId?: string;
    ownerId?: string;
}
interface NativeEnemyGroupAllocation extends NativeEnemyGroupSource {
    difficulty: number;
    labels: readonly string[];
}
export interface NativeEnemyGroupAllocationPlan {
    readonly entries: readonly NativeEnemyGroupAllocation[];
    get(identity: string): NativeEnemyGroupAllocation | undefined;
}
export type NativeEnemyEncodingProblem =
    | {code: 'limit'; count: number; groups: readonly NativeEnemyGroupSource[]}
    | {code: 'identity-conflict'; groups: readonly NativeEnemyGroupSource[]}
    | {code: 'definition-conflict' | 'unowned-difficulty'; group: NativeEnemyGroupSource}
    | {code: 'group-key-collision'; left: NativeEnemyGroupBucketOwner; right: NativeEnemyGroupBucketOwner; type: number; difficulty: number}
    | {code: 'population-key-collision'; left: NativePopulationBucketOwner; right: NativePopulationBucketOwner; key: number};

export function nativeEnemyEncodingProblemText(problem: NativeEnemyEncodingProblem, language = 'zh'): string {
    const groups = (rows: readonly NativeEnemyGroupSource[]) => [...new Set(rows.map(row => row.label))].join(' / ');
    switch (problem.code) {
        case 'limit':
            return t(
                'mapGtfoChecks.enemyGroupAllocationLimit',
                {count: problem.count, max: nativeGeneratedGroupLimit, groups: groups(problem.groups)},
                language
            );
        case 'identity-conflict':
            return t('mapGtfoChecks.enemyGroupIdentityConflict', {groups: groups(problem.groups)}, language);
        case 'definition-conflict':
            return t('mapGtfoChecks.enemyGroupDefinitionConflict', {group: problem.group.label}, language);
        case 'unowned-difficulty':
            return t('mapGtfoChecks.enemyGroupUnownedDifficulty', {group: problem.group.label}, language);
        case 'group-key-collision':
            return t(
                'mapGtfoChecks.enemyGroupKeyCollision',
                {left: problem.left.label, right: problem.right.label, type: problem.type, difficulty: problem.difficulty},
                language
            );
        case 'population-key-collision':
            return t('mapGtfoChecks.enemyPopulationKeyCollision', {left: problem.left.label, right: problem.right.label, key: problem.key}, language);
    }
}
export class NativeEnemyEncodingError extends Error {
    readonly problems: readonly NativeEnemyEncodingProblem[];
    constructor(problems: readonly NativeEnemyEncodingProblem[], language = 'zh') {
        super(problems.map(problem => nativeEnemyEncodingProblemText(problem, language)).join('\n'));
        this.name = 'NativeEnemyEncodingError';
        this.problems = problems;
    }
}

/** One namespace for the entire selected Rundown, across all roles, types and levels. A repeated
 * canonical source may reuse a slot only when its revision AND complete group definition agree. */
export function allocateNativeEnemyGroupDifficulties(sources: readonly NativeEnemyGroupSource[], language = 'zh'): NativeEnemyGroupAllocationPlan {
    const unique = new Map<string, {source: NativeEnemyGroupSource; labels: Set<string>}>();
    for (const source of sources) {
        if (!source.identity || !source.revision || !source.definition)
            throw new TypeError('Enemy group source identity, revision and definition are required');
        const prior = unique.get(source.identity);
        if (prior) {
            if (prior.source.revision !== source.revision || prior.source.definition !== source.definition)
                throw new NativeEnemyEncodingError([{code: 'identity-conflict', groups: [prior.source, source]}], language);
            prior.labels.add(source.label);
        } else unique.set(source.identity, {source: {...source}, labels: new Set([source.label])});
    }
    const ordered = [...unique.values()].sort((a, b) => (a.source.identity < b.source.identity ? -1 : a.source.identity > b.source.identity ? 1 : 0));
    if (ordered.length > nativeGeneratedGroupLimit)
        throw new NativeEnemyEncodingError([{code: 'limit', count: ordered.length, groups: ordered.map(row => row.source)}], language);
    const entries = Object.freeze(
        ordered.map((row, index) => Object.freeze({...row.source, difficulty: nativeGeneratedDifficultyMin + index, labels: Object.freeze([...row.labels])}))
    );
    const byIdentity = new Map(entries.map(row => [row.identity, row]));
    return Object.freeze({entries, get: (identity: string) => byIdentity.get(identity)});
}

interface NativeBucketOwner {
    identity: string;
    label: string;
    /** Generated/private groups require an exclusive bucket; ordinary native weighted candidates do not. */
    exclusive: boolean;
    revision?: string;
    definition?: string;
    nativeId?: number;
    levelId?: string;
    ownerId?: string;
    budgetId?: string;
    zoneId?: string;
}
export interface NativeEnemyGroupBucketOwner extends NativeBucketOwner {
    type: number;
    difficulty: number;
}
export interface NativePopulationBucketOwner extends NativeBucketOwner {
    population: string;
    role: number;
    difficulty: number;
}
const sameSource = (left: NativeBucketOwner, right: NativeBucketOwner) =>
    left.identity === right.identity && !!left.revision && left.revision === right.revision && !!left.definition && left.definition === right.definition;

/** Weighted native rows sharing the same raw selector are intentional. Different raw selectors
 * that collapse after byte packing, or distinct private owners, must not be silently combined. */
export function nativeEnemyBucketCollisions(
    groups: readonly NativeEnemyGroupBucketOwner[],
    populations: readonly NativePopulationBucketOwner[]
): NativeEnemyEncodingProblem[] {
    const issues: NativeEnemyEncodingProblem[] = [],
        groupBuckets = new Map<string, NativeEnemyGroupBucketOwner[]>(),
        populationBuckets = new Map<string, NativePopulationBucketOwner[]>();
    const groupSeen = new Set<string>(),
        populationSeen = new Set<string>();
    for (const group of groups) {
        const key = nativeEnemyGroupKey(group.type, group.difficulty),
            seen = JSON.stringify([group.identity, group.type, group.difficulty, group.revision, group.definition, group.exclusive]);
        if (groupSeen.has(seen)) continue;
        groupSeen.add(seen);
        const prior = groupBuckets.get(key) ?? [];
        for (const other of prior) {
            const sameSelector = group.type === other.type && group.difficulty === other.difficulty;
            if (sameSelector && (sameSource(group, other) || (!group.exclusive && !other.exclusive))) continue;
            issues.push({code: 'group-key-collision', left: other, right: group, type: group.type, difficulty: group.difficulty & 0xff});
        }
        prior.push(group);
        groupBuckets.set(key, prior);
    }
    for (const row of populations) {
        const packed = nativePopulationKey(row.role, row.difficulty),
            key = JSON.stringify([row.population, packed]);
        const seen = JSON.stringify([row.population, row.identity, row.role, row.difficulty, row.revision, row.definition, row.exclusive]);
        if (populationSeen.has(seen)) continue;
        populationSeen.add(seen);
        const prior = populationBuckets.get(key) ?? [];
        for (const other of prior) {
            const sameSelector = row.role === other.role && row.difficulty === other.difficulty;
            if (sameSelector && (sameSource(row, other) || (!row.exclusive && !other.exclusive))) continue;
            issues.push({code: 'population-key-collision', left: other, right: row, key: packed});
        }
        prior.push(row);
        populationBuckets.set(key, prior);
    }
    return issues;
}
