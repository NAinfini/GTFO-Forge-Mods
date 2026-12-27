import {t, getLanguage} from '../../shared/i18n/i18n.ts';
import type {MapRundown} from './map-document.ts';
import type {MapProject, MapZone, MapEnemyBudget, NativeBlock} from './map-types.ts';
import type {NativeGameData, NativeGameDocument, NativeEditingDocument} from './map-native-types.ts';
import {authoredEnemyBlock, budgetEnemyTarget, budgetRuleType, budgetZoneRole, exportGroupType} from './map-enemy-mounts.ts';
import {nativeNumber, nativeObject, nativeObjects} from './map-native-values.ts';
import {blockFor, nativeDataBlock} from './map-native-lookup.ts';
import {stripNativeAuthorIds, encodeNativeFields} from './map-native-codec.ts';
import {zoneTitle} from './map-zone-alias.ts';
import {rundownLevelSlots} from './map-rundown.ts';
import {hashResourceContent} from '../resource-schema.ts';
import {canonicalResourceJson} from '../json.ts';
import type {JsonValue} from '../contracts.ts';
import {
    allocateNativeEnemyGroupDifficulties,
    nativeEnemyBucketCollisions,
    NativeEnemyEncodingError,
    isNativeEnemySelector,
    type NativeEnemyGroupSource,
    type NativeEnemyGroupAllocationPlan,
    type NativeEnemyEncodingProblem,
    type NativeEnemyGroupBucketOwner,
    type NativePopulationBucketOwner
} from './map-native-population-buckets.ts';

/** 一条随机生成规则拆出的一种敌群：只含一种敌人，每组 `size` 只，区里放 `placements` 组。 */
export interface NativeBudgetGroup extends NativeEnemyGroupSource {
    levelId: string;
    zoneId: string;
    budgetId: string;
    ownerId: string;
    /** 编译器生成块的拥有者键（`generated:EnemyGroup:<blockOwner>`）；第一种沿用规则自己的编号。 */
    blockOwner: string;
    role: number;
    cost: number;
    weight: number;
    enemyId: number;
    enemyOwnerId: string | null;
    size: number;
    placements: number;
    groupFields: NativeBlock;
}
interface NativeSpawningGroup extends NativeEnemyGroupSource {
    levelId: string;
    ownerId: string;
    populationOwnerId: string;
    groupFields: NativeBlock;
    populationFields: NativeBlock;
}
type NativePopulationGroup = NativeBudgetGroup | NativeSpawningGroup;
export interface NativePopulationPlan {
    readonly allocation: NativeEnemyGroupAllocationPlan;
    readonly groups: readonly NativeBudgetGroup[];
    readonly spawningGroups: readonly NativeSpawningGroup[];
    readonly levelIds: readonly string[];
    budget(levelId: string, budgetId: string): readonly NativeBudgetGroup[];
}
export interface NativePopulationCompileContext {
    plan: NativePopulationPlan;
    levelId: string;
}
const generatedEnemyGroupOwner = (blockOwner: string) => 'generated:EnemyGroup:' + blockOwner;

/** Explicit attack Group/Population pairs own their selectors just as zone budgets do.
 * A generated-looking ID alone never grants ownership to a hand-edited group. */
async function nativeSpawningGroups(project: MapProject, levelId: string, language: string): Promise<NativeSpawningGroup[]> {
    const result = new Map<string, NativeSpawningGroup>();
    const ref = (value: JsonValue | undefined): string | undefined => {
        const row = nativeObject(value);
        return row?.$ref === 'block' && typeof row.id === 'string' && Object.keys(row).length === 2 ? row.id : undefined;
    };
    for (const enemy of project.native?.blocks ?? []) {
        if (enemy.type !== 'Enemy') continue;
        for (const attack of nativeObjects(nativeObject(enemy.profile?.blocks['forge.enemySpawning'])?.Attacks)) {
            if (attack.Population === undefined) continue;
            const ownerId = ref(attack.Group),
                populationOwnerId = ref(attack.Population);
            const group = project.native!.blocks.find(row => row.id === ownerId && row.type === 'EnemyGroup');
            const population = project.native!.blocks.find(row => row.id === populationOwnerId && row.type === 'EnemyPopulation');
            const label = `${project.name} / ${String(enemy.fields.name ?? enemy.id)} / ${String(attack.SourceName ?? '')}`;
            const identity = JSON.stringify(['level', levelId, ownerId]);
            const invalid = () =>
                new NativeEnemyEncodingError(
                    [{code: 'unowned-difficulty', group: {identity, revision: 'authored', definition: canonicalResourceJson(attack), label}}],
                    language
                );
            if (!ownerId || !populationOwnerId || !group || !population) throw invalid();
            const roles = nativeObjects(group.fields.Roles),
                rows = nativeObjects(population.fields.RoleDatas);
            if (
                !roles.length ||
                !rows.length ||
                !isNativeEnemySelector(group.fields.Type) ||
                !isNativeEnemySelector(group.fields.Difficulty) ||
                rows.some(
                    row =>
                        row.Difficulty !== group.fields.Difficulty || !roles.some(role => role.Role === row.Role && (nativeNumber(role.Distribution) ?? 0) > 0)
                ) ||
                roles.some(role => !rows.some(row => row.Role === role.Role))
            )
                throw invalid();
            const {Difficulty: _, ...groupFields} = stripNativeAuthorIds(group.fields),
                populationFields = stripNativeAuthorIds(population.fields);
            const definition = canonicalResourceJson({group: stripNativeAuthorIds(group.fields), population: populationFields, populationOwnerId});
            const source: NativeSpawningGroup = {
                identity,
                revision: await hashResourceContent(JSON.parse(definition)),
                definition,
                label,
                levelId,
                ownerId,
                populationOwnerId,
                groupFields,
                populationFields
            };
            const prior = result.get(ownerId);
            if (prior && prior.definition !== definition) throw new NativeEnemyEncodingError([{code: 'definition-conflict', group: source}], language);
            result.set(ownerId, source);
        }
    }
    return [...result.values()];
}

const spawnCost = (project: MapProject, id: string): number | undefined => {
    const block = authoredEnemyBlock(project, id)?.profile?.blocks['forge.eec.Property.SpawnCost'];
    if (block === undefined) return undefined;
    const value = nativeObject(block)?.SpawnCost;
    if (value === undefined) return undefined;
    // 游戏按「组分数 ÷ 点数」取整出只数（EnemyGroupScoreSpawnData.AddEnemyData），点数为零没有只数可言。
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0)
        throw Error(t('authoringMessages.mapNativeRules.invalid_spawn_cost_on_enemy_b8bc5a', {value1: id, value2: id}));
    return value;
};

/** The definition is derived from the same author inputs as the compiler, never a display name.
 * Existing package identities are expedition-scoped; equal UUIDs in different levels are distinct. */
interface BudgetMember {
    role: number;
    cost: number;
    weight: number;
    enemyId: number;
    enemyOwnerId: string | null;
    name: string;
    count: number;
    enemy: JsonValue;
}
/** 一个组成员（主敌人或同组搭配）按原版区域敌群的规则解析：角色、点数、权重与具体的 Enemy 块。 */
async function budgetMember(
    project: MapProject,
    zone: MapZone,
    data: NativeGameData,
    family: string,
    typeId: JsonValue | undefined,
    count: number,
    authoredRole: JsonValue | undefined,
    language: string
): Promise<BudgetMember> {
    if (!family || !Number.isInteger(count) || count <= 0) throw Error(t('authoringMessages.englisherrors.enemyCount'));
    const requested = budgetRuleType(family, typeId);
    if (requested === undefined)
        throw Error(
            t(
                'authoringMessages.mapNativeRules.no_vanilla_zone_population_type_4f4eed',
                {value1: zoneTitle(project, zone.id), value2: family, value3: family},
                language
            )
        );
    const resolved = budgetEnemyTarget(project, requested, family);
    if (resolved.problem) throw Error(`${zoneTitle(project, zone.id)}：${t('mapProject.' + resolved.problem.code, resolved.problem.params, language)}`);
    // 原版人口表里没有它时用规则自己的角色；生成的这一行人口只给这条规则的敌群用（见 nativeBudgetGroups）。
    const target = resolved.target,
        role = budgetZoneRole(data, target, authoredRole);
    const authoredCost = target.blockId ? spawnCost(project, target.blockId) : undefined;
    const enemy = target.blockId
        ? {owner: target.blockId, fields: stripNativeAuthorIds(authoredEnemyBlock(project, target.blockId)!.fields)}
        : target.sourceEnemyId;
    return {
        role: role.Role,
        cost: authoredCost ?? role.Cost,
        weight: role.Weight,
        enemyId: target.sourceEnemyId,
        enemyOwnerId: target.blockId,
        name: target.name,
        count,
        enemy: enemy as JsonValue
    };
}
/* 原版区域刷怪（GameAssembly 反编译）：
 * - LG_PopulateZone.Build：每行 Force_One 调一次 TryPlaceGroup；Rel_Value 行的预算是 EnemyPopulationPerZone × DistributionValue，
 *   反复放组直到余量 ≤ 3，组数随抽到的组分数浮动。
 * - TryPlaceGroup：组分数 = MaxScore × SeedRandom.Range(1, 1.2)；Scorer_CoverageToPopulation 给每个 area 打分
 *   = 随机数 × VoxelCoverageAreaScoringRandomMultiplier(0.25) + min(余量, 组分数) ÷ 组分数，余量 = 区块体素覆盖 − 已记分数；
 *   选最高分的 area，再给它记上 组分数 × ScoreInAreaPaddingMulti。余量够放一组的 area 分数相同，只靠 0.25 的随机项分先后，
 *   所以组的散布取决于区里 area 的个数与覆盖大小，不取决于每组几只；整条预算编成一组就只占一个 area。
 * - EnemyGroupScoreSpawnData.AddEnemyData：只数 = RoundToInt(组分数 × GetPopMultiplier(Rel_100 = 1) ÷ 点数)。
 * 所以作者写的数量拆成单一敌人的组，每组 n 只，MaxScore 取「抽到 1 和 1.2 都取整成 n」的区间中点；
 * 每组一行 Force_One，组数与只数都不随机。区间 (n − 0.5, (n + 0.5) / 1.2) 只在 n ≤ 5 时非空。
 * 原版睡怪组（EnemyGroup 数据块里 Type 0、非首领的 23 组）MaxScore 在 2 到 8 之间、平均约 4，一组最多取 4 只向它靠。 */
const groupScoreRandomMax = 1.2;
const largestExactGroup = 4;
/** 每组 `size` 只的组分数：游戏抽 1 到 1.2 倍后取整都等于 `size`。 */
const exactGroupScore = (size: number, cost: number) => (cost * (size - 0.5 + (size + 0.5) / groupScoreRandomMax)) / 2;
/** 把 n 只拆成尽量均匀、每组不超过上限的若干组：至多两种组大小。 */
function splitCount(count: number): [size: number, placements: number][] {
    const groups = Math.ceil(count / largestExactGroup),
        small = Math.floor(count / groups),
        large = count - small * groups;
    return (
        [
            [small + 1, large],
            [small, groups - large]
        ] as [number, number][]
    ).filter(([, placements]) => placements > 0);
}
/** 一条规则编译后在区里追加的 Force_One 行数（每组一行）。 */
export const budgetZoneRows = (budget: MapEnemyBudget): number =>
    [budget.count, ...nativeObjects(budget.companions).map(row => nativeNumber(row.count) ?? 0)].reduce(
        (sum, count) => sum + Math.ceil(count / largestExactGroup),
        0
    );

export async function nativeBudgetGroups(
    project: MapProject,
    zone: MapZone,
    budget: MapEnemyBudget,
    data: NativeGameData,
    levelId: string,
    language = getLanguage()
): Promise<NativeBudgetGroup[]> {
    const id = budget.id;
    if (!id) throw Error(t('authoringMessages.englisherrors.enemyCount'));
    const primary = await budgetMember(project, zone, data, budget.enemyId, budget.typeId, budget.count, budget.role, language);
    const companions: BudgetMember[] = [];
    for (const row of nativeObjects(budget.companions))
        companions.push(await budgetMember(project, zone, data, String(row.enemyId ?? ''), row.typeId, nativeNumber(row.count) ?? 0, row.role, language));
    // 每种敌人各占一个难度槽，同角色的两种敌人不再落进同一个人口查找键。
    const members = [primary, ...companions];
    const rule = `${t('mapShell.randomGeneration', {}, language)} ${zone.enemies.findIndex(row => row.id === id) + 1}`;
    const groups: NativeBudgetGroup[] = [];
    for (const member of members) {
        const groupType = exportGroupType(member.role, nativeNumber(budget.groupType), member.name);
        for (const [size, placements] of splitCount(member.count)) {
            const blockOwner = groups.length ? `${id}/${groups.length}` : id;
            const groupFields: NativeBlock = {
                Type: groupType,
                SpawnPlacementType: nativeNumber(budget.placement) ?? 0,
                MaxScore: exactGroupScore(size, member.cost),
                ScoreInAreaPaddingMulti: 3,
                RelativeWeight: 1,
                Roles: [{Role: member.role, Distribution: 5}]
            };
            const definition = canonicalResourceJson({
                group: groupFields,
                population: [{Role: member.role, Enemy: member.enemy, Cost: member.cost, Weight: member.weight}]
            });
            groups.push({
                identity: JSON.stringify(['level', levelId, generatedEnemyGroupOwner(blockOwner)]),
                revision: await hashResourceContent(JSON.parse(definition)),
                definition,
                label: `${project.name} / ${zoneTitle(project, zone.id)} / ${member.name} ×${size} / ${rule}`,
                levelId,
                zoneId: zone.id,
                budgetId: id,
                ownerId: generatedEnemyGroupOwner(blockOwner),
                blockOwner,
                role: member.role,
                cost: member.cost,
                weight: member.weight,
                enemyId: member.enemyId,
                enemyOwnerId: member.enemyOwnerId,
                size,
                placements,
                groupFields
            });
        }
    }
    return groups;
}
export async function createNativePopulationPlan(
    rundown: Pick<MapRundown, 'expeditions'>,
    data: NativeGameData,
    language = getLanguage()
): Promise<NativePopulationPlan> {
    const groups: NativeBudgetGroup[] = [],
        spawningGroups: NativeSpawningGroup[] = [],
        slots = rundownLevelSlots(rundown);
    for (const level of rundown.expeditions) {
        spawningGroups.push(...(await nativeSpawningGroups(level.project, level.id, language)));
        const owners = new Set(level.project.zones.flatMap(zone => zone.enemies.map(budget => generatedEnemyGroupOwner(budget.id))));
        for (const block of level.project.native?.blocks ?? []) {
            if (block.type === 'EnemyGroup' && owners.has(block.id)) continue;
            const values = block.type === 'EnemyGroup' ? [block.fields] : block.type === 'EnemyPopulation' ? nativeObjects(block.fields.RoleDatas) : [];
            if (values.some(row => nativeObject(row.Difficulty)?.$ref)) {
                const label = `${level.project.name} / ${String(block.fields.name ?? block.id)}`;
                throw new NativeEnemyEncodingError(
                    [
                        {
                            code: 'unowned-difficulty',
                            group: {
                                identity: JSON.stringify([level.id, block.id]),
                                revision: 'authored',
                                definition: canonicalResourceJson(block.fields),
                                label
                            }
                        }
                    ],
                    language
                );
            }
        }
        for (const zone of level.project.zones)
            for (const budget of zone.enemies) {
                if (!budget.count) continue;
                const slot = slots.get(level.id);
                for (const group of await nativeBudgetGroups(level.project, zone, budget, data, level.id, language)) {
                    if (slot) group.label = slot.tier + (slot.index + 1) + ' · ' + group.label;
                    const authored = level.project.native?.blocks.find(block => block.type === 'EnemyGroup' && block.id === group.ownerId);
                    // Projection-owned Difficulty is always supplied by this plan. Other explicitly saved
                    // controlled fields must still agree with their author distribution, never override it.
                    if (
                        authored &&
                        Object.entries(group.groupFields).some(
                            ([key, value]) => authored.fields[key] !== undefined && canonicalResourceJson(authored.fields[key]) !== canonicalResourceJson(value)
                        )
                    )
                        throw new NativeEnemyEncodingError([{code: 'definition-conflict', group}], language);
                    groups.push(group);
                }
            }
    }
    const allocation = allocateNativeEnemyGroupDifficulties([...groups, ...spawningGroups], language);
    return Object.freeze({
        allocation,
        groups: Object.freeze(groups),
        spawningGroups: Object.freeze(spawningGroups),
        levelIds: Object.freeze(rundown.expeditions.map(level => level.id)),
        budget: (levelId: string, budgetId: string) => budgetGroups(groups, levelId, budgetId)
    });
}
export const budgetGroups = (groups: readonly NativeBudgetGroup[], levelId: string, budgetId: string) =>
    groups.filter(group => group.levelId === levelId && group.budgetId === budgetId);

export function assertNativePopulationPlanOwners(context: NativePopulationCompileContext, project: MapProject, language = getLanguage()): void {
    const ids = project.zones.flatMap(zone => zone.enemies.filter(budget => !!budget.count).map(budget => budget.id));
    const expected = context.plan.groups.filter(group => group.levelId === context.levelId);
    if (
        !context.plan.levelIds.includes(context.levelId) ||
        ids.some(id => !context.plan.budget(context.levelId, id).length) ||
        expected.some(group => !ids.includes(group.budgetId))
    )
        throw new NativeEnemyEncodingError(
            [
                {
                    code: 'identity-conflict',
                    groups: expected.length ? expected : [{identity: context.levelId, revision: 'changed', definition: 'changed', label: project.name}]
                }
            ],
            language
        );
}
export function allocatedNativeDifficulty(context: NativePopulationCompileContext, group: NativePopulationGroup, language = getLanguage()): number {
    const allocation = context.plan.allocation.get(group.identity);
    if (!allocation || allocation.revision !== group.revision || allocation.definition !== group.definition)
        throw new NativeEnemyEncodingError([{code: 'identity-conflict', groups: [...(allocation ? [allocation] : []), group]}], language);
    return allocation.difficulty;
}

interface GeneratedField {
    type: string;
    id: number;
    path: readonly (string | number)[];
    source: NativePopulationGroup;
    difficulty: number;
}
export interface NativePopulationCompilationField {
    type: string;
    id: number;
    path: readonly (string | number)[];
    sourceIdentity: string;
    difficulty: number;
}
const contexts = new WeakMap<NativeGameDocument, {context: NativePopulationCompileContext; data: NativeGameData}>();
const writes = new WeakMap<NativeGameDocument, WeakMap<NativeBlock, GeneratedField>>();
export function registerNativePopulationContext(game: NativeGameDocument, context: NativePopulationCompileContext, data: NativeGameData): void {
    contexts.set(game, {context, data});
}
export function recordNativePopulationDifficulty(
    game: NativeGameDocument,
    holder: NativeBlock,
    type: string,
    id: number,
    path: readonly (string | number)[],
    source: NativePopulationGroup,
    difficulty: number
): void {
    let fields = writes.get(game);
    if (!fields) {
        fields = new WeakMap();
        writes.set(game, fields);
    }
    fields.set(holder, {type, id, path: [...path], source, difficulty});
}
/** Preserve exact generated-field attestations across a worker/cache boundary. */
export function nativePopulationCompilationFields(game: NativeGameDocument): NativePopulationCompilationField[] {
    const fields = writes.get(game),
        result: NativePopulationCompilationField[] = [];
    const visit = (value: unknown): void => {
        if (value === null || typeof value !== 'object') return;
        const field = fields?.get(value as NativeBlock);
        if (field) result.push({type: field.type, id: field.id, path: [...field.path], sourceIdentity: field.source.identity, difficulty: field.difficulty});
        for (const child of Object.values(value)) visit(child);
    };
    visit(game.blocks);
    return result;
}
export function restoreNativePopulationCompilationFields(
    game: NativeGameDocument,
    context: NativePopulationCompileContext,
    data: NativeGameData,
    fields: readonly NativePopulationCompilationField[]
): void {
    registerNativePopulationContext(game, context, data);
    for (const field of fields) {
        const source = [...context.plan.groups, ...context.plan.spawningGroups].find(row => row.identity === field.sourceIdentity);
        let holder: unknown = game.blocks[field.type]?.find(block => block.persistentID === field.id);
        for (const part of field.path.slice(0, -1)) holder = holder !== null && typeof holder === 'object' ? Reflect.get(holder, part) : undefined;
        if (
            !source ||
            !holder ||
            typeof holder !== 'object' ||
            field.path.at(-1) !== 'Difficulty' ||
            Reflect.get(holder, 'Difficulty') !== field.difficulty ||
            allocatedNativeDifficulty(context, source) !== field.difficulty
        )
            throw Error('Invalid cached native population attestation');
        recordNativePopulationDifficulty(game, holder as NativeBlock, field.type, field.id, field.path, source, field.difficulty);
    }
}
export function generatedNativeDifficultySource(
    game: NativeGameDocument,
    holder: NativeBlock,
    type: string,
    id: number | null,
    path: readonly (string | number)[]
): NativePopulationGroup | undefined {
    const field = writes.get(game)?.get(holder),
        state = contexts.get(game);
    if (
        !field ||
        !state ||
        field.difficulty < 8 ||
        field.difficulty > 255 ||
        !Number.isInteger(field.difficulty) ||
        field.type !== type ||
        field.id !== id ||
        field.difficulty !== holder.Difficulty ||
        field.path.length !== path.length ||
        !field.path.every((part, index) => part === path[index])
    )
        return;
    const allocation = state.context.plan.allocation.get(field.source.identity);
    return allocation?.difficulty === field.difficulty && allocation.definition === field.source.definition && allocation.revision === field.source.revision
        ? field.source
        : undefined;
}

/** Apply only to the final authored tables, then attest each exact field object and path. */
export async function applyNativeSpawningPopulationPlan(
    project: MapProject,
    game: NativeEditingDocument,
    context: NativePopulationCompileContext,
    language = getLanguage()
): Promise<void> {
    const current = await nativeSpawningGroups(project, context.levelId, language);
    const expected = context.plan.spawningGroups.filter(source => source.levelId === context.levelId);
    if (current.length !== expected.length || current.some(source => !expected.some(row => row.identity === source.identity)))
        throw new NativeEnemyEncodingError([{code: 'identity-conflict', groups: [...expected, ...current]}], language);
    for (const source of current) {
        const difficulty = allocatedNativeDifficulty(context, source, language);
        const groupId = game.bindings.blocks[source.ownerId]?.id,
            populationId = game.bindings.blocks[source.populationOwnerId]?.id;
        const group = game.blocks.EnemyGroup?.find(row => row.persistentID === groupId),
            population = game.blocks.EnemyPopulation?.find(row => row.persistentID === populationId);
        if (!group || !population) throw new NativeEnemyEncodingError([{code: 'unowned-difficulty', group: source}], language);
        group.Difficulty = difficulty;
        recordNativePopulationDifficulty(game, group, 'EnemyGroup', group.persistentID, ['Difficulty'], source, difficulty);
        for (const [index, row] of nativeObjects(population.RoleDatas).entries()) {
            row.Difficulty = difficulty;
            recordNativePopulationDifficulty(game, row, 'EnemyPopulation', population.persistentID, ['RoleDatas', index, 'Difficulty'], source, difficulty);
        }
        game.privateEnemyGroups = [...new Set([...(game.privateEnemyGroups ?? []), group.persistentID])];
        game.bindings.privateEnemyGroups = game.privateEnemyGroups;
    }
}

function groupSource(game: NativeGameDocument, id: number): NativePopulationGroup | undefined {
    const context = contexts.get(game)?.context;
    return (
        context &&
        [...context.plan.groups, ...context.plan.spawningGroups].find(
            source => source.levelId === context.levelId && game.bindings?.blocks[source.ownerId]?.id === id
        )
    );
}
export function nativeGroupAllocationIsolated(game: NativeGameDocument, group: NativeBlock): boolean {
    const id = nativeNumber(group.persistentID),
        source = id === undefined ? undefined : groupSource(game, id),
        context = contexts.get(game)?.context;
    if (
        !source ||
        !context ||
        group.Difficulty !== context.plan.allocation.get(source.identity)?.difficulty ||
        !generatedNativeDifficultySource(game, group, 'EnemyGroup', id!, ['Difficulty'])
    )
        return false;
    if (
        !Object.entries(source.groupFields).every(
            ([key, value]) => group[key] !== undefined && canonicalResourceJson(stripNativeAuthorIds(group[key])) === canonicalResourceJson(value)
        )
    )
        return false;
    if ('populationOwnerId' in source) {
        const binding = game.bindings?.blocks[source.populationOwnerId],
            population = binding && game.blocks.EnemyPopulation?.find(row => row.persistentID === binding.id);
        if (!population || !game.bindings) return false;
        const fields = encodeNativeFields(source.populationFields, game.bindings);
        for (const row of nativeObjects(fields.RoleDatas)) row.Difficulty = group.Difficulty;
        if (
            !Object.entries(fields).every(
                ([key, value]) => population[key] !== undefined && canonicalResourceJson(stripNativeAuthorIds(population[key])) === canonicalResourceJson(value)
            )
        )
            return false;
        if (
            nativeObjects(population.RoleDatas).some(
                (row, index) => !generatedNativeDifficultySource(game, row, 'EnemyPopulation', population.persistentID, ['RoleDatas', index, 'Difficulty'])
            )
        )
            return false;
    }
    return true;
}

/** Read actual native tables. Population bucket scope is the referenced table identity, not a level
 * namespace: native tables keep their ID; owned tables use the existing export owner identity. */
export function nativePopulationEncodingProblems(game: NativeGameDocument, data: NativeGameData): NativeEnemyEncodingProblem[] {
    const state = contexts.get(game),
        context = state?.context;
    const blocks = [...new Map([...(data.EnemyGroup?.Blocks ?? []), ...(game.blocks.EnemyGroup ?? [])].map(group => [group.persistentID, group])).values()];
    const groups: NativeEnemyGroupBucketOwner[] = blocks.flatMap(group => {
        const type = nativeNumber(group.Type),
            difficulty = nativeNumber(group.Difficulty);
        const source = groupSource(game, group.persistentID),
            native = nativeDataBlock(data, 'EnemyGroup', group.persistentID);
        if (
            !isNativeEnemySelector(type) ||
            !isNativeEnemySelector(difficulty) ||
            group.internalEnabled === false ||
            (!source && (nativeNumber(group.RelativeWeight) ?? 0) <= 0)
        )
            return [];
        return [
            {
                identity:
                    source?.identity ??
                    JSON.stringify([
                        native && canonicalResourceJson(native) === canonicalResourceJson(group) ? 'native' : 'authored',
                        'EnemyGroup',
                        group.persistentID
                    ]),
                label: source?.label ?? String(group.name ?? 'EnemyGroup ' + group.persistentID),
                exclusive: !!source || game.privateEnemyGroups?.includes(group.persistentID) === true,
                ...(source
                    ? {
                          revision: source.revision,
                          definition: source.definition,
                          levelId: source.levelId,
                          ownerId: source.ownerId,
                          budgetId: source.budgetId,
                          zoneId: source.zoneId
                      }
                    : {}),
                nativeId: group.persistentID,
                type,
                difficulty
            }
        ];
    });
    // Include other levels' planned private selectors; they share the same global group cache.
    for (const source of context ? [...context.plan.groups, ...context.plan.spawningGroups] : [])
        if (source.levelId !== context?.levelId) {
            const allocation = context!.plan.allocation.get(source.identity)!;
            groups.push({...source, exclusive: true, type: Number(source.groupFields.Type), difficulty: allocation.difficulty});
        }
    const mainPopulationId = nativeNumber(nativeObject(game.level.Expedition)?.EnemyPopulation);
    const populationIds = new Set([
        mainPopulationId,
        ...(context?.plan.spawningGroups
            .filter(source => source.levelId === context.levelId)
            .map(source => game.bindings?.blocks[source.populationOwnerId]?.id) ?? [])
    ]);
    const rows: NativePopulationBucketOwner[] = [];
    for (const populationId of populationIds) {
        const population = populationId === undefined ? undefined : blockFor(game, data, 'EnemyPopulation', populationId);
        const populationOwner = Object.entries(game.bindings?.blocks ?? {}).find(
            ([, binding]) => binding.type === 'EnemyPopulation' && binding.id === populationId
        )?.[0];
        const tableIdentity = populationOwner
            ? JSON.stringify(['owned', context?.levelId ?? 'standalone', 'EnemyPopulation', populationOwner])
            : JSON.stringify(['native', 'EnemyPopulation', populationId]);
        rows.push(
            ...nativeObjects(population?.RoleDatas).flatMap((row, index) => {
                const role = nativeNumber(row.Role),
                    difficulty = nativeNumber(row.Difficulty);
                if (!isNativeEnemySelector(role) || !isNativeEnemySelector(difficulty)) return [];
                const source = generatedNativeDifficultySource(game, row, 'EnemyPopulation', populationId ?? null, ['RoleDatas', index, 'Difficulty']);
                const matching = blocks.filter(
                    group =>
                        group.Difficulty === difficulty &&
                        nativeObjects(group.Roles).some(entry => entry.Role === role && (nativeNumber(entry.Distribution) ?? 0) > 0)
                );
                return [
                    {
                        population: tableIdentity,
                        role,
                        difficulty,
                        identity: source?.identity ?? JSON.stringify([tableIdentity, 'RoleDatas', index]),
                        label:
                            source?.label ??
                            (matching.map(group => String(group.name ?? 'EnemyGroup ' + group.persistentID)).join(' / ') ||
                                `${String(population?.name ?? 'EnemyPopulation ' + populationId)} / RoleDatas[${index}]`),
                        exclusive: !!source,
                        ...(source
                            ? {
                                  revision: source.revision,
                                  definition: source.definition,
                                  levelId: source.levelId,
                                  ownerId: source.ownerId,
                                  budgetId: source.budgetId,
                                  zoneId: source.zoneId
                              }
                            : {}),
                        nativeId: populationId
                    }
                ];
            })
        );
    }
    return nativeEnemyBucketCollisions(groups, rows);
}

type NativeDifficultyCheck = (holder: NativeBlock, type: string, id: number | null, path: readonly (string | number)[]) => NativePopulationGroup | undefined;

/** Reuse collision facts only within one synchronous, read-only scan of this game. The caller
 * cannot supply facts or retain a usable checker afterward. Provenance is checked on every field;
 * scans without a qualified generated field never build the collision analysis. */
export function withNativeDifficultyScan<T>(game: NativeGameDocument, scan: (check: NativeDifficultyCheck) => T): T {
    let active = true,
        conflicting: Set<string> | undefined;
    const check: NativeDifficultyCheck = (holder, type, id, path) => {
        if (!active) throw Error('Native difficulty scan has ended');
        const source = generatedNativeDifficultySource(game, holder, type, id, path),
            state = contexts.get(game);
        if (!source || !state) return;
        if (!conflicting) {
            conflicting = new Set<string>();
            for (const problem of nativePopulationEncodingProblems(game, state.data))
                if (problem.code === 'group-key-collision' || problem.code === 'population-key-collision') {
                    conflicting.add(problem.left.identity);
                    conflicting.add(problem.right.identity);
                }
        }
        return conflicting.has(source.identity) ? undefined : source;
    };
    try {
        return scan(check);
    } finally {
        active = false;
    }
}

export function nativePopulationProblemObject(game: NativeGameDocument, problem: NativeEnemyEncodingProblem): string | undefined {
    const level = contexts.get(game)?.context.levelId;
    if (problem.code !== 'group-key-collision' && problem.code !== 'population-key-collision') return;
    return [problem.right, problem.left].find(owner => owner.levelId === level && owner.budgetId)?.budgetId;
}
