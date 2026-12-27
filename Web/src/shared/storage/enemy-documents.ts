import {validateEnemyPreset, type CombatScenario} from '../../forge/enemy/enemy-presets.ts';
import type {LocalRecords} from './local-records.ts';
import type {LocalDocuments} from './document-store.ts';
import {newestFirst} from './work-kinds.ts';
import {isRecord, isFiniteNumber} from '../../forge/json.ts';
import {workStorage} from '../host-ports.ts';

// 伤害计算器的场景（部位、距离、命中率）和上次选中的敌人只是偏好，留在 localStorage；
// 自建敌人预设是草稿，存 IndexedDB 的 enemy-preset 仓库。
export const combatScenarioKey = 'gtfo-forge-combat-scenario';
export const enemySelectionKey = 'gtfo-forge-enemy-selection';
const defaultCombatScenario = (): CombatScenario => ({mode: 'body', partId: '', distance: 0, accuracy: 100});

function scenarioOf(value: unknown): CombatScenario | null {
    return isRecord(value) &&
        (value.mode === 'body' || value.mode === 'weakspot' || value.mode === 'custom') &&
        typeof value.partId === 'string' &&
        isFiniteNumber(value.distance) &&
        isFiniteNumber(value.accuracy)
        ? {mode: value.mode, partId: value.partId, distance: value.distance, accuracy: value.accuracy}
        : null;
}

export function readCombatScenario(storage?: Pick<Storage, 'getItem'>): CombatScenario {
    try {
        return scenarioOf(JSON.parse((storage ?? localStorage).getItem(combatScenarioKey) ?? 'null')) ?? defaultCombatScenario();
    } catch {
        return defaultCombatScenario();
    }
}

export async function openEnemyPresetRecords() {
    return workStorage().records('enemy-preset');
}

/** openDocumentStore 用的敌人预设：保存只收严格的预设形状，列表最近保存的在前。 */
export function enemyPresetDocuments(records: LocalRecords): LocalDocuments {
    return {
        list: async () =>
            (await records.list())
                .sort(newestFirst)
                .map(row => ({id: row.id, name: isRecord(row.data) && typeof row.data.name === 'string' ? row.data.name : '', updatedAt: row.updatedAt})),
        get: async id => {
            const data = (await records.get(id))?.data;
            return data === undefined ? undefined : validateEnemyPreset(data);
        },
        async put(id, data) {
            const preset = validateEnemyPreset(data);
            await records.put({id, data: structuredClone(preset), updatedAt: Date.now()});
        },
        remove: id => records.remove(id),
        close: () => records.close()
    };
}
