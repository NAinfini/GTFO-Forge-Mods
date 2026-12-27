import * as React from 'react';
import {builtinEnemyPresets} from '../../forge/enemy/enemy-defaults.ts';
import {combatScenarioKey, enemySelectionKey, readCombatScenario} from '../../shared/storage/enemy-documents.ts';
import {openLibraryDocuments} from '../../shared/storage/document-library.ts';
import {validateEnemyPreset, type CombatScenario, type EnemyPreset} from '../../forge/enemy/enemy-presets.ts';
import type {WeaponCalculationContext} from './weapon-context.ts';
import {onWorkshopSaved} from '../../shared/lib/workshop-change.ts';
import {isRecord} from '../../forge/json.ts';

/**
 * 工坊里「打谁、打哪、多远、命中率多少」的唯一一份。
 *
 * 数值表现与视口读数读的是同一个场景：两边的数字才能互相解释。场景、选中的敌人与自定义命中权重都只是这台浏览器的
 * 界面状态（localStorage），不进作品。命中权重只在这里：装备计算器不读敌人作品里的部位权重。
 */
interface WeaponScenarioState {
    scenario: CombatScenario;
    /** 敌人库里的键：内建是 `builtin:<id>`，自建是文档 id。 */
    enemyKey: string;
    /** 敌人本身（部位权重原样）。 */
    enemy: EnemyPreset | undefined;
    error?: string;
}

/** 每个敌人一张「部位 id → 命中权重」表；没写的部位权重是 1。 */
export type HitWeights = Readonly<Record<string, Readonly<Record<string, number>>>>;
const HIT_WEIGHTS_KEY = 'forge.workshop.hitWeights';
export const DEFAULT_HIT_WEIGHT = 1;

const builtinKey = (preset: EnemyPreset) => 'builtin:' + preset.id;
const readEnemyKey = () => {
    try {
        return localStorage.getItem(enemySelectionKey) ?? '';
    } catch {
        return '';
    }
};
const builtinFor = (key: string) => builtinEnemyPresets.find(preset => builtinKey(preset) === key);
function readHitWeights(): HitWeights {
    try {
        const value: unknown = JSON.parse(localStorage.getItem(HIT_WEIGHTS_KEY) ?? '{}');
        if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
        return Object.fromEntries(
            Object.entries(value).flatMap(([enemy, table]) =>
                isRecord(table)
                    ? [
                          [
                              enemy,
                              Object.fromEntries(
                                  Object.entries(table).filter(
                                      (entry): entry is [string, number] => typeof entry[1] === 'number' && Number.isFinite(entry[1]) && entry[1] >= 0
                                  )
                              )
                          ]
                      ]
                    : []
            )
        );
    } catch {
        return {};
    }
}

function initial(): WeaponScenarioState {
    const enemyKey = readEnemyKey() || builtinKey(builtinEnemyPresets[0]);
    return {scenario: readCombatScenario(), enemyKey, enemy: builtinFor(enemyKey)};
}

/** 自定义命中分布时的敌人：每个部位的权重换成作者在计算器里填的（没填是 1）；其余分布不看权重。 */
export function weightedEnemy(enemy: EnemyPreset, weights: Readonly<Record<string, number>> | undefined): EnemyPreset {
    return {...enemy, parts: enemy.parts.map(part => ({...part, weight: weights?.[part.id] ?? DEFAULT_HIT_WEIGHT}))};
}

/** Called once by the editor, above the readout and the performance tab. A saved custom enemy is
 *  resolved before any target result is shown. The ammo override belongs to the capacity it was typed against:
 *  once the weapon's own capacity changes, the override no longer applies. */
export function useWeaponScenario() {
    const [state, setState] = React.useState(initial);
    const [fps, setFps] = React.useState(144);
    const [hitWeights, setHitWeightsState] = React.useState<HitWeights>(readHitWeights);
    const [ammoOverride, setAmmoOverride] = React.useState<{base: number | undefined; value: number | undefined}>();
    const {enemyKey} = state;
    React.useEffect(() => {
        if (builtinFor(enemyKey)) return;
        let disposed = false,
            request = 0;
        const refresh = () => {
            const current = ++request;
            setState(state => (state.enemyKey === enemyKey ? {...state, enemy: undefined, error: undefined} : state));
            void (async () => {
                const store = await openLibraryDocuments('enemy-preset');
                try {
                    const value = await store.get(enemyKey);
                    if (!value) throw Error('invalidPreset');
                    return validateEnemyPreset(value);
                } finally {
                    store.close();
                }
            })().then(
                loaded => {
                    if (!disposed && current === request)
                        setState(state => (state.enemyKey === enemyKey ? {...state, enemy: loaded, error: undefined} : state));
                },
                () => {
                    if (!disposed && current === request)
                        setState(state => (state.enemyKey === enemyKey ? {...state, enemy: undefined, error: 'invalidPreset'} : state));
                }
            );
        };
        refresh();
        const off = onWorkshopSaved(refresh);
        return () => {
            disposed = true;
            request++;
            off();
        };
    }, [enemyKey]);
    function setScenario(scenario: CombatScenario) {
        setState(current => ({...current, scenario}));
        try {
            localStorage.setItem(combatScenarioKey, JSON.stringify(scenario));
        } catch {
            /* Session remains usable when storage is full. */
        }
    }
    function setEnemy(enemyKey: string, enemy: EnemyPreset) {
        setState(current => ({...current, enemyKey, enemy, error: undefined}));
        try {
            localStorage.setItem(enemySelectionKey, enemyKey);
        } catch {
            /* Session only. */
        }
    }
    /** 改一个部位的命中权重；填回 1 就去掉这一项。 */
    function setHitWeight(partId: string, weight: number) {
        setHitWeightsState(current => {
            const table = {...current[enemyKey]};
            if (weight === DEFAULT_HIT_WEIGHT) delete table[partId];
            else table[partId] = weight;
            const next = {...current};
            if (Object.keys(table).length) next[enemyKey] = table;
            else delete next[enemyKey];
            try {
                localStorage.setItem(HIT_WEIGHTS_KEY, JSON.stringify(next));
            } catch {
                /* Session only. */
            }
            return next;
        });
    }
    const weights = hitWeights[enemyKey];
    // 计算用的敌人：自定义分布时部位权重是计算器里的那一份。
    const preset = React.useMemo(
        () => (state.enemy && state.scenario.mode === 'custom' ? weightedEnemy(state.enemy, weights) : state.enemy),
        [state.enemy, state.scenario.mode, weights]
    );
    const optionsFor = (context: WeaponCalculationContext) => ({
        fps,
        ...(ammoOverride && ammoOverride.base === context.ammoCapacity ? {ammoCapacity: ammoOverride.value} : {})
    });
    const setAmmoCapacity = (context: WeaponCalculationContext, value: number | undefined) => setAmmoOverride({base: context.ammoCapacity, value});
    return {...state, preset, hitWeights: weights, optionsFor, setScenario, setEnemy, setFps, setAmmoCapacity, setHitWeight};
}

export type WeaponScenario = ReturnType<typeof useWeaponScenario>;

/** 场景里真正能用的命中部位：换了敌人之后旧部位 id 可能已经不存在。 */
export function scenarioParts(preset: EnemyPreset | undefined, scenario: CombatScenario) {
    return preset?.parts.filter(part => scenario.mode === 'custom' || (scenario.mode === 'weakspot' ? part.weakspot : !part.weakspot)) ?? [];
}

export function scenarioPartId(preset: EnemyPreset | undefined, scenario: CombatScenario) {
    const parts = scenarioParts(preset, scenario);
    return parts.some(part => part.id === scenario.partId) ? scenario.partId : (parts[0]?.id ?? '');
}
