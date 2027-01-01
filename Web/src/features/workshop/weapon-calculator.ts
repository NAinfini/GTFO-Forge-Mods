import {nativeDamageCode, nativeDamageValue} from '../../forge/combat/native-damage.ts';
import {reloadSequenceTimes, weaponTimeline} from './weapon-timing.ts';
import type {WeaponCalculationContext} from './weapon-context.ts';
import {validateEnemyPreset, type EnemyPreset, type CombatScenario, type EnemyPart} from '../../forge/enemy/enemy-presets.ts';
import {isRecord} from '../../forge/json.ts';
import {finiteSingle} from '../../forge/map/map-room-point.ts';
export interface KillResult {
    shots: number;
    reloads: number;
    ttk: number | null;
    resource: number;
}
export interface CalculatorResult {
    effectiveClipSize?: number;
    reloadFillTime?: number;
    reloadTime?: number;
    reserveAmmo?: number | null;
    reserveDamage?: number | null;
    totalAmmo?: number | null;
    totalDamage?: number | null;
    timingNote?: string;
    error?: string;
    timingReason?: string;
    shotDamage?: number;
    magazineDamage?: number;
    theoreticalDps?: number | null;
    sustainedDps?: number | null;
    targetDps?: number | null;
    targetSustainedDps?: number | null;
    expectedShotDamage?: number;
    falloff?: number;
    kill?: KillResult;
    range?: {min: KillResult; max: KillResult};
    samples?: number;
    killReason?: string;
}
const finite = (v: number) => (Number.isFinite(v) ? v : null);
/** Native magazine rounding, shared by the calculation core and its authoring context adapter. */
export const gameClipSize = (base: number, multiplier: number) => Math.ceil(Math.round(base * multiplier * 1e6) / 1e6);
interface WeaponStats {
    Damage: number;
    PrecisionDamageMulti: number;
    'DamageFalloff.x': number;
    'DamageFalloff.y': number;
    DefaultClipSize: number;
    DefaultReloadTime: number;
    CostOfBullet: number;
    ShotDelay: number;
    SpecialChargetupTime: number;
    SpecialCooldownTime: number;
    Shotgun: boolean;
    ShotgunBulletCount: number;
    FireMode: string;
    BurstShotCount: number;
    BurstDelay: number;
}
function weaponStats(value: unknown, kind = 'weapon'): WeaponStats | null {
    if (!isRecord(value)) return null;
    const damage = value.Damage,
        precision = value.PrecisionDamageMulti,
        falloffStart = value['DamageFalloff.x'],
        falloffEnd = value['DamageFalloff.y'];
    const clip = value.DefaultClipSize,
        reload = value.DefaultReloadTime,
        cost = value.CostOfBullet,
        delay = value.ShotDelay;
    const charge = value.SpecialChargetupTime,
        cooldown = value.SpecialCooldownTime;
    if (
        !finiteSingle(damage) ||
        damage < 0 ||
        !finiteSingle(precision) ||
        precision < 0 ||
        !finiteSingle(falloffStart) ||
        falloffStart < 0 ||
        !finiteSingle(falloffEnd) ||
        falloffEnd < 0 ||
        !finiteSingle(clip) ||
        !Number.isInteger(clip) ||
        clip < 0 ||
        clip > 2147483647 ||
        !finiteSingle(reload) ||
        reload < 0 ||
        !finiteSingle(cost) ||
        cost < 0 ||
        !finiteSingle(delay) ||
        delay < 0 ||
        !finiteSingle(charge) ||
        charge < 0 ||
        !finiteSingle(cooldown) ||
        cooldown < 0 ||
        typeof value.Shotgun !== 'boolean'
    )
        return null;
    const pellets = value.ShotgunBulletCount;
    if (
        (value.Shotgun || kind === 'sentry') &&
        (!finiteSingle(pellets) || !Number.isInteger(pellets) || pellets < (value.Shotgun ? 1 : 0) || pellets > 2147483647)
    )
        return null;
    const fireMode = typeof value.FireMode === 'string' ? value.FireMode : '';
    const burstCount = value.BurstShotCount,
        burstDelay = value.BurstDelay;
    if (kind !== 'sentry' && !['Semi', 'Burst', 'Auto', 'SemiBurst'].includes(fireMode)) return null;
    const bursts = fireMode === 'Burst' || fireMode === 'SemiBurst';
    if (bursts && (!finiteSingle(burstCount) || !Number.isInteger(burstCount) || burstCount < 1 || burstCount > 2147483647)) return null;
    if (fireMode === 'Burst' && (!finiteSingle(burstDelay) || burstDelay < 0)) return null;
    return {
        Damage: damage,
        PrecisionDamageMulti: precision,
        'DamageFalloff.x': falloffStart,
        'DamageFalloff.y': falloffEnd,
        DefaultClipSize: clip,
        DefaultReloadTime: reload,
        CostOfBullet: cost,
        ShotDelay: delay,
        SpecialChargetupTime: charge,
        SpecialCooldownTime: cooldown,
        Shotgun: value.Shotgun,
        ShotgunBulletCount: (value.Shotgun || kind === 'sentry') && typeof pellets === 'number' ? pellets : 1,
        FireMode: fireMode,
        BurstShotCount: bursts && typeof burstCount === 'number' ? burstCount : 0,
        BurstDelay: fireMode === 'Burst' && typeof burstDelay === 'number' ? burstDelay : 0
    };
}
// Keep a small, stable comparison set; include exact falloff boundaries and
// the user's distance instead of rounding away a shots-to-kill breakpoint.
export function calculateDistanceComparison(
    input: unknown,
    enemy: EnemyPreset | undefined,
    scenario: CombatScenario,
    kind = 'weapon',
    context?: WeaponCalculationContext & {fps?: number; backDamageMultiplier?: number}
): Array<{distance: number; result: CalculatorResult}> {
    const stats = weaponStats(input, kind);
    const distances = [0, 10, 20, 30, 40, 50, scenario.distance, ...(stats ? [stats['DamageFalloff.x'], stats['DamageFalloff.y']] : [])];
    return [...new Set(distances.filter((distance): distance is number => finiteSingle(distance) && distance >= 0))]
        .sort((a, b) => a - b)
        .map(distance => ({distance, result: calculateWeapon(input, enemy, {...scenario, distance}, kind, context)}));
}
function damageFalloff(distance: number, start: number, end: number): number {
    if (distance <= start) return 1;
    if (start === end) return 0.1;
    return Math.max(0.1, 1 - (distance - start) / (end - start));
}
export function calculateWeapon(
    input: unknown,
    enemy: EnemyPreset | undefined,
    scenario: CombatScenario,
    kind = 'weapon',
    context?: WeaponCalculationContext & {fps?: number; backDamageMultiplier?: number}
): CalculatorResult {
    if (!['weapon', 'sentry'].includes(kind)) return {error: 'unsupportedTool'};
    const stats = weaponStats(input, kind);
    if (!stats) return {error: 'invalidWeapon'};
    if (context?.error) return {error: context.error};
    const clipMultiplier = context?.clipMultiplier ?? 1,
        reloadMultiplier = context?.reloadMultiplier ?? 1,
        fps = context?.fps === undefined ? 144 : context.fps;
    if (
        !finiteSingle(clipMultiplier) ||
        clipMultiplier < 0 ||
        !finiteSingle(reloadMultiplier) ||
        reloadMultiplier < 0 ||
        !Number.isFinite(fps) ||
        fps < 1 ||
        fps > 1000 ||
        (context?.ammoCapacity !== undefined && (!finiteSingle(context.ammoCapacity) || context.ammoCapacity < 0))
    )
        return {error: 'invalidCalculationContext'};
    const classAmmoCostFactor = kind === 'sentry' ? context?.classAmmoCostFactor : 1;
    if (!finiteSingle(classAmmoCostFactor) || classAmmoCostFactor < 0) return {error: 'invalidCalculationContext'};
    // Native sentry Archetype.CostOfBullet is per projectile; Item.ClassAmmoCostFactor
    // converts it to the player's tool pool. Handheld shotguns already price a whole shot.
    // No tagged-target discount is assumed here.
    const shotResourceCost = stats.CostOfBullet * (kind === 'sentry' ? Math.max(1, stats.ShotgunBulletCount) * classAmmoCostFactor : 1);
    if (!finiteSingle(shotResourceCost)) return {error: 'numericLimit'};
    const clip = gameClipSize(stats.DefaultClipSize, clipMultiplier),
        delay = Math.max(stats.ShotDelay, 1 / fps),
        pellets = stats.Shotgun ? stats.ShotgunBulletCount : 1,
        shotDamage = stats.Damage * pellets;
    if (!Number.isSafeInteger(clip) || clip > 2147483647) return {error: 'numericLimit'};
    let reload: {fill: number; full: number};
    try {
        reload = reloadSequenceTimes(stats.DefaultReloadTime * reloadMultiplier, context?.reloadSequence);
    } catch {
        return {error: 'invalidReloadSequence'};
    }
    const burstCount = stats.FireMode === 'Burst' || stats.FireMode === 'SemiBurst' ? stats.BurstShotCount : 0,
        burstDelay = stats.FireMode === 'Burst' ? stats.BurstDelay : 0;
    const timingReason = kind === 'sentry' ? 'sentryTiming' : clip === 0 ? 'zeroClip' : undefined;
    const timing = weaponTimeline(clip, delay, reload.full, stats.FireMode, stats.SpecialChargetupTime, stats.SpecialCooldownTime, burstCount, burstDelay);
    const reserveAmmo = context?.ammoCapacity !== undefined && shotResourceCost > 0 ? finite(Math.floor(context.ammoCapacity / shotResourceCost)) : null;
    const totalAmmo = reserveAmmo === null ? null : reserveAmmo + (kind === 'sentry' ? 0 : clip);
    if (
        (context?.ammoCapacity !== undefined && shotResourceCost > 0 && (!Number.isSafeInteger(reserveAmmo) || !Number.isSafeInteger(totalAmmo))) ||
        (!timingReason && (!Number.isFinite(timing.cycle) || !Number.isFinite(timing.interval)))
    )
        return {error: 'numericLimit'};
    const result: CalculatorResult = {
        shotDamage,
        magazineDamage: shotDamage * clip,
        timingReason,
        timingNote: stats.FireMode === 'Auto' && stats.SpecialCooldownTime > 0 ? 'autoCooldownIgnored' : undefined,
        theoreticalDps: timingReason ? null : finite(shotDamage / timing.interval),
        sustainedDps: timingReason ? null : finite((shotDamage * clip) / timing.cycle),
        effectiveClipSize: clip,
        reloadFillTime: reload.fill,
        reloadTime: reload.full,
        reserveAmmo,
        reserveDamage: reserveAmmo === null ? null : finite(reserveAmmo * shotDamage),
        totalAmmo,
        totalDamage: totalAmmo === null ? null : finite(totalAmmo * shotDamage)
    };
    if (!Number.isFinite(result.magazineDamage)) return {error: 'numericLimit'};
    if (!enemy) return result;
    const falloff = damageFalloff(scenario.distance, stats['DamageFalloff.x'], stats['DamageFalloff.y']);
    const report = (shots: number): KillResult => {
        const time = timing.shot(shots);
        return {shots, reloads: time.reloads, ttk: timingReason ? null : finite(time.ttk), resource: shots * shotResourceCost};
    };
    const target = resolveKill({
        enemy,
        scenario,
        quantizeProjectile: true,
        baseDamage: stats.Damage * falloff,
        precision: stats.PrecisionDamageMulti,
        pellets,
        backDamageMultiplier: context?.backDamageMultiplier,
        blocked: clip === 0 ? 'zeroClip' : undefined,
        timed: !timingReason,
        report
    });
    if (target.expectedShotDamage === undefined) return {...result, ...target};
    return {
        ...result,
        falloff,
        ...target,
        targetDps: timingReason ? null : finite(target.expectedShotDamage / timing.interval),
        targetSustainedDps: timingReason ? null : finite((target.expectedShotDamage * clip) / timing.cycle)
    };
}

export interface KillInput {
    enemy: EnemyPreset;
    scenario: CombatScenario;
    /** One projectile's (or one swing's) damage before part, weakspot and back modifiers. */
    baseDamage: number;
    precision: number;
    pellets: number;
    backDamageMultiplier?: number;
    /** Applied after part and back modifiers to the first landed hit only. */
    firstHitDamageMultiplier?: number;
    /** Native bullet packet damage uses UFloat16; melee keeps its existing swing path. */
    quantizeProjectile?: boolean;
    /** A weapon-specific reason that stops the kill after the expected damage is known. */
    blocked?: string;
    /** False when the attack has no usable timeline: kills still count shots but carry no TTK. */
    timed: boolean;
    report: (shots: number) => KillResult;
}
export interface KillOutcome {
    expectedShotDamage?: number;
    kill?: KillResult;
    range?: {min: KillResult; max: KillResult};
    samples?: number;
    killReason?: string;
}

/** Shots to kill one enemy preset. Guns and melee swings share this one hit model. */
export function resolveKill(input: KillInput): KillOutcome {
    const {enemy, scenario, baseDamage, precision, pellets, timed, report} = input;
    try {
        validateEnemyPreset(enemy);
    } catch {
        return {killReason: 'invalidPreset'};
    }
    if (
        !finiteSingle(scenario.distance) ||
        scenario.distance < 0 ||
        !finiteSingle(scenario.accuracy) ||
        scenario.accuracy < 0 ||
        scenario.accuracy > 100 ||
        !['body', 'weakspot', 'custom'].includes(scenario.mode)
    )
        return {killReason: 'invalidScenario'};
    let parts = enemy.parts.filter(p => scenario.mode === 'custom' || (p.id === scenario.partId && (scenario.mode === 'weakspot' ? p.weakspot : !p.weakspot)));
    if (!parts.length) return {killReason: 'selectPart'};
    const weight = scenario.mode === 'custom' ? parts.reduce((sum, p) => sum + p.weight, 0) : 1;
    if (weight <= 0) return {killReason: 'zeroWeight'};
    const backDamageMultiplier = input.backDamageMultiplier === undefined ? 1 : input.backDamageMultiplier;
    if (!finiteSingle(backDamageMultiplier) || backDamageMultiplier < 0) return {killReason: 'invalidScenario'};
    const firstHitDamageMultiplier = input.firstHitDamageMultiplier === undefined ? 1 : input.firstHitDamageMultiplier;
    if (!finiteSingle(firstHitDamageMultiplier) || firstHitDamageMultiplier < 0) return {killReason: 'invalidScenario'};
    // Packet encoding is known; the native receiver's float accumulation is not. Keep the existing
    // decoded-number simulation as an estimate rather than replacing it with an invented integer health pool.
    const decodedDamage = (damage: number) => (input.quantizeProjectile ? nativeDamageValue(nativeDamageCode(damage, enemy.hp), enemy.hp) : damage);
    const rawPartDamage = (part: EnemyPart, broken = false) =>
        broken
            ? Math.min(baseDamage * (part.destroyedMultiplier ?? 1), part.destroyedMaxDamage ?? Infinity) * backDamageMultiplier
            : Math.min(baseDamage * (part.weakspot ? Math.max(1, part.multiplier * precision) : part.multiplier), part.maxDamage ?? Infinity) *
              backDamageMultiplier;
    const partDamage = (part: EnemyPart, broken = false, first = false) => decodedDamage(rawPartDamage(part, broken) * (first ? firstHitDamageMultiplier : 1));
    interface DamageOutcome {
        part?: EnemyPart;
        probability: number;
        damage: number;
    }
    const outcomes: DamageOutcome[] = parts
        .map(part => ({part, probability: (scenario.accuracy / 100) * (scenario.mode === 'custom' ? part.weight / weight : 1), damage: partDamage(part)}))
        .filter(outcome => outcome.probability > 0);
    if (scenario.accuracy < 100) outcomes.push({probability: 1 - scenario.accuracy / 100, damage: 0});
    const awakeShotDamage = outcomes.reduce((sum, o) => sum + o.probability * o.damage, 0) * pellets;
    const expectedShotDamage =
        outcomes.reduce((sum, outcome) => sum + outcome.probability * (outcome.part ? partDamage(outcome.part, false, true) : 0), 0) * pellets;
    if (!Number.isFinite(expectedShotDamage)) return {killReason: 'numericLimit'};
    if (awakeShotDamage === 0) return {expectedShotDamage, killReason: 'noDamage'};
    if (input.blocked) return {expectedShotDamage, killReason: input.blocked};
    const firstOutcome = outcomes[0];
    if (!firstOutcome) return {expectedShotDamage, killReason: 'noDamage'};
    const deterministic = outcomes.every(outcome => outcome.damage === firstOutcome.damage) && !outcomes.some(outcome => outcome.part?.hp !== undefined);
    if (deterministic) {
        const firstDamage = partDamage(firstOutcome.part!, false, true) * pellets;
        const shots =
            firstHitDamageMultiplier === 1
                ? Math.ceil(enemy.hp / (firstOutcome.damage * pellets))
                : 1 + Math.ceil(Math.max(0, enemy.hp - firstDamage) / (firstOutcome.damage * pellets));
        if (!Number.isSafeInteger(shots) || shots < 1) return {expectedShotDamage, killReason: 'numericLimit'};
        const kill = report(shots);
        if (!Number.isFinite(kill.resource) || (timed && kill.ttk === null)) return {expectedShotDamage, killReason: 'numericLimit'};
        return {expectedShotDamage, kill};
    }
    // Fixed-seed independent projectile trials. Never report a completed-trials
    // average after truncation: that would systematically omit the slow kills.
    const stochastic = scenario.accuracy < 100 || (scenario.mode === 'custom' && outcomes.length > 1);
    const samples = stochastic ? 256 : 1,
        maxEvents = 1000000;
    let seed = 0x9e3779b9,
        events = 0,
        totalShots = 0,
        totalReloads = 0,
        totalTime = 0,
        totalResource = 0,
        min = Infinity,
        max = 0;
    function random() {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
    }
    for (let trial = 0; trial < samples; trial++) {
        let hp = enemy.hp,
            shots = 0,
            firstHitPending = firstHitDamageMultiplier !== 1;
        const remaining = new Map(enemy.parts.map(part => [part.id, part.hp ?? Infinity]));
        while (hp > 0) {
            // Host-style immediate breaks. Aim changes between shots, never between
            // pellets of the same shot. Custom distributions keep their original areas.
            const firstPart = parts[0];
            if (!firstPart) return {expectedShotDamage, killReason: 'selectPart'};
            const aimed =
                scenario.mode === 'weakspot' && (remaining.get(firstPart.id) ?? Infinity) <= 0
                    ? (enemy.parts.find(part => part.weakspot && (remaining.get(part.id) ?? Infinity) > 0) ?? firstPart)
                    : firstPart;
            const possible =
                scenario.mode === 'custom'
                    ? outcomes.some(outcome => outcome.part && partDamage(outcome.part, (remaining.get(outcome.part.id) ?? Infinity) <= 0) > 0)
                    : partDamage(aimed, (remaining.get(aimed.id) ?? Infinity) <= 0) > 0;
            if (!possible) return {expectedShotDamage, killReason: 'noDamage'};
            shots++;
            for (let p = 0; p < pellets && hp > 0; p++) {
                if (++events > maxEvents) return {expectedShotDamage, killReason: 'simulationLimit'};
                const r = random();
                let cumulative = 0;
                for (const outcome of outcomes) {
                    cumulative += outcome.probability;
                    if (r < cumulative) {
                        const part = scenario.mode === 'weakspot' && outcome.part ? aimed : outcome.part;
                        if (part) {
                            const left = remaining.get(part.id) ?? Infinity,
                                damage = partDamage(part, left <= 0, firstHitPending);
                            hp -= damage;
                            if (left > 0) remaining.set(part.id, left - damage);
                            firstHitPending = false;
                        }
                        break;
                    }
                }
            }
        }
        const row = report(shots);
        if (timed && row.ttk === null) return {expectedShotDamage, killReason: 'numericLimit'};
        totalShots += shots;
        totalReloads += row.reloads;
        totalTime += row.ttk || 0;
        totalResource += row.resource;
        min = Math.min(min, shots);
        max = Math.max(max, shots);
    }
    if (!Number.isFinite(totalResource) || !Number.isFinite(totalTime)) return {expectedShotDamage, killReason: 'numericLimit'};
    return {
        expectedShotDamage,
        ...(stochastic ? {samples, range: {min: report(min), max: report(max)}} : {}),
        kill: {shots: totalShots / samples, reloads: totalReloads / samples, ttk: timed ? finite(totalTime / samples) : null, resource: totalResource / samples}
    };
}
