import {defineDataResource} from '../lib/data-resource.ts';
import {ABILITIES_ID, sourceEnemyId} from './enemy-authoring-fields.ts';
import {draftValue, type EnemyDraft, type ProfilePrototype} from './enemy-editor-model.ts';
import {AUTHORED_ENEMY_BLOCK_PREFIX} from './enemy-native-blocks.ts';
import {
    enemySpawningAbilityKind,
    enemySpawningGameRevision,
    krakenSpawnDefault,
    krakenSpawnPopulation,
    krakenSpawnWaves,
    type EnemySpawningAttack
} from './enemy-spawning.ts';
import {isRecord, isFiniteNumber} from '../json.ts';
import type {NativeDataFile} from '../map/map-native-types.ts';
import type {MapProject, NativeBlock} from '../map/map-types.ts';

type EnemyBirthCapMissing = 'revision' | 'count' | 'cap' | 'birth-source' | 'population' | 'child' | 'cost';
export type EnemyBirthData = Readonly<Record<string, NativeDataFile | undefined>>;
interface EnemyBirthCapCheck {
    ability: string;
    abilityIndex: number;
    abilityType: number;
    kind: 'birthing' | 'kraken';
    /** Kraken waveData row. Birthing has no separate wave row. */
    waveIndex: number | null;
    status: 'within-cap' | 'over-cap' | 'unavailable';
    missing: EnemyBirthCapMissing[];
    count: number | null;
    cap: number | null;
    /** Highest possible single-child cost, never a population/wave budget or the parent's cost. */
    childCost: number | null;
    totalCost: number | null;
    children: {name: string; cost: number; source: string}[];
}

interface SpawningAbilityRow {
    index: number;
    prefab: string;
    type: number;
    kind: 'birthing' | 'kraken';
    waveIndex: number | null;
}
const nonnegative = (value: unknown): value is number => isFiniteNumber(value) && value >= 0;
const wholeCount = (value: unknown): value is number => nonnegative(value) && Number.isSafeInteger(value);

/** Every enabled child-spawning ability and each native waveData row it owns. */
export function enemySpawningAbilities(prototype: ProfilePrototype, draft: EnemyDraft): SpawningAbilityRow[] {
    const parameter = prototype.parameters.find(row => row.id === ABILITIES_ID),
        value = parameter ? draftValue(draft, parameter) : undefined;
    if (!Array.isArray(value)) return [];
    return value.flatMap((row, index): SpawningAbilityRow[] => {
        if (!isRecord(row) || row.Enabled !== true || typeof row.AbilityPrefab !== 'string' || typeof row.AbilityType !== 'number') return [];
        const kind = enemySpawningAbilityKind(row as never);
        if (!kind) return [];
        if (kind === 'birthing') return [{index, prefab: row.AbilityPrefab, type: row.AbilityType, kind, waveIndex: null}];
        const configured = (draft.spawningAttacks ?? []).filter(attack => attack.abilityIndex === index).map(attack => attack.waveIndex ?? 0);
        const native = krakenSpawnWaves()
            .filter(wave => wave.prefab === row.AbilityPrefab)
            .map(wave => wave.waveIndex);
        return [...new Set([...native, ...configured])]
            .sort((a, b) => a - b)
            .map(waveIndex => ({index, prefab: row.AbilityPrefab as string, type: row.AbilityType as number, kind, waveIndex}));
    });
}

/** Only exact author identity connects an enemy work to a saved level; names and base species do not. */
export function levelUsesEnemy(project: MapProject, id: string): boolean {
    return !!project.native?.blocks.some(row => row.type === 'Enemy' && row.id === AUTHORED_ENEMY_BLOCK_PREFIX + id);
}

/** MAP may call this with its current unsaved level. The editor supplies saved levels that contain this work.
 * A selected group follows the level population. A single selection is resolved directly. The two cost units stay separate:
 * EnemyPopulation role cost drives native group selection, while this check uses the real active-enemy cost. */
export function checkEnemyBirthCap(
    prototype: ProfilePrototype,
    draft: EnemyDraft,
    project: MapProject,
    data: EnemyBirthData,
    drafts: readonly EnemyDraft[] = [],
    prototypes: readonly ProfilePrototype[] = [prototype]
): EnemyBirthCapCheck[] {
    const resolve = (type: string, ref: unknown): {fields: NativeBlock; profile?: Record<string, unknown>} | null => {
        if (isRecord(ref) && ref.$ref === 'block' && typeof ref.id === 'string') {
            const row = project.native?.blocks.find(row => row.id === ref.id && row.type === type);
            return row ? {fields: row.fields, profile: row.profile?.blocks} : null;
        }
        const fields = typeof ref === 'number' && Number.isSafeInteger(ref) ? data[type]?.Blocks.find(row => row.persistentID === ref) : undefined;
        return fields ? {fields} : null;
    };
    const waves = project.systemObjects?.filter(row => row.kind === 'global-wave') ?? [];
    const allowed = waves.length === 1 ? waves[0]!.values.allowedTotalCost : undefined;
    const cap = nonnegative(allowed) ? allowed : null;
    const expedition = project.native?.levelFields.Expedition;
    const population = resolve('EnemyPopulation', isRecord(expedition) ? expedition.EnemyPopulation : undefined);
    const overrides = draft.forgeFields?.['forge.eec.Ability.Birthing'];
    return enemySpawningAbilities(prototype, draft).map(row => {
        const attack = findAttack(draft.spawningAttacks, row),
            missing: EnemyBirthCapMissing[] = [],
            children: EnemyBirthCapCheck['children'] = [];
        const nativeBirth = row.kind === 'birthing' ? getEnemyBirthReference().birthAbilities.find(source => source.prefab === row.prefab) : undefined;
        const nativeKraken = row.kind === 'kraken' ? krakenSpawnDefault(row.prefab, row.waveIndex ?? 0) : undefined;
        const upper = row.kind === 'birthing' ? (attack?.count ?? nativeBirth?.childrenPerBirth) : (attack?.count ?? nativeKraken?.count);
        const lower = row.kind === 'birthing' ? (overrides?.ChildrenPerBirthMin ?? nativeBirth?.childrenPerBirthMin) : upper;
        const count = wholeCount(upper) && wholeCount(lower) ? Math.max(upper, lower) : null;
        const revision = row.kind === 'birthing' ? getEnemyBirthReference().gameRevision : enemySpawningGameRevision();
        if (draft.profileGameRevision !== revision) missing.push('revision');
        if (count === null) missing.push('count');
        if (cap === null) missing.push('cap');

        if (attack?.choice.kind === 'enemy') addSelectedEnemy(attack.choice.enemy);
        else if (attack?.choice.kind === 'group') addGroup(attack.choice.groupId);
        else if (row.kind === 'birthing') {
            if (nativeBirth) addGroup(nativeBirth.groupId);
            else missing.push('birth-source');
        } else {
            const child = resolve('Enemy', krakenSpawnPopulation().enemy);
            if (!child) missing.push('child');
            else addChild(child, typeof child.fields.name === 'string' ? child.fields.name : String(krakenSpawnPopulation().enemy));
        }

        const childCost = children.length ? Math.max(...children.map(child => child.cost)) : null;
        const totalCost = count !== null && childCost !== null ? count * childCost : null;
        if (totalCost !== null && !Number.isFinite(totalCost)) missing.push('cost');
        return {
            ability: row.prefab,
            abilityIndex: row.index,
            abilityType: row.type,
            kind: row.kind,
            waveIndex: row.waveIndex,
            status: missing.length ? 'unavailable' : totalCost !== null && cap !== null && totalCost > cap ? 'over-cap' : 'within-cap',
            missing: [...new Set(missing)],
            count,
            cap,
            childCost,
            totalCost,
            children
        };

        function addSelectedEnemy(target: Extract<EnemySpawningAttack['choice'], {kind: 'enemy'}>['enemy']) {
            if (target.kind === 'vanilla') {
                const child = resolve('Enemy', target.enemyId);
                if (!child) missing.push('child');
                else addChild(child, target.name);
                return;
            }
            const childDraft = drafts.find(candidate => candidate.id === target.draftId);
            if (!childDraft) {
                missing.push('child');
                return;
            }
            const own = childDraft.forgeFields?.['forge.eec.Property.SpawnCost']?.SpawnCost;
            if (nonnegative(own)) children.push({name: childDraft.name, cost: own, source: 'forge.eec.Property.SpawnCost.SpawnCost'});
            else {
                const childPrototype = prototypes.find(candidate => candidate.id === childDraft.prototypeId);
                if (!childPrototype) {
                    missing.push('child');
                    return;
                }
                const child = resolve('Enemy', Number(sourceEnemyId(childPrototype, childDraft.sourceVariant)));
                if (!child) missing.push('child');
                else addChild(child, childDraft.name);
            }
        }
        function addGroup(groupId: number) {
            const group = resolve('EnemyGroup', groupId);
            if (!group || !Array.isArray(group.fields.Roles)) missing.push('birth-source');
            if (!population || !Array.isArray(population.fields.RoleDatas)) missing.push('population');
            if (!group || !population || !Array.isArray(group.fields.Roles) || !Array.isArray(population.fields.RoleDatas)) return;
            const roles = group.fields.Roles.filter(role => isRecord(role) && nonnegative(role.Distribution) && role.Distribution > 0);
            if (!roles.length) missing.push('child');
            for (const role of roles) {
                if (!isRecord(role)) continue;
                const entries = population.fields.RoleDatas.filter(
                    entry =>
                        isRecord(entry) &&
                        entry.Role === role.Role &&
                        entry.Difficulty === group.fields.Difficulty &&
                        nonnegative(entry.Weight) &&
                        entry.Weight > 0
                );
                if (!entries.length) missing.push('child');
                for (const entry of entries) {
                    if (!isRecord(entry)) continue;
                    const child = resolve('Enemy', entry.Enemy);
                    if (!child) {
                        missing.push('child');
                        continue;
                    }
                    addChild(child, typeof child.fields.name === 'string' ? child.fields.name : String(entry.Enemy));
                }
            }
        }
        function addChild(child: {fields: NativeBlock; profile?: Record<string, unknown>}, name: string) {
            const authored = child.profile?.['forge.enemySpawn'],
                hasAuthored = isRecord(authored) && Object.hasOwn(authored, 'CostTowardsCap');
            const native = getEnemyBirthReference().costSuppliers.map(supplier => supplier.costs.find(cost => cost.enemyType === child.fields.EnemyType)?.cost);
            const cost = hasAuthored ? authored.CostTowardsCap : native.every(value => value === native[0]) ? native[0] : undefined;
            if (!nonnegative(cost)) {
                missing.push('cost');
                return;
            }
            if (!children.some(row => row.name === name && row.cost === cost))
                children.push({
                    name,
                    cost,
                    source: hasAuthored
                        ? 'forge.enemySpawn.CostTowardsCap'
                        : `EnemyCostManager.GetEnemyCost(${String(child.fields.EnemyType)}); resources.assets:88051,88551`
                });
        }
    });
}

function findAttack(attacks: readonly EnemySpawningAttack[] | undefined, row: SpawningAbilityRow): EnemySpawningAttack | undefined {
    return attacks?.find(attack => attack.abilityIndex === row.index && (row.kind === 'birthing' || (attack.waveIndex ?? 0) === row.waveIndex));
}

interface EnemyBirthReference {
    gameRevision: string;
    files: Record<string, string>;
    birthAbilities: {prefab: string; groupId: number; childrenPerBirth: number; childrenPerBirthMin: number; childrenMax: number}[];
    costSuppliers: {costs: {enemyType: number; cost: number}[]}[];
}
const birthReference = defineDataResource('data/catalogs/enemy-birth-reference.json', value => value as EnemyBirthReference);
export const getEnemyBirthReference = () => birthReference.get();
