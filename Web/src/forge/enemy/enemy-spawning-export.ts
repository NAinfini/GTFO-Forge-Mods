import {sha256Bytes} from '../lib/hash.ts';
import {contentDataBlockId} from '../content-pack.ts';
import type {JsonValue} from '../contracts.ts';
import {isRecord, isFiniteNumber} from '../json.ts';
import type {EnemyDraft} from './enemy-editor-model.ts';
import type {AuthoredEnemyBlock, AuthoredEnemyVariant, AuthoredNativeBlock} from './enemy-native-blocks.ts';
import type {NativeDataBlock, NativeGameData} from '../map/map-native-types.ts';
import {nativeDataBlock} from '../map/map-native-lookup.ts';
import {
    getEnemySpawningReference,
    enemySpawningAbilityKind,
    enemySpawningChoiceName,
    krakenSpawnDefault,
    vanillaEnemySpawnCost,
    type CompiledEnemySpawningAttack
} from './enemy-spawning.ts';
import {t} from '../../shared/i18n/i18n.ts';

interface EnemySpawningPreparedDraft {
    draft: EnemyDraft;
    variant: AuthoredEnemyVariant;
}
interface EnemySpawningClosure {
    drafts: EnemyDraft[];
    enemyIds: ReadonlyMap<string, string>;
    blocks: SpawningBlock[];
    profiles: {
        enemy: {$ref: 'block'; id: string};
        blocks: Record<string, JsonValue>;
        sounds?: Record<string, string | number>;
        actions?: Record<string, string | {enemy: number; clip: string}>;
    }[];
}

const digest = async (value: string) => await sha256Bytes(new TextEncoder().encode(value));
const missing = (name: string) => Error(t('enemy.spawning.missing', {name}));
const draftTargets = (draft: EnemyDraft) =>
    (draft.spawningAttacks ?? []).flatMap(row => (row.choice.kind === 'enemy' && row.choice.enemy.kind === 'draft' ? [row.choice.enemy] : []));

/** Exact-id closure. Names are retained only so a disappeared target can be refused in player words. */
export function enemySpawningDraftClosure(root: EnemyDraft, candidates: readonly EnemyDraft[]): EnemyDraft[] {
    const byId = new Map(candidates.map(draft => [draft.id, draft]));
    byId.set(root.id, root);
    const result: EnemyDraft[] = [],
        seen = new Set<string>(),
        queue = [root];
    while (queue.length) {
        const draft = queue.shift()!;
        if (seen.has(draft.id)) continue;
        seen.add(draft.id);
        result.push(draft);
        for (const target of draftTargets(draft)) {
            const child = byId.get(target.draftId);
            if (!child) throw missing(target.name);
            queue.push(child);
        }
    }
    return result;
}

const authoredCost = (draft: EnemyDraft, sourceId: number): number | undefined => {
    const own = draft.forgeFields?.['forge.eec.Property.SpawnCost']?.SpawnCost;
    if (isFiniteNumber(own) && own >= 0) return own;
    return Number.isSafeInteger(sourceId) ? vanillaEnemySpawnCost(sourceId) : undefined;
};
/** Map and standalone packages use the same native single-child recipe. Difficulty is
 * a source default here; the map compiler allocates its private selector per Rundown. */
function singleEnemySpawningFields(enemy: JsonValue, name: string) {
    const group = structuredClone(getEnemySpawningReference().singleEnemy.groupFields) as Record<string, JsonValue>;
    const roles = Array.isArray(group.Roles) ? group.Roles : [];
    const templateRole = roles[0];
    if (roles.length !== 1 || !isRecord(templateRole) || !Number.isSafeInteger(templateRole.Role) || !Number.isSafeInteger(group.Difficulty))
        throw Error('Invalid native single-enemy spawning template');
    const role = Number(templateRole.Role),
        difficulty = Number(group.Difficulty);
    group.Roles = [{Role: role, Distribution: 1}];
    group.RelativeWeight = 0;
    group.name = name;
    group.internalEnabled = true;
    return {group, population: {RoleDatas: [{Role: role, Difficulty: difficulty, Enemy: enemy, Cost: 1, Weight: 1}], name, internalEnabled: true}};
}
const rewrite = (value: JsonValue, ids: ReadonlyMap<string, string>): JsonValue => {
    if (Array.isArray(value)) return value.map(child => rewrite(child, ids));
    if (isRecord(value)) {
        if (value.$ref === 'block' && typeof value.id === 'string') {
            const id = ids.get(value.id);
            if (!id) throw Error('Enemy content reference is unavailable: ' + value.id);
            return {$ref: 'block', id};
        }
        return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, rewrite(child as JsonValue, ids)]));
    }
    return value;
};

type SpawningAttack = NonNullable<EnemyDraft['spawningAttacks']>[number];
type SpawningBlock = {id: string; type: string; sourceId: number; fields: Record<string, JsonValue>};
type WaveIdentity = Pick<CompiledEnemySpawningAttack, 'WaveSettings' | 'WavePopulation'>;
/** Both compilers' spawning rows: each draft's attacks into its profile blocks, with one single-enemy group and population per spawned enemy.
 *  They differ only in the ids they give the helper blocks (`helperIds`, from a hash of the target) and in how a Kraken wave's blocks are written. */
async function compileSpawningAttacks(
    prepared: readonly EnemySpawningPreparedDraft[],
    enemyIds: ReadonlyMap<string, string>,
    blocks: SpawningBlock[],
    profileBlocks: ReadonlyMap<string, Record<string, JsonValue>>,
    helperIds: (hash: string) => {group: string; population: string},
    krakenWave: (draft: EnemyDraft, attack: SpawningAttack, settingsSourceId: number) => WaveIdentity
) {
    const helpers = new Map<string, {group: string; population: string}>();
    const helperFor = async (choice: Extract<SpawningAttack['choice'], {kind: 'enemy'}>) => {
        const target = choice.enemy.kind === 'vanilla' ? `vanilla:${choice.enemy.enemyId}` : `draft:${choice.enemy.draftId}`;
        let helper = helpers.get(target);
        if (helper) return helper;
        helper = helperIds((await digest(target)).slice(0, 16));
        helpers.set(target, helper);
        const targetEnemy = choice.enemy,
            child = targetEnemy.kind === 'vanilla' ? targetEnemy.enemyId : enemyIds.get(targetEnemy.draftId);
        const childPrepared = targetEnemy.kind === 'draft' ? prepared.find(row => row.draft.id === targetEnemy.draftId) : undefined;
        if (child === undefined || (targetEnemy.kind === 'draft' && !childPrepared)) throw missing(targetEnemy.name);
        const cost =
            targetEnemy.kind === 'vanilla'
                ? vanillaEnemySpawnCost(targetEnemy.enemyId)
                : authoredCost(childPrepared!.draft, childPrepared!.variant.enemy.sourceId);
        if (cost === undefined) throw missing(targetEnemy.name);
        const fields = singleEnemySpawningFields(typeof child === 'number' ? child : {$ref: 'block', id: child}, targetEnemy.name);
        blocks.push({id: helper.group, type: 'EnemyGroup', sourceId: getEnemySpawningReference().singleEnemy.groupSourceId, fields: fields.group});
        blocks.push({
            id: helper.population,
            type: 'EnemyPopulation',
            sourceId: getEnemySpawningReference().singleEnemy.populationSourceId,
            fields: fields.population
        });
        return helper;
    };
    for (const {draft, variant} of prepared) {
        const abilities = variant.enemy.fields.AI_Abilities as unknown,
            rows = Array.isArray(abilities) ? abilities : [],
            attacks: CompiledEnemySpawningAttack[] = [];
        for (const attack of draft.spawningAttacks ?? []) {
            const ability = isRecord(rows[attack.abilityIndex]) ? rows[attack.abilityIndex] : undefined,
                kind = enemySpawningAbilityKind(ability as never);
            if (!kind) throw missing(enemySpawningChoiceName(attack.choice));
            let Group: JsonValue, Population: JsonValue | undefined;
            if (attack.choice.kind === 'group') Group = attack.choice.groupId;
            else {
                const helper = await helperFor(attack.choice);
                Group = {$ref: 'block', id: helper.group};
                Population = {$ref: 'block', id: helper.population};
            }
            const native = kind === 'kraken' ? krakenSpawnDefault(String(ability!.AbilityPrefab), attack.waveIndex ?? 0) : undefined;
            if (kind === 'kraken' && !native) throw missing(enemySpawningChoiceName(attack.choice));
            const waveIdentity = kind === 'kraken' ? krakenWave(draft, attack, native!.settings) : {};
            attacks.push({
                AbilityIndex: attack.abilityIndex,
                Group,
                ...(Population === undefined ? {} : {Population}),
                ...waveIdentity,
                ...(kind === 'kraken' ? {WaveIndex: attack.waveIndex ?? 0} : {}),
                ...((attack.count ?? native?.count) === undefined ? {} : {Count: attack.count ?? native!.count}),
                ...(attack.delay === undefined ? {} : {Delay: attack.delay}),
                ...(attack.interval === undefined ? {} : {Interval: attack.interval}),
                SourceName: enemySpawningChoiceName(attack.choice)
            });
        }
        if (attacks.length)
            profileBlocks.get(draft.id)!['forge.enemySpawning'] = {
                Attacks: attacks.sort((a, b) => a.AbilityIndex - b.AbilityIndex || (a.WaveIndex ?? 0) - (b.WaveIndex ?? 0))
            } as unknown as JsonValue;
    }
}

/** Compile every reachable authored child into this one entry. All refs stay intra-entry, so self and mutual spawning do not form package-reference cycles. */
export async function compileEnemySpawningClosure(
    entryId: string,
    rootId: string,
    prepared: readonly EnemySpawningPreparedDraft[]
): Promise<EnemySpawningClosure> {
    const ownerTokens = new Map<string, string>();
    for (const {draft} of prepared) ownerTokens.set(draft.id, (await digest('enemy\0' + draft.id)).slice(0, 16));
    const blockIds = new Map<string, string>(),
        enemyIds = new Map<string, string>();
    for (const {draft, variant} of prepared) {
        const root = draft.id === rootId,
            token = ownerTokens.get(draft.id)!;
        for (const block of variant.blocks) {
            const id =
                block.type === 'Enemy'
                    ? root
                        ? entryId
                        : contentDataBlockId(entryId, 'Enemy', 'Enemy', token)
                    : contentDataBlockId(entryId, block.type, 'Enemy', root ? undefined : token);
            blockIds.set(block.id, id);
            if (block.type === 'Enemy') enemyIds.set(draft.id, id);
        }
    }
    const blocks: EnemySpawningClosure['blocks'] = prepared.flatMap(({variant}) =>
        variant.blocks.map(block => ({
            id: blockIds.get(block.id)!,
            type: block.type,
            sourceId: block.sourceId,
            fields: rewrite(block.fields as Record<string, JsonValue>, blockIds) as Record<string, JsonValue>
        }))
    );
    const profileBlocks = new Map<string, Record<string, JsonValue>>();
    for (const {draft, variant} of prepared) profileBlocks.set(draft.id, structuredClone(variant.enemy.profile?.blocks ?? {}));
    await compileSpawningAttacks(
        prepared,
        enemyIds,
        blocks,
        profileBlocks,
        hash => ({
            group: contentDataBlockId(entryId, 'EnemyGroup', 'Enemy', 'spawn-' + hash),
            population: contentDataBlockId(entryId, 'EnemyPopulation', 'Enemy', 'spawn-' + hash)
        }),
        (draft, attack, settingsSourceId) => {
            const key = `wave-${ownerTokens.get(draft.id)!}-${attack.abilityIndex}-${attack.waveIndex ?? 0}`;
            const settings = contentDataBlockId(entryId, 'SurvivalWaveSettings', 'Enemy', key);
            const population = contentDataBlockId(entryId, 'SurvivalWavePopulation', 'Enemy', key);
            blocks.push({id: settings, type: 'SurvivalWaveSettings', sourceId: settingsSourceId, fields: {}});
            blocks.push({id: population, type: 'SurvivalWavePopulation', sourceId: getEnemySpawningReference().kraken.population.id, fields: {}});
            return {WaveSettings: {$ref: 'block', id: settings}, WavePopulation: {$ref: 'block', id: population}};
        }
    );
    const profiles = prepared.flatMap(({draft, variant}) => {
        const own = profileBlocks.get(draft.id)!,
            sounds = variant.enemy.profile?.sounds,
            actions = variant.enemy.profile?.actions;
        return Object.keys(own).length || sounds || actions
            ? [{enemy: {$ref: 'block' as const, id: enemyIds.get(draft.id)!}, blocks: own, ...(sounds ? {sounds} : {}), ...(actions ? {actions} : {})}]
            : [];
    });
    return {drafts: prepared.map(row => row.draft), enemyIds, blocks, profiles};
}

const nativeFields = (block: NativeDataBlock): Record<string, JsonValue> => {
    const {persistentID: _persistentID, ...fields} = structuredClone(block);
    return fields;
};

/** Compile the same closure into Map-local author identities. Rundown export assigns final package IDs later. */
export async function compileEnemySpawningMapVariant(
    rootId: string,
    prepared: readonly EnemySpawningPreparedDraft[],
    data: NativeGameData
): Promise<AuthoredEnemyVariant> {
    const root = prepared.find(row => row.draft.id === rootId);
    if (!root) throw missing(rootId);
    const ownerTokens = new Map<string, string>();
    for (const {draft} of prepared) ownerTokens.set(draft.id, (await digest('enemy\0' + draft.id)).slice(0, 16));
    const blockIds = new Map<string, string>(),
        enemyIds = new Map<string, string>();
    for (const {draft, variant} of prepared) {
        const isRoot = draft.id === rootId,
            token = ownerTokens.get(draft.id)!;
        for (const block of variant.blocks) {
            const id = isRoot ? block.id : `generated:${block.type}:${rootId}:child-${token}`;
            blockIds.set(block.id, id);
            if (block.type === 'Enemy') enemyIds.set(draft.id, id);
        }
    }
    const blocks: AuthoredNativeBlock[] = prepared.flatMap(({draft, variant}) =>
        variant.blocks.map(block => {
            const copy = structuredClone(block) as AuthoredNativeBlock;
            copy.id = blockIds.get(block.id)!;
            copy.fields = rewrite(block.fields as Record<string, JsonValue>, blockIds) as Record<string, JsonValue>;
            if (block.type === 'Enemy' && draft.id !== rootId) delete copy.enemySource;
            return copy;
        })
    );
    const profileBlocks = new Map<string, Record<string, JsonValue>>();
    for (const {draft} of prepared) {
        const enemy = blocks.find(block => block.id === enemyIds.get(draft.id) && block.type === 'Enemy');
        profileBlocks.set(draft.id, structuredClone(enemy?.profile?.blocks ?? {}));
    }
    await compileSpawningAttacks(
        prepared,
        enemyIds,
        blocks,
        profileBlocks,
        hash => ({group: `generated:EnemyGroup:${rootId}:spawn-${hash}`, population: `generated:EnemyPopulation:${rootId}:spawn-${hash}`}),
        (draft, attack, settingsSourceId) => {
            const key = `wave-${ownerTokens.get(draft.id)!}-${attack.abilityIndex}-${attack.waveIndex ?? 0}`;
            const settingsId = `generated:SurvivalWaveSettings:${rootId}:${key}`;
            const populationId = `generated:SurvivalWavePopulation:${rootId}:${key}`;
            const settings = nativeDataBlock(data, 'SurvivalWaveSettings', settingsSourceId);
            const population = nativeDataBlock(data, 'SurvivalWavePopulation', getEnemySpawningReference().kraken.population.id);
            if (!settings) throw missing(`SurvivalWaveSettings ${settingsSourceId}`);
            if (!population) throw missing(`SurvivalWavePopulation ${getEnemySpawningReference().kraken.population.id}`);
            blocks.push({id: settingsId, type: 'SurvivalWaveSettings', sourceId: settingsSourceId, fields: nativeFields(settings)});
            blocks.push({
                id: populationId,
                type: 'SurvivalWavePopulation',
                sourceId: getEnemySpawningReference().kraken.population.id,
                fields: nativeFields(population)
            });
            return {WaveSettings: {$ref: 'block', id: settingsId}, WavePopulation: {$ref: 'block', id: populationId}};
        }
    );
    for (const {draft} of prepared) {
        const enemy = blocks.find(block => block.id === enemyIds.get(draft.id) && block.type === 'Enemy');
        if (!enemy) throw missing(draft.name);
        const own = profileBlocks.get(draft.id)!,
            sounds = enemy.profile?.sounds,
            actions = enemy.profile?.actions;
        if (Object.keys(own).length || sounds || actions) enemy.profile = {blocks: own, ...(sounds ? {sounds} : {}), ...(actions ? {actions} : {})};
        else delete enemy.profile;
    }
    const enemy = blocks.find(block => block.id === enemyIds.get(rootId) && block.type === 'Enemy') as AuthoredEnemyBlock | undefined;
    if (!enemy?.enemySource) throw missing(root.draft.name);
    return {enemy, blocks, blockId: enemy.id};
}
