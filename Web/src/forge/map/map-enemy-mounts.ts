import {t as englishErrorText} from '../../shared/i18n/i18n.ts';
import {defineDataResource} from '../lib/data-resource.ts';
import type {NativeGameData} from './map-native-types.ts';
import type {MapProject, NativeAuthoring} from './map-types.ts';
import {assertForgeJson, isRecord, isFiniteNumber} from '../json.ts';

/** One official enemy type of the installed build: the `EnemyDataBlock` `persistentID` as decimal text
 *  (the plan's own `enemy-type` reference spelling) plus everything a level author needs to choose it. */
export interface OfficialEnemyType {
    /** `persistentID` as decimal text: the plan's `enemy-type` reference and the budget's type id. */
    enemyId: string;
    /** The `EnemyDataBlock` name the game ships, e.g. `Striker_Hibernate`. */
    name: string;
    /** The model family of the tracked model catalogue, or null when no family declares this block. */
    family: string | null;
    /** The block its model family is played as; a budget without an explicit type spawns this one. */
    primary: boolean;
    /** The block names balancing and movement blocks, so the game can run it as an enemy. */
    spawnable: boolean;
    /** Zone population roles the vanilla `EnemyPopulation` tables give this type; `[]` means the
     *  vanilla game never spawns it as a zone population enemy, so a zone budget may not invent that. */
    populationRoles: number[];
    /** Native wave populations that name this type in a `WaveRole*` field. */
    wavePopulations: number;
    /** Native event records that name this type in their `EnemyID` field (the specific-enemy wave). */
    enemyIdEvents: number;
}

const isNumberArray = (value: unknown): value is number[] => Array.isArray(value) && value.every(entry => isFiniteNumber(entry));

interface NativeEnemyTypesDocument {
    format: string;
    gameRevision: string;
    source: {file: string; sha256: string};
    declaredWithoutBlock: number[];
    blocksWithoutFamily: number[];
    types: {
        id: string;
        name: string;
        family: string | null;
        primary: boolean;
        balancingId: number;
        movementId: number;
        behaviorId: number;
        populationRoles: number[];
        wavePopulations: number;
        enemyIdEvents: number;
    }[];
}
function validateNativeEnemyTypes(value: unknown): asserts value is NativeEnemyTypesDocument {
    assertForgeJson(value, 'official enemy types');
    if (
        !isRecord(value) ||
        value.format !== 'forge-native-enemy-types' ||
        typeof value.gameRevision !== 'string' ||
        !isRecord(value.source) ||
        typeof value.source.file !== 'string' ||
        typeof value.source.sha256 !== 'string' ||
        !Array.isArray(value.types) ||
        !isNumberArray(value.declaredWithoutBlock) ||
        !isNumberArray(value.blocksWithoutFamily)
    ) {
        throw Error(englishErrorText('authoringMessages.englisherrors.enemyCatalog'));
    }
    const ids = new Set<string>();
    for (const type of value.types) {
        if (
            !isRecord(type) ||
            typeof type.id !== 'string' ||
            !/^(?:[1-9][0-9]*)$/.test(type.id) ||
            typeof type.name !== 'string' ||
            !(type.family === null || typeof type.family === 'string') ||
            typeof type.primary !== 'boolean' ||
            typeof type.balancingId !== 'number' ||
            !Number.isFinite(type.balancingId) ||
            typeof type.movementId !== 'number' ||
            !Number.isFinite(type.movementId) ||
            typeof type.behaviorId !== 'number' ||
            !Number.isFinite(type.behaviorId) ||
            !isNumberArray(type.populationRoles) ||
            typeof type.wavePopulations !== 'number' ||
            !Number.isFinite(type.wavePopulations) ||
            typeof type.enemyIdEvents !== 'number' ||
            !Number.isFinite(type.enemyIdEvents)
        ) {
            throw Error(englishErrorText('authoringMessages.englisherrors.enemyCatalog'));
        }
        if (ids.has(type.id)) throw Error(englishErrorText('authoringMessages.englisherrors.enemyCatalog'));
        ids.add(type.id);
    }
}

/** The official enemy types of the installed build, in `persistentID` order.
 *
 *  `catalog/authoring/enemy-types.json` is copied from the installed game data projection by
 *  `Tools/Forge/build-enemy-website-data.ts`: every `EnemyDataBlock` the build ships, its model family from
 *  `Tools/Models/catalog.json`, and the vanilla references that decide which authoring path is honest
 *  (zone population roles, wave populations and `EnemyID` events). Nothing is hand-listed here, and the
 *  model catalogue's own `dataId` table is no longer the baseline: it named one type per model family,
 *  which left the other official types unauthorable. `Tests/Viewer/map-enemy-coverage.test.ts` walks
 *  the generated roster against the published DataBlocks whenever the local build output exists. */
const officialEnemyTypesResource = defineDataResource('data/authoring/enemy-types.json', value => {
    validateNativeEnemyTypes(value);
    const types: readonly OfficialEnemyType[] = Object.freeze(
        value.types.map(type => ({
            enemyId: type.id,
            name: type.name,
            family: type.family,
            primary: type.primary,
            spawnable: type.balancingId > 0 && type.movementId > 0,
            populationRoles: [...type.populationRoles],
            wavePopulations: type.wavePopulations,
            enemyIdEvents: type.enemyIdEvents
        }))
    );
    return {types, byId: new Map(types.map(type => [type.enemyId, type]))};
});
export const officialEnemyTypes = (): readonly OfficialEnemyType[] => officialEnemyTypesResource.get().types;

/** The `enemy-type` reference spelling: an unsigned decimal with no leading zero, so `007` and `+7`
 *  are different strings rather than the same type. One spelling, shared by the project validator
 *  and the plan mount, so a project that validates is a project that can be compiled. */
export const decimalEnemyId = /^(?:[1-9][0-9]*)$/;

/** The official type an id names, or null when the id is not one of them. */
export const officialEnemyType = (enemyId: unknown): OfficialEnemyType | null => officialEnemyTypesResource.get().byId.get(String(enemyId)) ?? null;

/** 官方类型的显示名：名册里游戏自己的块名。认不出的 id 退回 id 本身——校验会先拒它，这里不编名字。 */
export const officialEnemyTypeName = (enemyId: unknown): string => officialEnemyType(enemyId)?.name ?? String(enemyId);

/** Official types of one model family, primary first, then by id: the zone budget's own choices. */
export const familyEnemyTypes = (familyId: unknown): readonly OfficialEnemyType[] =>
    officialEnemyTypes()
        .filter(type => type.family === String(familyId))
        .sort((left, right) => Number(right.primary) - Number(left.primary) || Number(left.enemyId) - Number(right.enemyId));

/** The type a zone budget spawns when it does not name one: the family's own type when the vanilla
 *  population tables use it, else the family's lowest id that they do use; a family no vanilla population
 *  uses (`big-flyer`, `immortal-tank`, `nightmare-giant`, `nightmare-baby`) falls back to its spawnable
 *  primary type, else its lowest spawnable id, else null.
 *
 *  The family's *model* type and its *population* type are not the same question: `squid` is played as
 *  `Squidward` (43), which the vanilla populations never place in a zone, while `SquidBoss_Big` (44) and
 *  `SquidBoss_Big_Complex` (58) are exactly what they place. A type with no vanilla population role still
 *  spawns as a zone enemy: the rule's own `role` says how (see `budgetZoneRole`). */
export const familyPopulationType = (familyId: unknown): OfficialEnemyType | null => {
    const types = familyEnemyTypes(familyId),
        lowest = (rows: readonly OfficialEnemyType[]) => [...rows].sort((left, right) => Number(left.enemyId) - Number(right.enemyId))[0];
    return (
        types.find(type => type.primary && type.populationRoles.length) ??
        lowest(types.filter(type => type.populationRoles.length)) ??
        types.find(type => type.primary && type.spawnable) ??
        lowest(types.filter(type => type.spawnable)) ??
        null
    );
};

/** 预算行与行为挂载行指名的敌人目标：官方类型是十进制编号，作者变体是指向工程里 `Enemy` 块的
 *  `$ref`（与原生引用同一种表示，见 `map-native-codec.ts`）。两处写的是同一种目标，因为它们刷的
 *  和挂的是同一块 `Enemy`。 */
export type EnemyTypeReference = string | AuthoredEnemyReference;
export interface AuthoredEnemyReference {
    $ref: 'block';
    id: string;
}

/** 这一项是不是指向工程块的引用；普通字符串（官方类型编号）返回 null。 */
export const authoredEnemyReference = (value: unknown): AuthoredEnemyReference | null =>
    isRecord(value) && value.$ref === 'block' && typeof value.id === 'string' && value.id.length > 0 ? {$ref: 'block', id: value.id} : null;

/** 目标行的稳定标识：只有目标完全相同的两行才算重复。`enemyId` 只是模型家族，它不区分类型与作者
 *  变体——同一个家族的原版块和它的变体是两块不同的 Enemy，必须能同时刷、也必须能各挂一条行为。 */
export function enemyBudgetTargetKey(typeId: unknown): string {
    const variant = authoredEnemyReference(typeId);
    if (variant) return `variant:${variant.id}`;
    return typeId === undefined ? 'family' : `type:${String(typeId)}`;
}

/** 工程里的作者敌人变体块：`native.blocks` 里 `type` 为 `Enemy` 的那一项（`enemy/enemy-native-blocks.ts` 产出）。
 *  引用必须落在一块真实的 Enemy 块上；块不在工程里或不是 Enemy 块都算引用失效。 */
type NativeProjectSource = Pick<MapProject, 'native'> | null | undefined;
type NativeAuthoringBlock = NativeAuthoring['blocks'][number];
export function authoredEnemyBlock(project: NativeProjectSource, id: string): NativeAuthoringBlock | null {
    const block = project?.native?.blocks.find(row => row.id === id);
    return block?.type === 'Enemy' ? block : null;
}

/** 一行挂载/预算指向的敌人在作者界面与报错里的写法：官方类型是它的块名，作者变体是作者自己起的块名。
 *  变体块不在工程里时退回它的工程块 id——校验会先指名那条悬空引用，这里不编名字。 */
export function enemyReferenceLabel(project: NativeProjectSource, reference: EnemyTypeReference): string {
    const variant = authoredEnemyReference(reference);
    if (!variant) return officialEnemyTypeName(reference);
    const name = authoredEnemyBlock(project, variant.id)?.fields?.name;
    return typeof name === 'string' && name.trim() ? name : variant.id;
}

/** 预算行解析后的目标：要刷的那一块 Enemy。官方类型是原版块本身；作者变体是工程块 + 它复制的那一块。 */
interface BudgetEnemyTarget {
    /** 工程里的写法：官方类型十进制编号，作者变体 `$ref`。 */
    reference: EnemyTypeReference;
    kind: 'official' | 'authored';
    /** 作者变体的工程块 id；官方引用为 null。 */
    blockId: string | null;
    /** 变体复制的那一块原版 Enemy；官方引用就是它自己。导出引用与区域 role 都看这一块。 */
    source: OfficialEnemyType;
    /** `source.enemyId` 的数值形态；成本与 role 按它查 `EnemyPopulation.RoleDatas[].Enemy`。 */
    sourceEnemyId: number;
    /** 原版块名，用于生成块名与报错。 */
    name: string;
}

/** 预算行为什么不能刷：码与 `site/map-project.ts` 的 `issue` 码、locale 文案同一套。 */
interface EnemyTargetProblem {
    code: string;
    params: Record<string, string>;
}
type EnemyTargetResolution = {target: BudgetEnemyTarget; problem: null} | {target: null; problem: EnemyTargetProblem};

const unusable = (code: string, params: Record<string, string>): EnemyTargetResolution => ({target: null, problem: {code, params}});

/**
 * 预算行 → 要刷的 Enemy 块。官方类型按名册查它自己，作者变体按工程查它的块、来源取它复制的 `sourceId`。
 * 两条路都只要求来源能被游戏当敌人生成（有平衡与移动块），并返回同一种结果，所以校验（`validateProject`）与导出
 * （`compileNativeRules`）读的是同一处判定：码与文案只有一份，role 与成本也不按官方类型名另查一份。
 */
export function budgetEnemyTarget(project: NativeProjectSource, reference: unknown, family: unknown): EnemyTargetResolution {
    const variant = authoredEnemyReference(reference);
    if (variant) {
        const block = authoredEnemyBlock(project, variant.id);
        if (!block) return unusable('enemy_type_variant_missing', {id: variant.id});
        const source = Number.isInteger(Number(block.sourceId)) && Number(block.sourceId) > 0 ? officialEnemyType(String(block.sourceId)) : null;
        if (!source) return unusable('enemy_type_variant_source', {id: variant.id});
        if (!source.spawnable) return unusable('enemy_type_not_spawnable', {enemyId: source.enemyId, name: source.name});
        if (source.family !== null && source.family !== String(family))
            return unusable('enemy_type_family', {enemyId: source.enemyId, name: source.name, family: source.family});
        return {
            target: {reference: variant, kind: 'authored', blockId: variant.id, source, sourceEnemyId: Number(source.enemyId), name: source.name},
            problem: null
        };
    }
    if (typeof reference !== 'string' || !decimalEnemyId.test(reference)) return unusable('enemy_type_id', {enemyId: String(reference)});
    const type = officialEnemyType(reference);
    if (!type) return unusable('enemy_type_unknown', {enemyId: reference});
    // 没有平衡或移动块的类型游戏没法当敌人跑起来；原版人口表里有没有它的 role 不拦（规则自己的 role 补上）。
    if (!type.spawnable) return unusable('enemy_type_not_spawnable', {enemyId: type.enemyId, name: type.name});
    if (type.family !== null && type.family !== String(family))
        return unusable('enemy_type_family', {enemyId: type.enemyId, name: type.name, family: type.family});
    return {target: {reference, kind: 'official', blockId: null, source: type, sourceEnemyId: Number(type.enemyId), name: type.name}, problem: null};
}

/** 这一块 Enemy 在原版区域刷怪里怎么生成：只按块 id 查 `EnemyPopulation.RoleDatas[].Enemy`，role、成本与
 *  权重都是这一行自己的数据——按官方类型名再查一份名册就是把作者变体排除在外的那条旧路。同一块有多个
 *  role 的行时取 role 最小的那一行，与名册的 `populationRoles[0]` 一致。 */
function zonePopulationRole(data: NativeGameData, enemyId: number): {Role: number; Cost: number; Weight: number} | null {
    let best: {Role: number; Cost: number; Weight: number} | null = null;
    for (const population of data.EnemyPopulation?.Blocks ?? []) {
        const rows = population.RoleDatas;
        if (!Array.isArray(rows)) continue;
        for (const value of rows) {
            if (!isRecord(value) || value.Enemy !== enemyId) continue;
            const {Role, Cost, Weight} = value;
            if (
                typeof Role !== 'number' ||
                !Number.isFinite(Role) ||
                typeof Cost !== 'number' ||
                !Number.isFinite(Cost) ||
                typeof Weight !== 'number' ||
                !Number.isFinite(Weight)
            ) {
                throw Error(englishErrorText('authoringMessages.englisherrors.enemyRole'));
            }
            if (!best || Role < best.Role) best = {Role, Cost, Weight};
        }
    }
    return best;
}

/** 原版人口表里没有这块敌人时，区域随机规则自己写的人口角色（`eEnemyRole`）；作者没选时按近战（0）。 */
const defaultAuthoredRole = 0;
/** 规则里作者选的角色：只认整数，别的值当没选。 */
const authoredRuleRole = (value: unknown): number | undefined => (Number.isInteger(value) && (value as number) >= 0 ? (value as number) : undefined);
/** 这块敌人有没有原版区域人口角色：有就照原版，规则上的 `role` 不起作用。 */
export const typeHasPopulationRole = (type: OfficialEnemyType | null | undefined): boolean => !!type?.populationRoles.length;
/**
 * 区域随机规则里一种敌人按什么人口角色生成：原版人口表里有它就照原版那一行（角色、点数、权重）；没有就用规则自己的
 * `role`（作者选的），点数与权重按 1。生成计划给每种敌人单独补一行人口表（`map-native-population-plan.ts`），
 * 所以补出来的行只给这条规则用，不会混进原版的随机池。
 */
export function budgetZoneRole(data: NativeGameData, target: BudgetEnemyTarget, role: unknown): {Role: number; Cost: number; Weight: number} {
    const vanilla = zonePopulationRole(data, target.sourceEnemyId);
    if (vanilla) return vanilla;
    if (role !== undefined && authoredRuleRole(role) === undefined)
        console.info('map-enemy-rule-role-invalid', {enemy: target.name, role, exported: defaultAuthoredRole});
    return {Role: authoredRuleRole(role) ?? defaultAuthoredRole, Cost: 1, Weight: 1};
}
/** 规则界面显示的角色：原版有就是原版的 `populationRoles[0]`，否则是规则自己的。 */
export const budgetDisplayedRole = (type: OfficialEnemyType, role: unknown): number => type.populationRoles[0] ?? authoredRuleRole(role) ?? defaultAuthoredRole;

/** 原版 `eEnemyRole.Scout`（`EnemyRoleData.Role` 的第 5 项）。侦察兵的判断只看原版人口表里的角色。 */
const scoutRole = 5;
/** 这一块原版敌人是不是侦察兵（含黑刺侦察兵等所有侦察兵种类）：区域随机敌人与定点敌人共用这一个判断。 */
export const enemyTypeIsScout = (type: OfficialEnemyType | null | undefined): boolean => type?.populationRoles[0] === scoutRole;

/** 原版 `EnemyGroup` 数据块里每个人口角色（`eEnemyRole`）配的出场方式（`eEnemyGroupType`）。原版 73 个启用的组里，
 *  近战、远程与首领（0、1、9）只在睡眠组（0），潜伏者（3）只在探测睡眠组（2），纯潜行与子体（4、8）在潜行睡眠组（1），
 *  侦察兵（5）单独成组（3），巡逻者（6）只在巡逻组（4），猎手（7）只在追猎组（6）。例外只有血门用的追猎组与唯一一个
 *  睡眠首领组（41），区域刷怪行不用它们。出场方式由敌人决定、不给作者选：编辑器的显示与导出都只读这一张表。 */
const roleGroupTypes: Readonly<Record<number, number>> = {0: 0, 1: 0, 9: 0, 3: 2, 4: 1, 8: 1, 5: 3, 6: 4, 7: 6};
const derivedGroupType = (role: number) => roleGroupTypes[role] ?? 0;
/** 预算行主敌人的出场方式；敌人还解析不出时为 null（校验会先指名那条问题）。 */
export function budgetGroupType(project: NativeProjectSource, family: string, typeId: unknown, role?: unknown): number | null {
    const resolved = budgetEnemyTarget(project, budgetRuleType(family, typeId), family);
    return resolved.problem ? null : derivedGroupType(budgetDisplayedRole(resolved.target.source, role));
}
/** 每次检查与导出都会再走一遍，同一条规则同一内容只记一次。 */
const loggedGroupTypes = new Set<string>();
function infoOnce(code: string, detail: Record<string, unknown>) {
    const key = code + JSON.stringify(detail);
    if (loggedGroupTypes.has(key)) return;
    loggedGroupTypes.add(key);
    console.info(code, detail);
}
/** 导出时一组敌人写的出场方式：按角色查上表。旧文档里存的 `groupType` 不再起作用，与推出的值不同时记一次日志；
 *  表里没有的角色（原版区域刷怪不会出现）按睡眠写并记日志。 */
export function exportGroupType(role: number, stored: number | undefined, name: string): number {
    const type = derivedGroupType(role);
    if (!(role in roleGroupTypes)) console.info('map-enemy-role-group-type-unknown', {rule: name, role, exported: type});
    if (stored !== undefined && stored !== type) console.info('map-enemy-group-type-derived', {rule: name, role, stored, exported: type});
    return type;
}

/** 区域敌人规则写的类型：家族默认刷的原版类型不写 `typeId`，其余原样写候选值。 */
export function budgetTypeId(family: string, value: EnemyTypeReference): EnemyTypeReference | undefined {
    return value === familyPopulationType(family)?.enemyId ? undefined : value;
}
/** 反过来：规则没写 `typeId` 时刷的是家族默认的原版类型。 */
export const budgetRuleType = <T>(family: unknown, typeId: T | undefined) => typeId ?? familyPopulationType(family)?.enemyId;
