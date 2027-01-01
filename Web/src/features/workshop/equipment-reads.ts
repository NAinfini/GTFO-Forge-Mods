import {behaviorDocument} from '../../forge/behavior-library.ts';
import {behaviorDisplayName} from '../../forge/behavior-name.ts';
import {builtinEnemyPresets} from '../../forge/enemy/enemy-defaults.ts';
import {enemyBackMultiplier} from '../../forge/enemy/enemy-presets.ts';
import {equipmentFlowView} from '../../forge/equipment/equipment-authoring.ts';
import {effectiveStats, templateSlots, type EquipmentProject} from '../../forge/equipment/workshop-data.ts';
import {CommandFailure} from '../../forge/lib/page-commands.ts';
import {matcher, page, type Page} from '../../shared/editor/assistant/assistant-lists.ts';
import {loadModelHierarchy, type ModelHierarchyNode} from '../../shared/render/model-attachment/model-hierarchy.ts';
import type {EquipmentCommandEnv} from './commands/equipment-command-context.ts';
import {presetLabel} from './enemy-preset-copy.ts';
import {calculateMelee, meleeCalculationContext} from './melee-calculator.ts';
import {loadVanillaAmmo} from './player-ammo.ts';
import {calculateWeapon} from './weapon-calculator.ts';
import {weaponCalculationContext} from './weapon-context.ts';
import {templateOf} from './weapon-editing.ts';
import {killScenario, weaponKillTable} from './weapon-glance.ts';
import {stageName} from './workshop-flow-stages.tsx';
import {partFor} from './workshop-parts.tsx';
import type {WorkshopState} from './workshop-types.ts';

// 装备工坊里只读、要另取数据的几个读取：伤害计算、部件里的子物体、挂着的行为与原版流程段。

/** The behaviors hung on the item, and the stages of its vanilla flow, each of which holds a behavior that runs after the game's own step. */
export function mountedBehaviors(state: EquipmentProject) {
    const mountOf = (document: string) => state.behaviors?.references.find(row => row.behavior === document)?.id;
    return {
        behaviors: (state.behaviors?.references ?? []).flatMap(row => {
            const document = behaviorDocument(state.behaviors, row.id);
            return document && !document.nativeHook ? [{mount: row.id, name: behaviorDisplayName(document, undefined, state.name)}] : [];
        }),
        flow: equipmentFlowView(state).map(stage => {
            const document = stage.behaviors[0],
                mount = document && mountOf(document.id);
            return mount
                ? {stage: stageName(stage.trigger), mount, addedCards: stage.behaviors.reduce((sum, row) => sum + Math.max(0, row.graph.nodes.length - 1), 0)}
                : {stage: stageName(stage.trigger), unavailable: 'The game does not say which item this step belongs to'};
        })
    };
}

/** The objects inside the part of a slot, with the path and place a command names them by. */
export async function partPieces(env: EquipmentCommandEnv, state: WorkshopState, target: string, query: unknown, at: Page, signal: AbortSignal) {
    const template = templateOf(env.catalog, state),
        slot = template && templateSlots(env.catalog, template).find(row => row.key === target);
    if (!slot) throw new CommandFailure('NOT_FOUND', 'No such slot; equipment_read parts lists them');
    const model = partFor(env.catalog, state.parts[slot.key])?.model;
    if (!model) throw new CommandFailure('INVALID', 'That slot has no part with a model');
    const matches = matcher(query),
        rows: {
            path: string;
            childPath: string[];
            childIndices: number[];
            position: readonly number[];
            rotation: readonly number[];
            scale: readonly number[];
        }[] = [];
    const walk = (nodes: readonly ModelHierarchyNode[]) => {
        for (const node of nodes) {
            if (matches(node.path))
                rows.push({
                    path: node.path,
                    childPath: node.path.split('/'),
                    childIndices: [...node.indices],
                    position: node.pose.localPosition,
                    rotation: node.pose.localEulerAngles,
                    scale: node.pose.localScale,
                    ...(node.enabled ? {} : {hidden: true})
                });
            walk(node.children);
        }
    };
    walk(await loadModelHierarchy(model, signal));
    return {slot: slot.key, ...page(rows, at)};
}

const tidy = (value: unknown) => (typeof value === 'number' ? Math.round(value * 1000) / 1000 : value);
const picked = (row: object, keys: readonly string[]) =>
    Object.fromEntries(keys.flatMap(key => ((row as Record<string, unknown>)[key] == null ? [] : [[key, tidy((row as Record<string, unknown>)[key])]])));
const gunNumbers = [
    'shotDamage',
    'effectiveClipSize',
    'magazineDamage',
    'reloadTime',
    'theoreticalDps',
    'sustainedDps',
    'totalAmmo',
    'totalDamage',
    'falloff',
    'timingReason'
];
/** The damage calculator of the values page for the open weapon beside its original: its own numbers and shots to kill, or everything against one enemy. */
export async function weaponPerformance(
    env: EquipmentCommandEnv,
    state: WorkshopState,
    {enemy, distance = 0, accuracy = 100, ...at}: {enemy?: string; distance?: number; accuracy?: number} & Page,
    signal: AbortSignal
) {
    const {catalog} = env,
        template = templateOf(catalog, state);
    if (!template || !['weapon', 'sentry', 'melee'].includes(template.kind))
        throw new CommandFailure('INVALID', 'Damage is worked out for guns, sentries and melee weapons only');
    const preset = enemy === undefined ? undefined : builtinEnemyPresets.find(row => row.id === enemy);
    if (enemy !== undefined && !preset)
        throw new CommandFailure('NOT_FOUND', 'No such enemy; it takes ' + builtinEnemyPresets.map(row => row.id).join(', '), 'enemy');
    const original = env.original(state),
        ammo = template.kind === 'sentry' ? (await loadVanillaAmmo(signal)).GearClass?.max : undefined;
    const numbers = (project: WorkshopState) => {
        const stats = effectiveStats(template, project.stats),
            scenarios = (['body', 'weakspot'] as const).flatMap(mode => {
                const scenario = preset && killScenario(preset, mode);
                return scenario ? [{mode, scenario: {...scenario, distance, accuracy}}] : [];
            });
        const kill = (row: {kill?: object; killReason?: string}) =>
            row.kill ? picked(row.kill, ['shots', 'reloads', 'ttk']) : {reason: row.killReason ?? 'noDamage'};
        if (template.kind === 'melee') {
            const context = meleeCalculationContext(catalog, template, project);
            const swing = (scenario: (typeof scenarios)[number]['scenario'], back: boolean) => {
                const result = calculateMelee(stats, preset, scenario, {
                    ...context,
                    ...(back && preset ? {backDamageMultiplier: enemyBackMultiplier(preset), sleeping: true} : {})
                });
                if (result.error !== undefined) return {error: result.error};
                return Object.fromEntries(
                    (['light', 'charged'] as const).map(kind => [
                        kind,
                        {...picked(result[kind], ['hitDamage', 'dps', 'targetDps']), ...(preset ? {kill: kill(result[kind])} : {})}
                    ])
                );
            };
            return preset
                ? Object.fromEntries(
                      scenarios.flatMap(row => [
                          [row.mode, swing(row.scenario, false)],
                          [row.mode + 'FromBehindAsleep', swing(row.scenario, true)]
                      ])
                  )
                : swing({mode: 'body', partId: '', distance, accuracy}, false);
        }
        const context = {...weaponCalculationContext(catalog, project, template), ...(ammo === undefined ? {} : {ammoCapacity: ammo})};
        const own = calculateWeapon(stats, undefined, {mode: 'body', partId: '', distance, accuracy}, template.kind, context);
        if (own.error) return {error: own.error};
        return {
            ...picked(own, gunNumbers),
            ...Object.fromEntries(
                scenarios.map(row => {
                    const result = calculateWeapon(stats, preset, row.scenario, template.kind, context);
                    return [
                        row.mode,
                        result.error
                            ? {error: result.error}
                            : {...picked(result, ['falloff', 'expectedShotDamage', 'targetDps', 'targetSustainedDps']), kill: kill(result)}
                    ];
                })
            )
        };
    };
    const compared = {now: numbers(state), original: numbers(original)};
    if (preset) return {enemy: {id: preset.id, name: presetLabel(preset), hp: preset.hp}, distance, accuracy, ...compared};
    const table = weaponKillTable(catalog, template, state, original);
    const rows = table.rows.map(row => ({
        enemy: row.enemyId,
        name: presetLabel(builtinEnemyPresets.find(item => item.id === row.enemyId)!),
        hp: row.hp,
        ...Object.fromEntries(
            Object.entries(row.cells).map(([key, cell]) => [
                key,
                {now: cell.current.shots ?? cell.current.reason, original: cell.vanilla.shots ?? cell.vanilla.reason}
            ])
        )
    }));
    return {...compared, hitsToKill: page(rows, at)};
}
