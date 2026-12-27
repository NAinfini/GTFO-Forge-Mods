/**
 * 击杀发数表的数据（纯函数，无 DOM）：当前这把武器和它的原版各打一遍全部原版敌人。
 *
 * 只用已有的伤害计算（枪械 `calculateWeapon`、近战 `calculateMelee`）与原版敌人数据 `builtinEnemyPresets`：
 * 距离 0、命中率 100%，身体打非弱点部位、弱点打第一个弱点部位；原版敌人没有弱点时照实标出。
 * 枪械一行两格（身体 / 弱点发数），近战另有背后打睡眠目标的满蓄力重击。
 */
import {builtinEnemyPresets} from '../../forge/enemy/enemy-defaults.ts';
import {enemyBackMultiplier, type CombatScenario, type EnemyPreset} from '../../forge/enemy/enemy-presets.ts';
import {presetName} from './enemy-preset-copy.ts';
import {calculateWeapon} from './weapon-calculator.ts';
import {calculateMelee, meleeCalculationContext, type MeleeAttack} from './melee-calculator.ts';
import {weaponCalculationContext} from './weapon-context.ts';
import type {WorkshopCatalog, WorkshopState, WorkshopTemplate} from './workshop-types.ts';

export interface KillCell {
    shots: number | null;
    reason?: string;
}
type KillColumn = 'body' | 'weakspot' | 'lightBody' | 'lightWeakspot' | 'chargedBody' | 'chargedWeakspot' | 'stealthCharged';
interface KillRow {
    enemyId: string;
    name: {zh: string; en: string};
    hp: number;
    cells: Partial<Record<KillColumn, {current: KillCell; vanilla: KillCell}>>;
}
export interface KillTable {
    columns: KillColumn[];
    rows: KillRow[];
}

/** 击杀发数的场景：0 米、全中，身体打非弱点部位，弱点打第一个弱点部位；没有弱点时是 null。 */
export function killScenario(preset: EnemyPreset, mode: 'body' | 'weakspot'): CombatScenario | null {
    const part =
        preset.parts.find(row => (mode === 'weakspot' ? row.weakspot : !row.weakspot && row.id === 'body')) ??
        (mode === 'body' ? preset.parts.find(row => !row.weakspot) : undefined);
    return part ? {mode, partId: part.id, distance: 0, accuracy: 100} : null;
}
export function killCell(result: {error?: string; kill?: {shots: number}; killReason?: string}): KillCell {
    if (result.error) return {shots: null, reason: result.error};
    if (!result.kill) return {shots: null, reason: result.killReason ?? 'noDamage'};
    return {shots: result.kill.shots};
}
export const noWeakspot: KillCell = {shots: null, reason: 'noWeakspot'};

/** 当前与原版各打一遍全部原版敌人。伤害计算不支持的类型（工具）返回空表。 */
export function weaponKillTable(catalog: WorkshopCatalog, template: WorkshopTemplate, state: WorkshopState, original: WorkshopState): KillTable {
    if (template.kind === 'melee') {
        const contexts = new Map([
            [state, meleeCalculationContext(catalog, template, state)],
            [original, meleeCalculationContext(catalog, template, original)]
        ]);
        const melee = (project: WorkshopState, preset: EnemyPreset, mode: 'body' | 'weakspot', attack: MeleeAttack, stealth = false): KillCell => {
            const aimed = stealth && !preset.parts.some(part => part.weakspot) ? 'body' : mode;
            const scenario = killScenario(preset, aimed),
                context = {...contexts.get(project)!, ...(stealth ? {backDamageMultiplier: enemyBackMultiplier(preset), sleeping: true} : {})},
                stats = project.stats;
            if (!scenario) return noWeakspot;
            const result = calculateMelee(stats, preset, scenario, context);
            return result.error !== undefined ? {shots: null, reason: result.error} : killCell(result[attack]);
        };
        const columns: {key: KillColumn; mode: 'body' | 'weakspot'; attack: MeleeAttack; stealth?: boolean}[] = [
            {key: 'lightBody', mode: 'body', attack: 'light'},
            {key: 'lightWeakspot', mode: 'weakspot', attack: 'light'},
            {key: 'chargedBody', mode: 'body', attack: 'charged'},
            {key: 'chargedWeakspot', mode: 'weakspot', attack: 'charged'},
            {key: 'stealthCharged', mode: 'weakspot', attack: 'charged', stealth: true}
        ];
        return {
            columns: columns.map(column => column.key),
            rows: builtinEnemyPresets.map(preset => ({
                enemyId: preset.id,
                name: presetName(preset),
                hp: preset.hp,
                cells: Object.fromEntries(
                    columns.map(column => [
                        column.key,
                        {
                            current: melee(state, preset, column.mode, column.attack, column.stealth),
                            vanilla: melee(original, preset, column.mode, column.attack, column.stealth)
                        }
                    ])
                )
            }))
        };
    }
    if (template.kind !== 'weapon' && template.kind !== 'sentry') return {columns: [], rows: []};
    const context = weaponCalculationContext(catalog, state, template),
        vanillaContext = weaponCalculationContext(catalog, original, template);
    const gun = (stats: WorkshopState['stats'], preset: EnemyPreset, mode: 'body' | 'weakspot', calculation: typeof context): KillCell => {
        const scenario = killScenario(preset, mode);
        if (!scenario) return noWeakspot;
        return killCell(calculateWeapon(stats, preset, scenario, template.kind, calculation));
    };
    return {
        columns: ['body', 'weakspot'],
        rows: builtinEnemyPresets.map(preset => ({
            enemyId: preset.id,
            name: presetName(preset),
            hp: preset.hp,
            cells: Object.fromEntries(
                (['body', 'weakspot'] as const).map(mode => [
                    mode,
                    {current: gun(state.stats, preset, mode, context), vanilla: gun(original.stats, preset, mode, vanillaContext)}
                ])
            )
        }))
    };
}
