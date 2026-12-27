import {resolveKill, type KillOutcome, type KillResult} from './weapon-calculator.ts';
import type {CombatScenario, EnemyPreset} from '../../forge/enemy/enemy-presets.ts';
import {meleeAnimationSetOf, type WorkshopCatalog, type WorkshopState, type WorkshopTemplate} from '../../forge/equipment/workshop-data.ts';
import {isRecord, errorMessage} from '../../forge/json.ts';
import {finiteSingle} from '../../forge/map/map-room-point.ts';

/**
 * 近战的出手节奏，全部取自这件近战挥击方式对应的 MeleeAnimationSetDataBlock：
 * - 轻击：挥空动画的 AttackHitTime 出伤害，命中后切到命中动画，它的 ComboEarlyTime 起可以接下一下；
 * - 满蓄力重击：蓄满 MaxDamageChargeTime，松手动画的 AttackHitTime 出伤害，再等蓄力命中动画的 ComboEarlyTime。
 * 从按下起算，不含 HoldToChargeTime 的轻/重判定和输入延迟；重击只算蓄满，不插值半蓄力。
 */
interface MeleeTiming {
    lightFirst: number;
    lightInterval: number;
    chargedFirst: number;
    chargedInterval: number;
}
export interface MeleeCalculationContext {
    timing?: MeleeTiming;
    error?: string;
}
export type MeleeAttack = 'light' | 'charged';
interface MeleeAttackResult extends KillOutcome {
    hitDamage: number;
    dps: number | null;
    targetDps?: number | null;
}
export type MeleeResult = {error: string} | {error?: undefined; timing: MeleeTiming; light: MeleeAttackResult; charged: MeleeAttackResult};

const finite = (value: number) => (Number.isFinite(value) ? value : null);
function seconds(set: Record<string, unknown>, animation: string, field: string): number {
    const row = set[animation],
        value = isRecord(row) ? row[field] : undefined;
    if (!finiteSingle(value) || value < 0) throw Error('meleeTimingUnavailable');
    return value;
}

/** 作者在「近战节奏」里改过的一条动画帧数相对原版的倍数：没改就是 1。 */
function lengthScale(set: Record<string, unknown>, edited: Record<string, unknown> | undefined, animation: string): number {
    const value = edited?.[animation + '.AttackLengthFrameTime'],
        row = set[animation],
        original = isRecord(row) ? row.AttackLengthFrameTime : undefined;
    if (value === undefined) return 1;
    if (!finiteSingle(value) || value < 0 || !finiteSingle(original) || original <= 0) throw Error('meleeTimingUnavailable');
    return value / original;
}

/**
 * 这件近战用的动画组：工程选了挥击方式就用它，否则是模板 MeleeArchetype 自己的那组。作者改过的蓄满力时间直接代入；
 * 轻击 / 重击时长改的是命中后那段动画的长度，按改后与原版的比例拉长或缩短它的收招（ComboEarlyTime）。
 */
export function meleeCalculationContext(
    catalog: WorkshopCatalog,
    template: WorkshopTemplate,
    state: Pick<WorkshopState, 'meleeAnimationSet' | 'nativeTables'>
): MeleeCalculationContext {
    if (template.kind !== 'melee') return {error: 'unsupportedTool'};
    const id = meleeAnimationSetOf(template, state);
    const set = catalog.meleeAnimationSets.find(row => row.persistentID === id);
    if (!isRecord(set)) return {error: 'meleeTimingUnavailable'};
    const edited = state.nativeTables?.MeleeAnimationSet;
    try {
        const lightFirst = seconds(set, 'FPAttackMissRight', 'AttackHitTime'),
            chargeHit = seconds(set, 'FPAttackChargeUpReleaseRight', 'AttackHitTime');
        const charge = edited?.MaxDamageChargeTime ?? set.MaxDamageChargeTime;
        if (!finiteSingle(charge) || charge < 0) throw Error('meleeTimingUnavailable');
        return {
            timing: {
                lightFirst,
                lightInterval: lightFirst + seconds(set, 'FPAttackHitRight', 'ComboEarlyTime') * lengthScale(set, edited, 'FPAttackHitLeft'),
                chargedFirst: charge + chargeHit,
                chargedInterval:
                    charge + chargeHit + seconds(set, 'FPAttackChargeUpHitRight', 'ComboEarlyTime') * lengthScale(set, edited, 'FPAttackChargeUpHitLeft')
            }
        };
    } catch (error) {
        return {error: errorMessage(error)};
    }
}

const statKeys = {
    light: {damage: 'LightAttackDamage', precision: 'LightPrecisionMulti', backstab: 'LightBackstabberMulti', sleeper: 'LightSleeperMulti'},
    charged: {damage: 'ChargedAttackDamage', precision: 'ChargedPrecisionMulti', backstab: 'ChargedBackstabberMulti', sleeper: 'ChargedSleeperMulti'}
} as const;

/**
 * 轻击与满蓄力重击各打一遍同一个场景。命中模型与枪械共用 resolveKill：部位倍率、弱点乘精准倍率、
 * 部位血量与破坏后倍率都一样；背后命中时敌人的背伤倍率再乘这件近战的背刺倍率。
 * 睡眠倍率在背后加成之后作用于首次命中；后续挥击按清醒目标估算。距离不参与（近战没有衰减）。
 */
export function calculateMelee(
    stats: Record<string, unknown>,
    enemy: EnemyPreset | undefined,
    scenario: CombatScenario,
    context: MeleeCalculationContext & {backDamageMultiplier?: number; sleeping?: boolean}
): MeleeResult {
    if (context.error || !context.timing) return {error: context.error ?? 'meleeTimingUnavailable'};
    const timing = context.timing;
    const attack = (kind: MeleeAttack): MeleeAttackResult | null => {
        const keys = statKeys[kind],
            damage = stats[keys.damage],
            precision = stats[keys.precision],
            backstab = stats[keys.backstab],
            sleeper = stats[keys.sleeper];
        if (
            !finiteSingle(damage) ||
            damage < 0 ||
            !finiteSingle(precision) ||
            precision < 0 ||
            !finiteSingle(backstab) ||
            backstab < 0 ||
            (context.sleeping && (!finiteSingle(sleeper) || sleeper < 0))
        )
            return null;
        const first = kind === 'light' ? timing.lightFirst : timing.chargedFirst,
            interval = kind === 'light' ? timing.lightInterval : timing.chargedInterval;
        const base: MeleeAttackResult = {hitDamage: damage, dps: interval > 0 ? finite(damage / interval) : null};
        if (!enemy) return base;
        const report = (hits: number): KillResult => ({shots: hits, reloads: 0, ttk: finite(first + (hits - 1) * interval), resource: 0});
        const back = context.backDamageMultiplier === undefined ? undefined : context.backDamageMultiplier * backstab;
        const input = {enemy, scenario, baseDamage: damage, precision, pellets: 1, backDamageMultiplier: back, timed: interval > 0, report};
        const target = resolveKill({...input, ...(context.sleeping ? {firstHitDamageMultiplier: sleeper as number} : {})});
        const awakeDamage = context.sleeping ? resolveKill(input).expectedShotDamage : target.expectedShotDamage;
        return {...base, ...target, ...(awakeDamage === undefined ? {} : {targetDps: interval > 0 ? finite(awakeDamage / interval) : null})};
    };
    const light = attack('light'),
        charged = attack('charged');
    if (!light || !charged) return {error: 'invalidWeapon'};
    return {timing, light, charged};
}
