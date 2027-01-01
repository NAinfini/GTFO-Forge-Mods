import {t as englishErrorText} from '../../shared/i18n/i18n.ts';
/**
 * 地图工坊里「这个工程能刷哪些敌人」：原版类型 + 工程里的作者敌人变体，一次给全（数据层，无 DOM）。
 *
 * 每一项就是预算行要写的两个字段：`family` 写进 `enemyId`，`value` 写进 `typeId`——原版类型是十进制
 * 编号，作者变体是 `{$ref:'block', id}`（导出时改写成变体新块自己的 persistentID，见
 * `site/map-enemy-mounts.ts` 的 `budgetEnemyTarget`）。原版块和作者块在导出里走同一条路径，所以这里
 * 也只列「能被 `budgetEnemyTarget` 接受」（游戏能当敌人生成）的项：列出来就一定能刷。
 *
 * 显示名两种语言都在这一份数据里（前端按当前语言取，不在页面里再写一份）。作者变体的名字是作者自己
 * 起的，两种语言相同；它属于用户数据，不参与界面文案的翻译门禁。体型摘要直接读那一块自己的
 * `ModelDatas[0].SizeRange`：迷你母体因此显示 0.3×，而不是原版母体的 2.2×。
 */
import {defineDataResource} from '../lib/data-resource.ts';
import {
    authoredEnemyBlock,
    enemyBudgetTargetKey,
    familyEnemyTypes,
    familyPopulationType,
    officialEnemyType,
    officialEnemyTypes,
    type EnemyTypeReference
} from './map-enemy-mounts.ts';
import {makeId} from './map-project.ts';
import {authoredEnemyOwnsBlock, type AuthoredEnemyBlock, type AuthoredEnemyVariant} from '../enemy/enemy-native-blocks.ts';
import type {MapProject, NativeBlock} from './map-types.ts';
import type {NativeGameData, NativeGameDocument} from './map-native-types.ts';
import {blockFor} from './map-native-lookup.ts';
import {nativeNumber, nativeObject} from './map-native-values.ts';
import type {CatalogEntry, CatalogText} from '../lib/catalog-entry.ts';
import {deepCopyForgeJson, assertForgeJson, isRecord} from '../json.ts';
import {validateEnemySourceStamp} from '../enemy/enemy-source.ts';

/** 敌人模型家族的显示名：`site/map-enemy-names.json` 里两种语言都在，前端按当前语言取，不在页面里再写
 *  一份。英文是游戏自己的家族名；中文用社区叫法，还没有中文叫法的家族先沿用游戏原名（中文界面显示英文
 *  原名是看得出来的未翻译项，不是回落到另一语言的文案）。`enemyFamilyNames` 必须覆盖名册里的每个家族，
 *  `Tests/Viewer/map-enemy-variant.test.ts` 守住这一点。 */
interface EnemyFamilyName {
    zh: string;
    en: string;
}
const parseNameTable = (value: unknown): Readonly<Record<string, EnemyFamilyName>> => {
    if (!isRecord(value)) throw Error(englishErrorText('authoringMessages.englisherrors.enemyNames'));
    const rows: Array<[string, EnemyFamilyName]> = [];
    for (const [key, label] of Object.entries(value)) {
        if (!key || !isRecord(label) || typeof label.zh !== 'string' || typeof label.en !== 'string')
            throw Error(englishErrorText('authoringMessages.englisherrors.enemyNames'));
        rows.push([key, {zh: label.zh, en: label.en}]);
    }
    return Object.freeze(Object.fromEntries(rows));
};
const enemyNamesResource = defineDataResource('data/catalogs/map-enemy-names.json', value => {
    assertForgeJson(value, 'enemy family names');
    if (!isRecord(value)) throw Error(englishErrorText('authoringMessages.englisherrors.enemyNames'));
    return Object.freeze({families: parseNameTable(value.families), variants: parseNameTable(value.variants), summaries: parseNameTable(value.summaries)});
});
export const enemyFamilyNames = (): Readonly<Record<string, EnemyFamilyName>> => enemyNamesResource.get().families;
/** 一种敌人（模型家族）是什么的一句话，两种语言（名表 `summaries`）。 */
export const enemyFamilySummary = (family: string): EnemyFamilyName | undefined => enemyNamesResource.get().summaries[family];
/** 一只原版敌人（游戏编号）的叫法，两种语言：家族名；同一家族有几只原版敌人时带上它的变体（「白皮 · 刷怪」，名表 `variants`
 *  按游戏编号写）。名表外的家族用游戏原名。所有列出原版敌人的选择器都读这一句；只要版本那半（「休眠」）的读 `version`。 */
export function officialEnemyName(typeId: unknown): (EnemyFamilyName & {version?: EnemyFamilyName}) | undefined {
    const type = officialEnemyType(typeId);
    if (!type) return undefined;
    const {families, variants} = enemyNamesResource.get(),
        family = (type.family ? families[type.family] : undefined) ?? {zh: type.name, en: type.name},
        version = variants[type.enemyId];
    return version ? {zh: family.zh + ' · ' + version.zh, en: family.en + ' · ' + version.en, version} : family;
}

const familyLabel = (family: string, fallback: string) => enemyFamilyNames()[family] ?? {zh: fallback, en: fallback};

/** 地图里能添加的每一种原版敌人：放置面板与「在区域添加」读同一份。`fixed` 表示能定点放（有平衡与移动块），
 *  `random` 表示能写进区域随机规则；原版人口表里没有角色的敌人（大肉球、黑坦克……）也能，规则里由作者选角色。
 *  按原版用得多少排：人口表、波次和事件里提到得越多越靠前。 */
interface MapEnemyFamilyChoice {
    family: string;
    name: {zh: string; en: string};
    fixed: boolean;
    random: boolean;
}
export function mapEnemyFamilies(models: readonly {group?: string; familyId: string; name: string}[]): MapEnemyFamilyChoice[] {
    const rows: (MapEnemyFamilyChoice & {uses: number})[] = [];
    for (const model of models) {
        if (model.group !== 'enemies' || rows.some(row => row.family === model.familyId)) continue;
        const types = familyEnemyTypes(model.familyId),
            fixed = types.some(type => type.spawnable),
            random = !!familyPopulationType(model.familyId);
        const uses = types.reduce((sum, type) => sum + type.populationRoles.length + type.wavePopulations + type.enemyIdEvents, 0);
        if (fixed || random) rows.push({family: model.familyId, name: familyLabel(model.familyId, model.name), fixed, random, uses});
    }
    return rows.sort((a, b) => b.uses - a.uses);
}

/** 体型摘要：倍率不是文案，两种语言通用。`min === max` 时写成 `0.3×`，否则 `0.3–0.5×`。 */
interface MapEnemySize {
    min: number;
    max: number;
    summary: string;
}

/** 预算行的一项候选。`value` 与 `family` 一起写进预算行，其余字段只用于显示与说明来源。 */
export interface MapEnemyCandidate {
    /** 列表用的稳定标识：官方 `official:<类型编号>`，作者变体是它的工程块 id。 */
    id: string;
    /** 写进预算行 `typeId` 的值。 */
    value: EnemyTypeReference;
    kind: 'official' | 'authored';
    /** 写进预算行 `enemyId` 的模型家族。 */
    family: string;
    /** 显示名（中英都有）。 */
    name: {zh: string; en: string};
    /** 敌人编辑器里的原型：和模型家族同一个标识，前端用它打开对应原型。 */
    prototype: {id: string; name: {zh: string; en: string}};
    /** 这一块自己的体型摘要；块里没有 `SizeRange` 时为 null。 */
    size: MapEnemySize | null;
    /** 这一块 Enemy 的原版来源类型：官方候选就是它自己，作者变体是它复制的那一块。 */
    source: {enemyId: string; name: string};
}

/** 一块 Enemy 的体型摘要：只读它自己的 `ModelDatas[0].SizeRange`。 */
function enemySizeSummary(block: unknown): MapEnemySize | null {
    if (!isRecord(block) || !Array.isArray(block.ModelDatas)) return null;
    const model = block.ModelDatas[0];
    if (!isRecord(model) || !isRecord(model.SizeRange)) return null;
    const x = model.SizeRange.x,
        y = model.SizeRange.y;
    if (typeof x !== 'number' || !Number.isFinite(x) || typeof y !== 'number' || !Number.isFinite(y)) return null;
    const min = Math.min(x, y),
        max = Math.max(x, y);
    return {min, max, summary: min === max ? String(min) + '×' : String(min) + '–' + String(max) + '×'};
}

/**
 * 这个工程能放进区域预算的敌人：游戏能当敌人生成的原版类型，加上工程里的作者变体（来源类型能生成的）。
 * `data` 是编译用的同一份原生数据（`data/maps/game`），原版候选的体型从它自己的 Enemy 块读。
 * 解析不通过、或变体已被删除/改名的项不列进来：那属于 `validateProject` 报的问题。
 */
interface CandidateEnemyBlock {
    id: string;
    sourceId?: number;
    fields: NativeBlock;
}
const authoredCandidate = (block: CandidateEnemyBlock): MapEnemyCandidate | null => {
    const source = officialEnemyTypes().find(type => type.enemyId === String(block.sourceId ?? ''));
    if (!source?.family || !source.spawnable) return null;
    const authorName = typeof block.fields.name === 'string' && block.fields.name ? block.fields.name : block.id;
    const label = familyLabel(source.family, source.name);
    return {
        id: block.id,
        value: {$ref: 'block', id: block.id},
        kind: 'authored',
        family: source.family,
        name: {zh: authorName, en: authorName},
        prototype: {id: source.family, name: label},
        size: enemySizeSummary(block.fields),
        source: {enemyId: source.enemyId, name: source.name}
    };
};
export function enemyCandidatesForMap(project: MapProject, data: NativeGameData | null | undefined): MapEnemyCandidate[] {
    const candidates: MapEnemyCandidate[] = [];
    for (const type of officialEnemyTypes()) {
        if (!type.family || !type.spawnable) continue;
        const block = data?.Enemy?.Blocks.find(row => String(row.persistentID) === type.enemyId) ?? null;
        const label = familyLabel(type.family, type.name);
        candidates.push({
            id: 'official:' + type.enemyId,
            value: type.enemyId,
            kind: 'official',
            family: type.family,
            name: label,
            prototype: {id: type.family, name: label},
            size: enemySizeSummary(block),
            source: {enemyId: type.enemyId, name: type.name}
        });
    }
    for (const block of project.native?.blocks ?? []) {
        if (block.type !== 'Enemy' || !authoredEnemyBlock(project, block.id)) continue;
        const candidate = authoredCandidate(block);
        if (candidate) candidates.push(candidate);
    }
    return candidates;
}

export interface EnemyWaveStats {
    health: number | null;
    weakspot: number | null;
    armor: number | null;
    melee: number | null;
    tentacle: number | null;
    speed: number | null;
    rush: number | null;
    /** 体型倍率区间 `Enemy.ModelDatas[0].SizeRange`：敌人工坊做的大小变体就改在这里。 */
    size: {min: number; max: number} | null;
    /** 这只敌人有哪些攻击方式（`AI_Abilities` 里启用的类别），升序。 */
    abilities: number[];
    /** 这只敌人是本工程里的作者变体（原版数据里没有这个编号）。 */
    authored: boolean;
}

/** 读一只敌人在这个关卡里的数值（作者改过的块先于原版块）；关联块缺失的那一项是 `null`。波次表与内容库读同一份。 */
export function enemyWaveStats(game: Pick<NativeGameDocument, 'blocks'>, data: NativeGameData, enemyId: number): EnemyWaveStats {
    const enemy = blockFor(game, data, 'Enemy', enemyId);
    const linked = (type: string, field: string) => {
        const id = nativeNumber(enemy?.[field]);
        return id === undefined ? undefined : blockFor(game, data, type, id);
    };
    const balancing = linked('EnemyBalancing', 'BalancingDataId'),
        movement = linked('EnemyMovement', 'MovementDataId'),
        behavior = linked('EnemyBehavior', 'BehaviorDataId');
    const health = nativeObject(balancing?.Health),
        read = (value: Parameters<typeof nativeNumber>[0]) => nativeNumber(value) ?? null;
    const model = Array.isArray(enemy?.ModelDatas) ? nativeObject(enemy.ModelDatas[0]) : undefined,
        range = nativeObject(model?.SizeRange);
    const low = nativeNumber(range?.x),
        high = nativeNumber(range?.y);
    const abilities = [
        ...new Set(
            (Array.isArray(enemy?.AI_Abilities) ? enemy.AI_Abilities : []).flatMap(row => {
                const ability = nativeObject(row),
                    type = nativeNumber(ability?.AbilityType);
                return ability?.Enabled === false || type === undefined || type === 0 ? [] : [type];
            })
        )
    ].sort((a, b) => a - b);
    return {
        health: read(health?.HealthMax),
        weakspot: read(health?.WeakspotDamageMulti),
        armor: read(health?.ArmorDamageMulti),
        melee: read(balancing?.MeleeAttackDamage),
        tentacle: read(balancing?.TentacleAttackDamage),
        speed: read(movement?.GlobalAnimSpeedMulti),
        rush: read(behavior?.RushTargetDistance),
        size: low === undefined || high === undefined ? null : {min: low, max: high},
        abilities,
        authored: !data.Enemy?.Blocks.some(row => row.persistentID === enemyId) && game.blocks.Enemy?.some(row => row.persistentID === enemyId) === true
    };
}

/** `AgentAbility` 成员名（编号即下标），内容库的事实与敌人工坊的能力名共用这一份写法。 */
export const enemyAbilityNames = [
    'None',
    'Melee',
    'Ranged',
    'Alarm',
    'Defensive',
    'Healing',
    'GroupEnhance',
    'Detection',
    'DoorBreaker',
    'SpawnChildren'
] as const;

/** 内容库的原版敌人：一只原版敌人块一条（波次名单与定点敌人收的就是这个 EnemyID），家族与变体两种语言的名字、能不能定点 / 进区域随机 /
 *  进原版波次，和它自己块里的数值。标签：`family:<家族>`、`spawn:fixed|random|wave`。 */
export function enemyCatalogEntries(data: NativeGameData): {entries: CatalogEntry[]; tagNames: Map<string, CatalogText>} {
    const empty = {blocks: {}} as Pick<NativeGameDocument, 'blocks'>,
        entries: CatalogEntry[] = [],
        tagNames = new Map<string, CatalogText>();
    for (const type of officialEnemyTypes()) {
        if (!type.family) continue;
        const random = type.populationRoles.length > 0,
            wave = type.wavePopulations > 0 || type.enemyIdEvents > 0;
        if (!type.spawnable && !random) continue;
        const name = officialEnemyName(type.enemyId)!,
            stats = enemyWaveStats(empty, data, Number(type.enemyId));
        tagNames.set('family:' + type.family, familyLabel(type.family, type.family));
        entries.push({
            kind: 'enemies',
            id: type.enemyId,
            name: {zh: name.zh, en: name.en},
            ...(enemyFamilySummary(type.family) ? {summary: enemyFamilySummary(type.family)} : {}),
            tags: ['family:' + type.family, ...(type.spawnable ? ['spawn:fixed'] : []), ...(random ? ['spawn:random'] : []), ...(wave ? ['spawn:wave'] : [])],
            aliases: [type.name],
            facts: {
                family: type.family,
                dataName: type.name,
                vanillaWavePopulations: type.wavePopulations,
                health: stats.health,
                weakspotMultiplier: stats.weakspot,
                armorMultiplier: stats.armor,
                meleeDamage: stats.melee,
                tentacleDamage: stats.tentacle,
                size: stats.size,
                abilities: stats.abilities.map(ability => enemyAbilityNames[ability] ?? ability)
            },
            use: 'wave_add / wave_set roster enemy (this id as a number); enemy_place family with type (this id); enemy_addZoneRule family (spawn:random)'
        });
    }
    return {entries, tagNames};
}

/** 一个作者敌人变体在地图里的候选：先把块放进一份只有它的工程里解析，和地图工坊列出的是同一项。
 *  来源类型游戏没法当敌人生成时为 null：它放不进区域预算。 */
export function authoredEnemyCandidate(block: AuthoredEnemyBlock): MapEnemyCandidate | null {
    return authoredCandidate(block);
}

/**
 * 敌人编辑器「放进关卡」：变体的 Enemy 块和它改过的关联块写进工程，目标区域加一行指向它的预算，
 * 写的值就是地图工坊里选这个变体时写的候选值。同一个变体再放一次时整组替换：这次没再改的关联块也一并移走，
 * Enemy 块重新指回原版那一块。区域里已经有指着同一块 Enemy 的行时不再加第二行：再放一次是把这一块
 * 写两遍，行 id 与随机数量都保持原来的那一行（MAP-RANDOM-CORE-0921 起同类型的多行是各自独立的分组）。
 *
 * 变体的行为随它自己走（合同 §4.1「敌人行为只在敌人编辑器里挂」），所以这一次把草稿现在的行为写在
 * **那一块 Enemy 自己的 `behaviors` 上**：行为属于变体本身，地图工程只留下这一块，不建敌人挂载表。
 * 草稿里删光行为就把这个字段撤掉——空库不写进工程，导出时按 `enemy-type` 挂到这一块拿到的编号。
 * 外观、部位与背击同样写在这一块的 `profile` 上，都没改时不写。
 */
export function placeAuthoredEnemy(
    project: MapProject,
    zoneId: string,
    variant: AuthoredEnemyVariant,
    budgetId?: string,
    count?: number
): {project: MapProject; added: boolean; mounted: boolean; budget: string} {
    const candidate = authoredEnemyCandidate(variant.enemy);
    if (!candidate) throw Error(englishErrorText('authoringMessages.englisherrors.enemyRole'));
    const next = deepCopyForgeJson(project),
        zone = next.zones.find(row => row.id === zoneId);
    if (!zone) throw Error(englishErrorText('authoringMessages.englisherrors.zoneMissing'));
    const selected = budgetId === undefined ? undefined : zone.enemies.find(row => row.id === budgetId);
    if (budgetId !== undefined && !selected) throw Error(englishErrorText('authoringMessages.englisherrors.enemyBudgetMissing'));
    installAuthoredEnemy(next, variant);
    const mounted = !!variant.enemy.behaviors?.references.length;
    if (selected) {
        selected.enemyId = candidate.family;
        selected.typeId = {$ref: 'block', id: variant.blockId};
        return {project: next, added: false, mounted, budget: selected.id!};
    }
    const key = enemyBudgetTargetKey(candidate.value);
    let budget = zone.enemies.find(row => row.enemyId === candidate.family && enemyBudgetTargetKey(row.typeId) === key);
    const added = !budget;
    if (!budget) {
        const typeId = typeof candidate.value === 'string' ? candidate.value : {$ref: 'block', id: candidate.value.id};
        budget = {id: makeId('budget'), enemyId: candidate.family, typeId, count: 5};
        zone.enemies.push(budget);
    }
    // 「放进关卡 → 随机敌人」给的数量写在这一行上（已有的行也改成这个数）。
    if (count !== undefined) budget.count = count;
    return {project: next, added, mounted, budget: budget.id!};
}

/** 安装整组作品块；它的区域分布独立于作品内容，更新不创建或改写任何预算行。 */
export function installAuthoredEnemy(project: MapProject, variant: AuthoredEnemyVariant): void {
    if (!project.native) throw Error(englishErrorText('authoringMessages.englisherrors.mapDataMissing'));
    validateEnemySourceStamp(variant.enemy.enemySource, variant.blockId);
    const workId = variant.enemy.enemySource.workId;
    if (variant.enemy.id !== variant.blockId || !variant.blocks.includes(variant.enemy) || variant.blocks.some(block => !authoredEnemyOwnsBlock(workId, block)))
        throw Error(englishErrorText('authoringMessages.englisherrors.enemyData'));
    project.native.blocks = [...project.native.blocks.filter(row => !authoredEnemyOwnsBlock(workId, row)), ...structuredClone(variant.blocks)];
}

export function updateAuthoredEnemy(project: MapProject, variant: AuthoredEnemyVariant): MapProject {
    if (!authoredEnemyBlock(project, variant.blockId)) throw Error(englishErrorText('authoringMessages.englisherrors.enemyMissing'));
    const next = deepCopyForgeJson(project);
    installAuthoredEnemy(next, variant);
    return next;
}
