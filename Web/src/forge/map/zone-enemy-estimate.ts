import {isRecord} from '../json.ts';
/** 区域刷怪只数估算：地图工坊结构图用的算法（攻略布局成品当初也按它算）。
 *  输入是原生块的行（区域的 `EnemySpawningInZone` 一行、匹配的 `EnemyGroup` 块、关卡 `EnemyPopulation.RoleDatas`、
 *  `ExpeditionBalance.EnemyPopulationPerZone`），输出是只数范围；缺少费用数据时给分配量档位，不猜只数。 */
type Row = Record<string, unknown>;
export type ZoneEnemyAmount =
    | {kind: 'estimate'; min: number; max: number; basis: 'population-cost'}
    | {kind: 'tier'; tier: 'low' | 'medium' | 'high'; basis: 'zone-budget'; reason: string};

const rows = (value: unknown): Row[] => (Array.isArray(value) ? value.filter((entry): entry is Row => isRecord(entry)) : []);
const number = (value: unknown, where: string): number => {
    if (typeof value !== 'number' || !Number.isFinite(value)) throw Error(where + ' 不是数字');
    return value;
};
// Unity Mathf.RoundToInt 使用 ties-to-even；角色份额与费用均按原生 Single 运算。
const roundEven = (value: number) => (value % 1 === 0.5 ? 2 * Math.round(value / 2) : Math.round(value));

/** 一行区域刷怪会从哪些敌群里抽：同类型、同难度、启用且权重为正（LG_PopulateZone 的候选）。 */
export function spawnEnemyGroups(spawn: Row, groups: readonly Row[]): Row[] {
    const type = number(spawn.GroupType, 'GroupType'),
        difficulty = number(spawn.Difficulty, 'Difficulty');
    return groups.filter(
        group => group.Type === type && group.Difficulty === difficulty && group.internalEnabled !== false && Number(group.RelativeWeight) > 0
    );
}

/** 一个敌群一次刷出几只（范围）与按敌人分的构成：`mix` 是敌人编号到份额（合计 1），每档的只数按人口表里
 *  同档候选的权重分给各个敌人。缺费用数据或预算非正时返回原因，不猜只数。 */
export type EnemyGroupCount = {min: number; max: number; score: number; mix: Map<number, number>} | {problem: string};
export function enemyGroupCount(group: Row, populationRoles: readonly Row[], groupScoreMultiplier = 1.2): EnemyGroupCount {
    const score = number(group.MaxScore, 'EnemyGroup.MaxScore');
    if (score <= 0) return {problem: '敌群预算非正，无法估算只数；档位仅比较一份每区预算'};
    let min = 0,
        max = 0;
    const weights = new Map<number, number>();
    for (const role of rows(group.Roles)) {
        const mode = number(role.Distribution, 'EnemyGroup.Roles.Distribution');
        if (mode === 0) continue;
        const matches = populationRoles.filter(
            candidate => candidate.Role === role.Role && candidate.Difficulty === group.Difficulty && Number(candidate.Weight) > 0
        );
        if (!matches.length || matches.some(candidate => !(Number(candidate.Cost) > 0))) return {problem: '缺少有效角色费用；档位仅比较一份每区预算'};
        let low = 1,
            high = 1;
        if (mode !== 1) {
            // GetPopMultiplier (0x156FEC0) 对应 eEnemyRoleDistribution 的原生份额。
            const share = ({2: 0.25, 3: 0.5, 4: 0.75, 5: 1, 6: 0.15, 7: 0.1, 8: 0.05} as Record<number, number>)[mode];
            if (share === undefined) throw Error('未知 EnemyRoleDistribution ' + mode);
            const costs = matches.map(candidate => number(candidate.Cost, 'EnemyPopulation.RoleDatas.Cost'));
            const count = (budget: number, cost: number) => roundEven(Math.fround(Math.fround(Math.fround(share) * Math.fround(budget)) / Math.fround(cost)));
            low = count(score, Math.max(...costs));
            high = count(Math.fround(score * Math.fround(groupScoreMultiplier)), Math.min(...costs));
        }
        min += low;
        max += high;
        const total = matches.reduce((sum, candidate) => sum + Number(candidate.Weight), 0);
        for (const candidate of matches) {
            const enemy = Number(candidate.Enemy);
            weights.set(enemy, (weights.get(enemy) ?? 0) + ((low + high) / 2) * (Number(candidate.Weight) / total));
        }
    }
    // ScoreSpawnData 在所有角色取整为零时强制一只 (0x15725C8)；站位不足仍可能少于配置估算。
    const sum = [...weights.values()].reduce((a, b) => a + b, 0);
    const mix = new Map([...weights].map(([enemy, weight]) => [enemy, sum > 0 ? weight / sum : 1 / weights.size]));
    return {min: Math.max(1, min), max: Math.max(1, max), score, mix};
}

export function enemyAmount(spawn: Row, groups: readonly Row[], populationRoles: readonly Row[], perZone: number, groupScoreMultiplier = 1.2): ZoneEnemyAmount {
    const distribution = number(spawn.Distribution, 'Distribution'),
        value = number(spawn.DistributionValue, 'DistributionValue');
    const fallback = (reason: string): ZoneEnemyAmount => ({
        kind: 'tier',
        tier: value < 1 ? 'low' : value > 1 ? 'high' : 'medium',
        basis: 'zone-budget',
        reason
    });
    if (distribution === 0 || perZone < 0.1) return {kind: 'estimate', min: 0, max: 0, basis: 'population-cost'};
    if (!groups.length) return fallback('缺少匹配敌群，无法按角色费用估算只数；档位仅比较一份每区预算');
    const groupCounts: {min: number; max: number; score: number}[] = [];
    for (const group of groups) {
        const counted = enemyGroupCount(group, populationRoles, groupScoreMultiplier);
        if ('problem' in counted) return fallback(counted.problem);
        groupCounts.push(counted);
    }
    if (distribution === 1)
        return {
            kind: 'estimate',
            min: Math.min(...groupCounts.map(group => group.min)),
            max: Math.max(...groupCounts.map(group => group.max)),
            basis: 'population-cost'
        };
    // LG_PopulateZone: Rel_Value × EnemyPopulationPerZone；每组随机抽一个候选敌群，扣 MaxScore × Random[1,1.2]，余量 <=3 停止 (0x1595002)，
    // 至少一组。只数与扣分同属一组：最少按「扣满 1.2 倍、刷最少」走，最多按「只扣 MaxScore、刷最多」走，逐组取最省与最多的抽法。
    const budget = Math.fround(value * perZone);
    const walk = (pick: (a: number, b: number) => number, count: (group: (typeof groupCounts)[number]) => number, spend: (score: number) => number) => {
        const memo = new Map<string, number>();
        const rest = (left: number, first: boolean): number => {
            if (!first && left <= 3) return 0;
            const key = left.toFixed(4);
            if (!first && memo.has(key)) return memo.get(key)!;
            const value = groupCounts.map(group => count(group) + rest(left - spend(group.score), false)).reduce((a, b) => pick(a, b));
            if (!first) memo.set(key, value);
            return value;
        };
        return rest(budget, true);
    };
    return {
        kind: 'estimate',
        min: walk(
            Math.min,
            group => group.min,
            score => score * Math.fround(1.2)
        ),
        max: walk(
            Math.max,
            group => group.max,
            score => score
        ),
        basis: 'population-cost'
    };
}
