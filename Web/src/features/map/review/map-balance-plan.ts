import type {BalancePool} from './map-balance-combat.ts';
import type {BalanceAnalysis, BalanceWeaponRow, BalanceZoneFacts} from './map-balance.ts';
import type {BalanceSupplyKind} from './map-balance-inventory.ts';
import type {BalanceAlarm} from './map-balance-encounters.ts';
import type {MapBalanceAssumptions} from '../../../forge/map/map-balance-settings.ts';

/** 平衡辅助的账本：把 worker 算好的区域事实与击杀成本表，套上作者假设，得出每个区域与整关的弹药收支、
 *  需要的命中率。部位击杀代价来自 worker，其余分配条件在这里即时重算。
 *
 *  模型（界面上逐条写明，都是可改或可见的假设）：
 *  - 敌人按每个区域的预算与定点敌人计数，再加上数量确定的原版敌群投放行、血门、反应堆波次与精确名单波次
 *    （`map-balance-encounters.ts`）；随机部分取「最少~最多」，定点敌人一只算一只。按时间或人口点数持续刷的
 *    警报与波次只给估算（`BalancePlan.estimates`），不进账本与判定。
 *  - 每只敌人的击杀方式：近战/潜行（不花弹药）、哨戒枪（工具弹药）、开枪（主武器标准弹药，副武器特殊弹药）。
 *  - 开枪的花费 = 全部命中时的花费 ÷ 命中率（没打中的子弹不改变敌人状态，期望发数正好按比例放大）。
 *  - 哨戒枪按全部命中计，部位命中分配沿用作者的同一项假设，不由原生瞄准方向推定。
 *  - 全队弹药合在一起算：开局每人 PlayerDataBlock 的初始弹药；本区域的补给在本区域战斗中就能拿到；
 *    捡到但一时装不下的弹药包可以留着以后用，所以账本不设上限。 */

/** 原版 PlayerDataBlock（OriginalDataBlocks 6244c016）的初始与上限；一次弹药包/工具包使用补上限的 20%。 */
export const playerAmmo: Readonly<Record<BalancePool, {initial: number; max: number; perUse: number}>> = Object.freeze({
    standard: {initial: 300, max: 460, perUse: 92},
    special: {initial: 150, max: 230, perUse: 46},
    tool: {initial: 100, max: 150, perUse: 30}
});
/** 一整包（1.0）= 5 次使用。 */
export const usesPerPack = 5;
export const balancePools: readonly BalancePool[] = ['standard', 'special', 'tool'];
/** 每种弹药从哪种补给来：一次弹药包使用同时补主副武器。 */
const poolSupply: Record<BalancePool, BalanceSupplyKind> = {standard: 'WeaponAmmo', special: 'WeaponAmmo', tool: 'ToolAmmo'};

export type BalanceTier = 'cheap' | 'costly';
export type BalanceCase = 'average' | 'max';
export type BalanceVerdict = 'ok' | 'tight' | 'short' | 'none' | 'unknown';
interface BalanceLoadout {
    standard: BalanceWeaponRow | null;
    special: BalanceWeaponRow | null;
    tool: BalanceWeaponRow | null;
}
interface BalanceEnemyLine {
    key: string;
    name: string;
    count: number;
    min: number;
    max: number;
    fixed: number;
    /** 每只在当前命中率与部位命中分配下的开枪发数与弹药（主武器）；算不出为 null。 */
    shots: number | null;
    ammo: number | null;
    counted: boolean;
}
export interface BalanceDiagnostic {
    zoneId: string;
    zoneName: string;
    enemyKey: string;
    enemyName: string;
    pool: BalancePool;
    weaponId: string | null;
    weaponName: string | null;
    reason: string;
}
interface BalancePoolLine {
    demand: number | null;
    knownDemand: number;
    supply: number;
    before: number | null;
    after: number | null;
    verdict: BalanceVerdict;
}
export interface BalanceZoneLine {
    id: string;
    name: string;
    melee: number;
    kills: number;
    uncounted: number;
    enemies: BalanceEnemyLine[];
    diagnostics: BalanceDiagnostic[];
    pools: Record<BalancePool, BalancePoolLine>;
    /** 补给整包数（随机 + 定点）。 */
    packs: Record<BalanceSupplyKind, number | null>;
    verdict: BalanceVerdict;
}
interface BalanceSuggestion {
    zoneId: string;
    zoneName: string;
    pool: BalancePool;
    kind: BalanceSupplyKind;
    extraPacks: number;
    multiplier: number | null;
    suggested: number | null;
}
export interface BalancePlan {
    tier: BalanceTier;
    case: BalanceCase;
    loadout: BalanceLoadout;
    zones: BalanceZoneLine[];
    totals: Record<BalancePool, {start: number; supply: number; demand: number | null; knownDemand: number; end: number | null}>;
    diagnostics: BalanceDiagnostic[];
    packs: Record<BalanceSupplyKind, number>;
    kills: number;
    uncounted: number;
    /** 当前部位命中分配下，全关不断弹所需的最低命中率。 */
    requiredAccuracy: number | null;
    firstShort: {zoneId: string; zoneName: string; pool: BalancePool} | null;
    suggestions: BalanceSuggestion[];
    verdict: BalanceVerdict;
    notes: ('noMainWeapon' | 'noSpecialWeapon' | 'noSentry' | 'sharesOverOne')[];
    /** 没算进判定的警报与波次（估算或算不出），编辑器与导出页同读这一份。 */
    estimates: BalanceAlarm[];
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
type CostTable = Map<string, Map<string, number | null>>;
const costTable = (analysis: BalanceAnalysis, field: 'ammo' | 'shots'): CostTable => {
    const table: CostTable = new Map();
    for (const row of analysis.costs) {
        let weapon = table.get(row.weaponId);
        if (!weapon) {
            weapon = new Map();
            table.set(row.weaponId, weapon);
        }
        weapon.set(row.enemyKey, row[field]);
    }
    return table;
};
const zoneCount = (enemy: {min: number; max: number; fixed: number}, which: BalanceCase) =>
    (which === 'max' ? enemy.max : (enemy.min + enemy.max) / 2) + enemy.fixed;

/** 按整关敌人构成挑每种弹药里最省和最费的那件：先比能打死全部敌人的，再比平均每只的花费。 */
function balanceLoadout(analysis: BalanceAnalysis, tier: BalanceTier): BalanceLoadout {
    const ammo = costTable(analysis, 'ammo'),
        mix = new Map<string, number>();
    for (const zone of analysis.zones) for (const enemy of zone.enemies) mix.set(enemy.key, (mix.get(enemy.key) ?? 0) + zoneCount(enemy, 'average'));
    const pick = (pool: BalancePool) => {
        const scored = analysis.weapons
            .filter(weapon => weapon.pool === pool && !weapon.problem)
            .map(weapon => {
                let total = 0,
                    count = 0,
                    unknown = 0;
                for (const [key, weight] of mix) {
                    if (weight <= 0) continue;
                    const value = ammo.get(weapon.id)?.get(key) ?? null;
                    if (value === null) unknown += weight;
                    else {
                        total += value * weight;
                        count += weight;
                    }
                }
                return {weapon, unknown, cost: count ? total / count : Infinity};
            });
        scored.sort(
            (left, right) =>
                left.unknown - right.unknown ||
                (tier === 'cheap' ? left.cost - right.cost : right.cost - left.cost) ||
                left.weapon.name.localeCompare(right.weapon.name)
        );
        return scored[0]?.weapon ?? null;
    };
    return {standard: pick('standard'), special: pick('special'), tool: pick('tool')};
}

interface ZoneDemand {
    kills: number;
    uncounted: number;
    gun: Record<'standard' | 'special', number>;
    tool: number;
    enemies: BalanceEnemyLine[];
    diagnostics: BalanceDiagnostic[];
    unknown: Record<BalancePool, boolean>;
}
function zoneDemand(
    analysis: BalanceAnalysis,
    zone: BalanceZoneFacts,
    loadout: BalanceLoadout,
    assumptions: MapBalanceAssumptions,
    which: BalanceCase,
    ammo: CostTable,
    shots: CostTable,
    melee: number
): ZoneDemand {
    const sentry = loadout.tool ? Math.min(assumptions.sentryShare, 1 - melee) : 0,
        gun = Math.max(0, 1 - melee - sentry);
    const special = !loadout.special ? 0 : !loadout.standard ? 1 : assumptions.specialShare;
    const result: ZoneDemand = {
        kills: 0,
        uncounted: 0,
        gun: {standard: 0, special: 0},
        tool: 0,
        enemies: [],
        diagnostics: [],
        unknown: {standard: false, special: false, tool: false}
    };
    for (const enemy of zone.enemies) {
        const count = zoneCount(enemy, which),
            name = analysis.enemies.find(row => row.key === enemy.key)?.name ?? '';
        const main = loadout.standard ? (ammo.get(loadout.standard.id)?.get(enemy.key) ?? null) : null;
        const side = loadout.special ? (ammo.get(loadout.special.id)?.get(enemy.key) ?? null) : null;
        const tool = loadout.tool ? (ammo.get(loadout.tool.id)?.get(enemy.key) ?? null) : null;
        const counted =
            (gun * (1 - special) <= 0 || main !== null) &&
            (gun * special <= 0 || side !== null) &&
            (sentry <= 0 || tool !== null) &&
            (gun > 0 ? !!(loadout.standard || loadout.special) : true);
        result.kills += count;
        if (!counted) result.uncounted += count;
        const shares = {standard: gun * (1 - special), special: gun * special, tool: sentry},
            values = {standard: main, special: side, tool};
        for (const pool of balancePools) {
            if (count <= 0 || shares[pool] <= 0) continue;
            const value = values[pool];
            if (value !== null) {
                if (pool === 'tool') result.tool += count * shares[pool] * value;
                else result.gun[pool] += count * shares[pool] * value;
                continue;
            }
            result.unknown[pool] = true;
            const weapon = loadout[pool],
                model = analysis.enemies.find(row => row.key === enemy.key),
                cost = weapon ? analysis.costs.find(row => row.weaponId === weapon.id && row.enemyKey === enemy.key) : undefined;
            const reason = !weapon
                ? 'noSuitableWeapon'
                : !model
                  ? 'missingEnemyIdentity'
                  : model.hp === null
                    ? (model.modelProblem ?? 'unsupportedEnemyModel')
                    : !cost
                      ? 'missingCostRow'
                      : (cost.reason ?? 'missingCostResult');
            result.diagnostics.push({
                zoneId: zone.id,
                zoneName: zone.name,
                enemyKey: enemy.key,
                enemyName: name,
                pool,
                weaponId: weapon?.id ?? null,
                weaponName: weapon?.name ?? null,
                reason
            });
        }
        const mainShots = loadout.standard ? (shots.get(loadout.standard.id)?.get(enemy.key) ?? null) : null;
        result.enemies.push({
            key: enemy.key,
            name,
            count,
            min: enemy.min,
            max: enemy.max,
            fixed: enemy.fixed,
            shots: mainShots === null ? null : mainShots / Math.max(assumptions.accuracy, 1e-6),
            ammo: main === null ? null : main / Math.max(assumptions.accuracy, 1e-6),
            counted
        });
    }
    return result;
}

const packs = (zone: BalanceZoneFacts, kind: BalanceSupplyKind) => {
    const supply = zone.supply[kind];
    return supply.random === null && !supply.fixed ? null : (supply.random ?? 0) + supply.fixed;
};
const unitsPerPack = (pool: BalancePool) => playerAmmo[pool].perUse * usesPerPack;

/** 在给定部位命中分配下，全关不断弹需要的最低命中率：每个区域打完时累计开枪花费 ≤ 开局 + 累计补给。 */
function requiredAccuracyAt(demands: ZoneDemand[], zones: BalanceZoneFacts[], players: number): number | null {
    if (demands.some(demand => balancePools.some(pool => demand.unknown[pool]))) return null;
    let toolStock = players * playerAmmo.tool.initial;
    for (const [index, zone] of zones.entries()) {
        toolStock += (packs(zone, 'ToolAmmo') ?? 0) * unitsPerPack('tool');
        toolStock -= demands[index]?.tool ?? 0;
        if (toolStock < 0) return Infinity;
    }
    let required: number | null = null;
    for (const pool of ['standard', 'special'] as const) {
        let stock = players * playerAmmo[pool].initial,
            spent = 0;
        for (const [index, zone] of zones.entries()) {
            stock += (packs(zone, poolSupply[pool]) ?? 0) * unitsPerPack(pool);
            spent += demands[index]?.gun[pool] ?? 0;
            if (spent <= 0) continue;
            const need = stock > 0 ? spent / stock : Infinity;
            required = Math.max(required ?? 0, need);
        }
    }
    return required;
}

export function planBalance(analysis: BalanceAnalysis, assumptions: MapBalanceAssumptions, tier: BalanceTier, which: BalanceCase): BalancePlan {
    const accuracy = Math.max(assumptions.accuracy, 1e-6),
        players = assumptions.players;
    const loadout = balanceLoadout(analysis, tier),
        ammo = costTable(analysis, 'ammo'),
        shots = costTable(analysis, 'shots');
    const notes: BalancePlan['notes'] = [];
    if (!loadout.standard) notes.push('noMainWeapon');
    if (!loadout.special) notes.push('noSpecialWeapon');
    if (!loadout.tool && assumptions.sentryShare > 0) notes.push('noSentry');
    const meleeOf = (zone: BalanceZoneFacts) => clamp01(assumptions.zoneMeleeShare[zone.id] ?? assumptions.meleeShare);
    if (analysis.zones.some(zone => meleeOf(zone) + (loadout.tool ? assumptions.sentryShare : 0) > 1 + 1e-9)) notes.push('sharesOverOne');
    const demands = analysis.zones.map(zone => zoneDemand(analysis, zone, loadout, assumptions, which, ammo, shots, meleeOf(zone)));
    const stock: Record<BalancePool, number | null> = {
        standard: players * playerAmmo.standard.initial,
        special: players * playerAmmo.special.initial,
        tool: players * playerAmmo.tool.initial
    };
    const totals = Object.fromEntries(
        balancePools.map(pool => [pool, {start: stock[pool], supply: 0, demand: 0, knownDemand: 0, end: 0}])
    ) as BalancePlan['totals'];
    const packTotals: Record<BalanceSupplyKind, number> = {Health: 0, WeaponAmmo: 0, ToolAmmo: 0, Disinfection: 0};
    let firstShort: BalancePlan['firstShort'] = null,
        kills = 0,
        uncounted = 0;
    const suggestions: BalanceSuggestion[] = [];
    const zones: BalanceZoneLine[] = analysis.zones.map((zone, index) => {
        const demand = demands[index]!;
        kills += demand.kills;
        uncounted += demand.uncounted;
        const zonePacks = Object.fromEntries((['Health', 'WeaponAmmo', 'ToolAmmo', 'Disinfection'] as const).map(kind => [kind, packs(zone, kind)])) as Record<
            BalanceSupplyKind,
            number | null
        >;
        for (const kind of Object.keys(packTotals) as BalanceSupplyKind[]) packTotals[kind] += zonePacks[kind] ?? 0;
        const pools = Object.fromEntries(
            balancePools.map(pool => {
                const knownDemand = pool === 'tool' ? demand.tool : demand.gun[pool] / accuracy,
                    need = demand.unknown[pool] ? null : knownDemand,
                    supply = (zonePacks[poolSupply[pool]] ?? 0) * unitsPerPack(pool),
                    before = stock[pool];
                const after = before === null || need === null ? null : before + supply - need;
                stock[pool] = after;
                totals[pool].supply += supply;
                totals[pool].knownDemand += knownDemand;
                totals[pool].demand = totals[pool].demand === null || need === null ? null : totals[pool].demand + need;
                const verdict: BalanceVerdict =
                    need === null || after === null
                        ? 'unknown'
                        : need <= 0
                          ? 'none'
                          : after < 0
                            ? 'short'
                            : after < players * playerAmmo[pool].perUse
                              ? 'tight'
                              : 'ok';
                if (verdict === 'short' && after !== null) {
                    firstShort ??= {zoneId: zone.id, zoneName: zone.name, pool};
                    const kind = poolSupply[pool],
                        extraPacks = -after / unitsPerPack(pool),
                        base = zone.supply[kind].base,
                        multiplier = zone.supply[kind].multiplier;
                    // 同一种补给只给第一次断档的区域提建议：前面补上了，后面的缺口跟着变。
                    if (!suggestions.some(row => row.kind === kind))
                        suggestions.push({
                            zoneId: zone.id,
                            zoneName: zone.name,
                            pool,
                            kind,
                            extraPacks,
                            multiplier,
                            suggested: base ? (multiplier ?? 0) + extraPacks / base : null
                        });
                }
                return [pool, {demand: need, knownDemand, supply, before, after, verdict}];
            })
        ) as Record<BalancePool, BalancePoolLine>;
        const rank: BalanceVerdict[] = ['none', 'ok', 'tight', 'unknown', 'short'];
        const verdict = balancePools
            .map(pool => pools[pool].verdict)
            .reduce((worst, next) => (rank.indexOf(next) > rank.indexOf(worst) ? next : worst), 'none' as BalanceVerdict);
        return {
            id: zone.id,
            name: zone.name,
            melee: meleeOf(zone),
            kills: demand.kills,
            uncounted: demand.uncounted,
            enemies: demand.enemies,
            diagnostics: demand.diagnostics,
            pools,
            packs: zonePacks,
            verdict
        };
    });
    for (const pool of balancePools) totals[pool].end = stock[pool];
    const requiredAccuracy = requiredAccuracyAt(demands, analysis.zones, players);
    const rank: BalanceVerdict[] = ['none', 'ok', 'tight', 'unknown', 'short'];
    const verdict = zones
        .map(zone => zone.verdict)
        .reduce((worst, next) => (rank.indexOf(next) > rank.indexOf(worst) ? next : worst), 'none' as BalanceVerdict);
    return {
        tier,
        case: which,
        loadout,
        zones,
        diagnostics: zones.flatMap(zone => zone.diagnostics),
        totals,
        packs: packTotals,
        kills,
        uncounted,
        requiredAccuracy,
        firstShort,
        suggestions,
        verdict,
        notes,
        estimates: analysis.alarms.filter(alarm => !alarm.counted)
    };
}
