import {isFiniteNumber} from './json.ts';
/** 原版生存波（SurvivalWaveSettings + SurvivalWavePopulation）实际刷多少只、刷哪几种、隔多久：网站侧唯一一份算法。
 *  游戏里刷怪仍由原版 SurvivalWave 执行，这里只做预测，所以 Mods 不需要第二份。
 *
 *  依据（GameAssembly 反编译，产物在 artifacts/work/wave-model/：b1/b2/b3/b6/b7.named.c）：
 *  - SurvivalWave.MastermindUpdate：InitialPause（SpawnDelay + m_pauseBeforeStart）→ StartWave → 每组前
 *    EnemyCostManager.IsAllowed(m_populationPointsMinPerGroup) → SpawnGroup → 等 m_pauseBetweenGroups → 本波花满才进波间
 *    停顿：计时从 m_wavePauseMax 起，按 m_wavePauseMax / Lerp(m_wavePauseMin, m_wavePauseMax, (在场成本 − min_atCost)/(max_atCost − min_atCost))
 *    的速度递减，在场成本 ≥ m_wavePauseMax_atCost 时冻结；总点数 > 0 且已花 ≥ 总点数时整个事件结束。
 *  - SurvivalWave.StartWave：本波上限 = Lerp(每波起, 每波止, 爬坡)，有总点数时再取 Min(…, 总点数 − 已花)。
 *  - SurvivalWave.RegisterGroup：一组预算 = Min(Lerp(每组起, 每组止, 爬坡), Max(1, 本波上限 − 本波已花))。
 *  - EnemyGroup.SurvivalSpawning：先挑档位、刷出、再扣该档单价（EnemyCostManager.GetEnemyCost），剩余 ≥ 1 继续；
 *    同维度剩余可用成本（GetPointsLeft）< 1 时提前收尾。人口表该档为 0 时刷 16 号敌人。
 *  - EnemyPopulationManager.GetNextType_UsingMaxLimits / GetFilteredTypes / GetWeightedRandomType：m_filterType 1 排除、
 *    其余为只含，空表为全部五档；再去掉 m_enemyTypeLimits[档] ≤ 计数 的档位，全被去掉时退回 Standard。
 *  - 单价与在场上限：Resources 的 EnemyCost_Normal（Mastermind.Setup 固定 LoadCostSetting(Normal)）。
 *    上限表在 sharedassets1 的 EnemyPopulationManager；RegisterType 无调用方，计数恒为 0，所以只有上限 0 的 Boss 档被去掉。
 *  - 在场成本：同维度进入攻击状态的敌人（含被吵醒的睡眠怪）按各自 EnemyDataBlock.EnemyType 的单价累加
 *    （EnemyAI.ModeChange / EnemyAgent.AllocateCost，死亡时 DeallocateCost）。随现场变化，这里只给阈值。 */

type Row = Readonly<Record<string, unknown>>;
const num = (value: unknown, fallback = 0) => (isFiniteNumber(value) ? value : fallback);

/** eEnemyType 顺序。 */
export const waveRoleNames = ['Weakling', 'Standard', 'Special', 'MiniBoss', 'Boss'] as const;
/** EnemyCost_Normal 的 m_enemyCosts。 */
export const waveRoleCosts = [0.75, 1, 1, 2, 2] as const;
/** EnemyCost_Normal 的 m_allowedTotalCost：同一维度在场成本上限。 */
export const waveAliveCostCap = 25;
/** EnemyPopulationManager.m_enemyTypeLimits；计数恒为 0，只有 0 会把档位筛掉。 */
const waveRoleLimits = [100, 100, 10, 1, 0] as const;
const fallbackRole = 1,
    fallbackEnemy = 16;
/** EnemyGroup.SurvivalSpawning：同一组里相邻两只的间隔（m_nextSpawn += 0.2）。 */
export const waveSpawnStepSeconds = 0.2;
/** 一组 n 只全部刷出所需的秒数：第一只立即，之后每只 0.2 秒。 */
export const waveGroupSpawnSeconds = (count: number) => Math.max(0, count - 1) * waveSpawnStepSeconds;

export interface WaveRole {
    role: number;
    name: (typeof waveRoleNames)[number];
    cost: number;
    enemy: number;
}
/** 筛选里写了、但原版永远不会刷的档位（目前只有 Boss）。 */
export function waveBlockedRoles(settings: Row): number[] {
    return selectedRoles(settings).filter(role => waveRoleLimits[role] <= 0);
}
function selectedRoles(settings: Row): number[] {
    const filter = Array.isArray(settings.m_populationFilter) ? settings.m_populationFilter.filter((value): value is number => typeof value === 'number') : [];
    const exclude = settings.m_filterType === 1;
    return [0, 1, 2, 3, 4].filter(role => !filter.length || (exclude ? !filter.includes(role) : filter.includes(role)));
}
/** 这对设置与人口表实际能刷出的档位与敌人。 */
export function waveRoles(settings: Row, population?: Row): WaveRole[] {
    const roles = selectedRoles(settings).filter(role => waveRoleLimits[role] > 0);
    return (roles.length ? roles : [fallbackRole]).map(role => {
        const enemy = num(population?.['WaveRole' + waveRoleNames[role]]);
        return {role, name: waveRoleNames[role], cost: waveRoleCosts[role], enemy: enemy > 0 ? enemy : fallbackEnemy};
    });
}

export interface Range {
    min: number;
    max: number;
}
/** 一组预算花完的各种结局：花了多少点、刷了几只（最少 / 最多）。 */
function groupOutcomes(budget: number, costs: readonly number[]): {spent: number; min: number; max: number}[] {
    // 单一单价：刷到剩余预算 < 1 为止，只有一种结局；闭式解避免大预算时逐只递归。
    const only = new Set(costs);
    if (only.size === 1) {
        const cost = costs[0]!,
            n = budget >= 1 ? Math.floor((budget - 1) / cost) + 1 : 1;
        return [{spent: n * cost, min: n, max: n}];
    }
    const out = new Map<string, {spent: number; min: number; max: number}>();
    const seen = new Set<string>();
    const walk = (left: number, spent: number, count: number) => {
        const key = left.toFixed(4) + '|' + count;
        if (seen.has(key)) return;
        seen.add(key);
        for (const cost of new Set(costs)) {
            const rest = left - cost,
                total = spent + cost,
                n = count + 1;
            if (rest >= 1) {
                walk(rest, total, n);
                continue;
            }
            const id = total.toFixed(4),
                row = out.get(id);
            if (row) {
                row.min = Math.min(row.min, n);
                row.max = Math.max(row.max, n);
            } else out.set(id, {spent: total, min: n, max: n});
        }
    };
    walk(budget, 0, 0);
    return [...out.values()];
}
const merge = (a: Range | null, b: Range): Range => (a ? {min: Math.min(a.min, b.min), max: Math.max(a.max, b.max)} : b);
const lerpRange = (start: number, end: number): Range => ({min: Math.min(start, end), max: Math.max(start, end)});
/** 爬坡进度 Clamp01((现在 − 事件开始) / m_populationRampOverTime)：爬坡 ≤ 0 时除出无穷大，恒取止值。 */
const rampRange = (settings: Row, start: string, end: string): Range =>
    num(settings.m_populationRampOverTime) > 0 ? lerpRange(num(settings[start]), num(settings[end])) : lerpRange(num(settings[end]), num(settings[end]));
/** 超过这么多组仍花不满一波，视为一直刷（例如每波 10000 点）。 */
const groupsPerWaveLimit = 200;

export interface WavePlan {
    roles: WaveRole[];
    /** 筛选里写了但永远刷不出的档位。 */
    blockedRoles: number[];
    /** 一组（新一波的第一组）刷几只；在场成本逼近上限时会提前收尾，实际可能更少。 */
    perGroup: Range;
    /** 每一档单独刷满一组时的只数（全抽到这一档）。 */
    byRole: {role: number; enemy: number; count: Range}[];
    /** 每波几组；花不满一波（一直刷）时为 null。 */
    groupsPerWave: Range | null;
    /** 组与组之间的等待（秒）。 */
    groupPause: number;
    /** 一波花满后的停顿（秒）：在场成本 ≤ atCost.min 时取 min 端，≥ atCost.max 时计时冻结。stalls：配置使停顿永不结束。 */
    wavePause: Range & {atCost: Range; stalls: boolean};
    /** 相邻两波第一组的间隔（秒，在场成本低于冻结线时）；一直刷时为 null。 */
    cycle: Range | null;
    /** 刷第一组前的等待：事件的 SpawnDelay 加 m_pauseBeforeStart。 */
    startDelay: number;
    /** 有总点数时整个事件刷几只、几波；不设总点数（一直刷）为 null。 */
    event: {enemies: Range; waves: Range} | null;
    /** 一组最多只数全部刷出所需秒数。 */
    groupSpawnSeconds: number;
    /** 组间等待不长于一组刷完的时间：花费还没记上就开下一组，会刷超。 */
    overspawns: boolean;
    /** 每组开刷前要求：在场成本 < 上限 − 这个值。 */
    groupNeedsAliveBelow: number;
}

export function wavePlan(settings: Row, population?: Row, spawnDelay = 0): WavePlan {
    const roles = waveRoles(settings, population),
        costs = roles.map(role => role.cost);
    const group = rampRange(settings, 'm_populationPointsPerGroupStart', 'm_populationPointsPerGroupEnd');
    const perWave = rampRange(settings, 'm_populationPointsPerWaveStart', 'm_populationPointsPerWaveEnd');
    const total = num(settings.m_populationPointsTotal, -1);
    const firstWave = (wave: number) => (total > 0 ? Math.min(wave, total) : wave);
    const budget = (groupPoints: number, wave: number, spent: number) => Math.min(groupPoints, Math.max(1, wave - spent));
    // 第一组：预算在爬坡两端之间，只数随预算单调不减。
    let perGroup: Range | null = null;
    for (const [g, w] of [
        [group.min, perWave.min],
        [group.max, perWave.max]
    ] as const)
        for (const row of groupOutcomes(budget(g, firstWave(w), 0), costs)) perGroup = merge(perGroup, row);
    const byRole = roles.map(role => ({
        role: role.role,
        enemy: role.enemy,
        count: [group.min, group.max]
            .map(g => groupOutcomes(budget(g, firstWave(perWave.max), 0), [role.cost])[0]!.min)
            .reduce<Range | null>((a, n) => merge(a, {min: n, max: n}), null)!
    }));
    // 每波几组：本波已花 ≥ 本波上限才结束这一波。
    let groupsPerWave: Range | null = null,
        endless = false;
    for (const [g, w] of [
        [group.min, perWave.min],
        [group.max, perWave.max]
    ] as const) {
        const memo = new Map<string, Range | null>();
        const walk = (spent: number, depth: number): Range | null => {
            if (depth > groupsPerWaveLimit) return null;
            const key = spent.toFixed(4);
            if (memo.has(key)) return memo.get(key)!;
            let result: Range | null = null;
            for (const row of groupOutcomes(budget(g, w, spent), costs)) {
                const next = spent + row.spent >= w ? {min: 1, max: 1} : walk(spent + row.spent, depth + 1);
                if (!next) {
                    result = null;
                    break;
                }
                result = merge(result, {min: next.min + (spent + row.spent >= w ? 0 : 1), max: next.max + (spent + row.spent >= w ? 0 : 1)});
            }
            memo.set(key, result);
            return result;
        };
        const value = walk(0, 0);
        if (!value) {
            endless = true;
            break;
        }
        groupsPerWave = merge(groupsPerWave, value);
    }
    if (endless) groupsPerWave = null;
    const pauseMin = num(settings.m_wavePauseMin),
        pauseMax = num(settings.m_wavePauseMax);
    const atCost = {min: num(settings.m_wavePauseMin_atCost), max: num(settings.m_wavePauseMax_atCost)};
    // 计时从 m_wavePauseMax 起，每帧扣 max / Lerp(min, max, t) × 帧时长，减到 < 0 才开下一波（MastermindUpdate 状态 2）。
    // max = 0 时永远走不完：min 也为 0 是 0/0 = NaN，NaN 比较恒假；min > 0 是速度 0，计时停在 0。原版 55 个 0/0 预设都这样，
    // 它们只有第一波刷满总点数（每波 ≥ 总点数）时才不受影响。max < 0 不是原版写法，一并按走不完算。
    // 原版另有 52 个 m_wavePauseMax_atCost ≤ 0 的预设（在场成本 ≥ 它时冻结，恒冻结），它们的 max 全是 0，已在这一条里。
    const stalls = pauseMax <= 0;
    const wavePause = {...lerpRange(pauseMax > 0 || pauseMin <= 0 ? pauseMin : 0, pauseMax > 0 ? pauseMax : 0), atCost, stalls};
    const groupPause = num(settings.m_pauseBetweenGroups);
    const cycle = groupsPerWave && !stalls ? {min: groupsPerWave.min * groupPause + wavePause.min, max: groupsPerWave.max * groupPause + wavePause.max} : null;
    return {
        roles,
        blockedRoles: waveBlockedRoles(settings),
        perGroup: perGroup ?? {min: 0, max: 0},
        byRole,
        groupsPerWave,
        groupPause,
        wavePause,
        cycle,
        startDelay: spawnDelay + num(settings.m_pauseBeforeStart),
        event: total > 0 ? eventRange(total, group, perWave, costs, stalls) : null,
        groupSpawnSeconds: waveGroupSpawnSeconds((perGroup ?? {max: 0}).max),
        overspawns: groupPause <= waveGroupSpawnSeconds((perGroup ?? {max: 0}).max),
        groupNeedsAliveBelow: waveAliveCostCap - num(settings.m_populationPointsMinPerGroup)
    };
}

/** 一直刷的时候每分钟大约刷几只：一波的只数 ÷ 相邻两波的间隔；一波永远花不满时按组间等待连续出组。
 *  不计在场成本上限（同维度 25 点）造成的停顿，所以是上限式的估算；停顿永不结束或间隔为 0 时给不出（null）。 */
export function waveEnemiesPerMinute(plan: WavePlan): Range | null {
    if (plan.groupsPerWave) {
        if (!plan.cycle || plan.cycle.min <= 0) return null;
        return {
            min: (plan.perGroup.min * plan.groupsPerWave.min * 60) / plan.cycle.max,
            max: (plan.perGroup.max * plan.groupsPerWave.max * 60) / plan.cycle.min
        };
    }
    const pause = Math.max(plan.groupPause, plan.groupSpawnSeconds);
    return pause > 0 ? {min: (plan.perGroup.min * 60) / pause, max: (plan.perGroup.max * 60) / pause} : null;
}

/** 事件开始后 `seconds` 秒内刷几只（扫完就停的扫描警报用）：等过 startDelay 刷第一组，之后每组隔 m_pauseBetweenGroups，
 *  一波刷满几组后再加波间停顿。最少端取每波组数最少、停顿最长、每组最少，最多端反之；不计在场成本上限，所以最多端是上限式的。
 *  组间与停顿都为 0（时间内无限组）时给不出（null）。 */
export function waveEnemiesWithin(plan: WavePlan, seconds: number): Range | null {
    const active = seconds - plan.startDelay;
    if (!(active >= 0)) return {min: 0, max: 0};
    const step = plan.groupsPerWave ? plan.groupPause : Math.max(plan.groupPause, plan.groupSpawnSeconds);
    const groups = (perWave: number | null, pause: number): number | null => {
        let time = 0,
            count = 0;
        while (time <= active) {
            for (let k = 0; (perWave === null || k < perWave) && time <= active; k++, count++, time += step) if (count > 10000) return null;
            if (perWave === null) break;
            time += pause;
        }
        return count;
    };
    const stall = (value: number) => (plan.wavePause.stalls ? Infinity : value);
    const fewest = groups(plan.groupsPerWave?.min ?? null, stall(plan.wavePause.max)),
        most = groups(plan.groupsPerWave?.max ?? null, stall(plan.wavePause.min));
    return fewest === null || most === null ? null : {min: plan.perGroup.min * fewest, max: plan.perGroup.max * most};
}

/** 有总点数的事件：已花 ≥ 总点数即结束；第一波上限 < 1 时一只都不刷，之后的波不再检查。
 *  `stalls`：波间停顿永不结束，第一波花满后再不刷（事件也不结束）。 */
function eventRange(total: number, group: Range, perWave: Range, costs: readonly number[], stalls: boolean): {enemies: Range; waves: Range} {
    let enemies: Range | null = null,
        waves: Range | null = null;
    for (const [g, w] of [
        [group.min, perWave.min],
        [group.max, perWave.max]
    ] as const) {
        const memo = new Map<string, {enemies: Range; waves: Range}>();
        const wave = (spentTotal: number, spentWave: number, cap: number): {enemies: Range; waves: Range} => {
            const key = spentTotal.toFixed(4) + '|' + spentWave.toFixed(4) + '|' + cap.toFixed(4);
            const hit = memo.get(key);
            if (hit) return hit;
            let result: {enemies: Range; waves: Range} | null = null;
            for (const row of groupOutcomes(Math.min(g, Math.max(1, cap - spentWave)), costs)) {
                const all = spentTotal + row.spent,
                    inWave = spentWave + row.spent;
                const rest =
                    all >= total || (inWave >= cap && stalls)
                        ? {enemies: {min: 0, max: 0}, waves: {min: 1, max: 1}}
                        : inWave >= cap
                          ? shift(wave(all, 0, Math.min(w, Math.max(0, total - all))), 0, 1)
                          : wave(all, inWave, cap);
                const value = shift(rest, row.min, 0, row.max);
                result = result ? {enemies: merge(result.enemies, value.enemies), waves: merge(result.waves, value.waves)} : value;
            }
            memo.set(key, result!);
            return result!;
        };
        const first = Math.min(w, total);
        const value = first < 1 ? {enemies: {min: 0, max: 0}, waves: {min: 0, max: 0}} : wave(0, 0, first);
        enemies = merge(enemies, value.enemies);
        waves = merge(waves, value.waves);
    }
    return {enemies: enemies!, waves: waves!};
}
const shift = (value: {enemies: Range; waves: Range}, enemiesMin: number, wavesAdd: number, enemiesMax = enemiesMin) => ({
    enemies: {min: value.enemies.min + enemiesMin, max: value.enemies.max + enemiesMax},
    waves: {min: value.waves.min + wavesAdd, max: value.waves.max + wavesAdd}
});
