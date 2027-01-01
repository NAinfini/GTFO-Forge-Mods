// 平衡辅助的作者假设：只是分析条件，不进游戏、不进编译，也不进作者签名（`rundownAuthoringSignature`）。
// 比例都是 0–1；每种敌人的 hitShares 合计为 1。区域删掉后残留的近战覆盖键不算错。
import {builtinEnemyPresets, builtinEnemyNativeIds} from '../enemy/enemy-defaults.ts';
import type {EnemyPreset} from '../enemy/enemy-presets.ts';
import {weakspotHitPreset} from '../combat/weakspot-assumption.ts';
import {deepCopyForgeJson, isFiniteNumber, isRecord} from '../json.ts';
type BalanceHitShares = Record<string, Record<string, number>>;
const nativeModels: Record<string, EnemyPreset> = Object.fromEntries(
    builtinEnemyPresets.map(preset => ['type:' + builtinEnemyNativeIds[preset.id]![0], preset])
);
for (const [id, preset] of [
    [24, 'striker'],
    [26, 'shooter'],
    [28, 'giant']
] as const)
    nativeModels['type:' + id] = builtinEnemyPresets.find(row => row.id === preset)!;
/** 单向迁移旧的弱点假设，按敌人工坊原有的部位权重展开；这些权重是作者估计，不是实测命中面积。 */
export function defaultPartShares(preset: EnemyPreset, weakspotShare = 0.3): Record<string, number> {
    return Object.fromEntries(weakspotHitPreset(preset, weakspotShare).parts.map(part => [part.id, part.weight]));
}
export interface MapBalanceAssumptions {
    /** 子弹打中敌人的比例。 */
    accuracy: number;
    /** 每种敌人打中的子弹分别落在哪个部位；键沿用地图的敌人身份。 */
    hitShares: BalanceHitShares;
    /** 交战距离（米），决定伤害衰减。 */
    distance: number;
    players: number;
    /** 用近战或潜行解决、不花子弹的击杀比例。 */
    meleeShare: number;
    /** 交给哨戒枪的击杀比例，花工具弹药。 */
    sentryShare: number;
    /** 开枪击杀里用副武器（特殊弹药）的比例。 */
    specialShare: number;
    zoneMeleeShare: Record<string, number>;
}
const defaultBalanceAssumptions: Readonly<MapBalanceAssumptions> = Object.freeze({
    accuracy: 0.75,
    hitShares: Object.fromEntries(Object.entries(nativeModels).map(([key, preset]) => [key, defaultPartShares(preset)])),
    distance: 10,
    players: 4,
    meleeShare: 0.3,
    sentryShare: 0.1,
    specialShare: 0.25,
    zoneMeleeShare: {}
});
const assumptionKeys = ['accuracy', 'hitShares', 'distance', 'players', 'meleeShare', 'sentryShare', 'specialShare', 'zoneMeleeShare'];
const share = (value: unknown): value is number => isFiniteNumber(value) && value >= 0 && value <= 1;

/** 读入工程里的假设；缺的键补默认值，写坏的值不猜，交给校验报。 */
export function balanceAssumptions(value: unknown, models: Record<string, EnemyPreset> = {}): MapBalanceAssumptions {
    const source = isRecord(value) ? value : {},
        defaults = defaultBalanceAssumptions;
    const pick = <K extends keyof MapBalanceAssumptions>(key: K, valid: (v: unknown) => boolean): MapBalanceAssumptions[K] =>
        valid(source[key]) ? (source[key] as MapBalanceAssumptions[K]) : deepCopyForgeJson(defaults[key]);
    const zones = isRecord(source.zoneMeleeShare)
        ? Object.fromEntries(Object.entries(source.zoneMeleeShare).filter((entry): entry is [string, number] => share(entry[1])))
        : {};
    if (source.hitShares !== undefined && hitShareIssues(source.hitShares).length) throw Error('Invalid body-part hit shares');
    const hitShares = deepCopyForgeJson((source.hitShares ?? {}) as BalanceHitShares);
    for (const [key, preset] of Object.entries({...nativeModels, ...models})) {
        const parts = hitShares[key] ?? defaultPartShares(preset);
        if (Object.keys(parts).length !== preset.parts.length || preset.parts.some(part => !Object.hasOwn(parts, part.id)))
            throw Error('Hit shares do not match enemy parts');
        hitShares[key] = parts;
    }
    return {
        accuracy: pick('accuracy', share),
        hitShares,
        distance: pick('distance', v => isFiniteNumber(v) && v >= 0 && v <= 1000),
        players: pick('players', v => Number.isInteger(v) && Number(v) >= 1 && Number(v) <= 4),
        meleeShare: pick('meleeShare', share),
        sentryShare: pick('sentryShare', share),
        specialShare: pick('specialShare', share),
        zoneMeleeShare: zones
    };
}

function hitShareIssues(value: unknown): string[] {
    if (!isRecord(value)) return ['balance.hitShares'];
    return Object.entries(value).flatMap(([enemy, parts]) =>
        !isRecord(parts) ||
        !Object.keys(parts).length ||
        Object.values(parts).some(v => !share(v)) ||
        Math.abs(Object.values(parts).reduce<number>((sum, v) => sum + Number(v), 0) - 1) > 1e-9
            ? ['balance.hitShares.' + enemy]
            : []
    );
}
/** 编辑一项，按其余当前比例分配剩余份额；其余均为零时平均分配。界面明确说明此规则。 */
export function changePartShare(parts: Record<string, number>, id: string, value: number): Record<string, number> {
    if (!share(value) || !Object.hasOwn(parts, id)) throw Error('Invalid body-part hit share');
    const others = Object.keys(parts)
            .filter(key => key !== id)
            .sort((a, b) => parts[a]! - parts[b]!),
        total = others.reduce((sum, key) => sum + parts[key]!, 0);
    if (!others.length && value !== 1) throw Error('A single body part must receive all hits');
    const next = {...parts, [id]: value};
    let remaining = 1 - value;
    others.forEach((key, index) => {
        next[key] = index === others.length - 1 ? remaining : (1 - value) * (total ? parts[key]! / total : 1 / others.length);
        remaining -= next[key]!;
    });
    return next;
}

/** 工程校验：返回写坏的字段路径。 */
export function balanceSettingsIssues(value: unknown): string[] {
    if (!isRecord(value)) return ['balance'];
    const errors = Object.keys(value)
        .filter(key => !assumptionKeys.includes(key))
        .map(key => 'balance.' + key);
    if (value.hitShares !== undefined) {
        const hitShareErrors = hitShareIssues(value.hitShares);
        errors.push(...hitShareErrors);
        if (!hitShareErrors.length)
            try {
                balanceAssumptions(value);
            } catch {
                errors.push('balance.hitShares');
            }
    }
    for (const key of ['accuracy', 'meleeShare', 'sentryShare', 'specialShare'])
        if (value[key] !== undefined && !share(value[key])) errors.push('balance.' + key);
    if (value.distance !== undefined && !(isFiniteNumber(value.distance) && value.distance >= 0 && value.distance <= 1000)) errors.push('balance.distance');
    if (value.players !== undefined && !(Number.isInteger(value.players) && Number(value.players) >= 1 && Number(value.players) <= 4))
        errors.push('balance.players');
    if (value.zoneMeleeShare !== undefined) {
        if (!isRecord(value.zoneMeleeShare)) errors.push('balance.zoneMeleeShare');
        else for (const [zone, row] of Object.entries(value.zoneMeleeShare)) if (!share(row)) errors.push('balance.zoneMeleeShare.' + zone);
    }
    return errors;
}
