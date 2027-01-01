import {equipmentReferenceKey, type WorkshopEquipmentItem} from '../../../forge/rundown-equipment-reference.ts';
import {equipmentProjectSchema, type WorkshopCatalog} from '../../../forge/equipment/workshop-data.ts';
import {t} from '../../../shared/i18n/i18n.ts';
import type {NativeGameData} from '../../../forge/map/map-native-types.ts';
import type {MapRundown} from '../../../forge/map/map-document.ts';
import type {BalanceAnalysis, RundownBalanceOptions} from './map-balance.ts';
import {assertForgeJson, isRecord, isFiniteNumber} from '../../../forge/json.ts';
import {MapCheckClient} from './map-check-client.ts';

export interface BalanceAnalysisInput {
    rundown: MapRundown;
    expeditionId: string;
    data: NativeGameData;
    catalog: WorkshopCatalog | null;
    assumptions: RundownBalanceOptions & {equipment: readonly WorkshopEquipmentItem[]};
    language: string;
}
export type BalanceAnalysisResult = BalanceAnalysis;

const numberOrNull = (value: unknown) => value === null || isFiniteNumber(value);
function balanceAnalysisResult(value: unknown): value is BalanceAnalysisResult {
    if (
        !isRecord(value) ||
        typeof value.expeditionId !== 'string' ||
        typeof value.name !== 'string' ||
        typeof value.distance !== 'number' ||
        !Array.isArray(value.alarms)
    )
        return false;
    if (
        !Array.isArray(value.weapons) ||
        !Array.isArray(value.enemies) ||
        !Array.isArray(value.costs) ||
        !Array.isArray(value.zones) ||
        !Array.isArray(value.missing) ||
        !(value.fog === null || isRecord(value.fog))
    )
        return false;
    return (
        value.weapons.every(
            row =>
                isRecord(row) &&
                typeof row.id === 'string' &&
                typeof row.name === 'string' &&
                (row.pool === null || ['standard', 'special', 'tool'].includes(String(row.pool)))
        ) &&
        value.enemies.every(row => isRecord(row) && typeof row.key === 'string' && typeof row.name === 'string') &&
        value.costs.every(
            row => isRecord(row) && typeof row.weaponId === 'string' && typeof row.enemyKey === 'string' && numberOrNull(row.ammo) && numberOrNull(row.shots)
        ) &&
        value.zones.every(
            row =>
                isRecord(row) &&
                typeof row.id === 'string' &&
                typeof row.name === 'string' &&
                Array.isArray(row.enemies) &&
                isRecord(row.supply) &&
                Array.isArray(row.consumables)
        ) &&
        value.missing.every(item => typeof item === 'string')
    );
}
function readBalanceWorkerResult(value: unknown): BalanceAnalysisResult {
    assertForgeJson(value, 'balance worker response');
    if (!balanceAnalysisResult(value)) throw Error('Invalid balance worker result');
    return value;
}

export function startBalanceAnalysis(input: BalanceAnalysisInput) {
    let task: AbortController | null = null,
        timer: ReturnType<typeof setTimeout> | null = null,
        settled = false;
    let rejectTask: (error: Error) => void = () => {};
    const dispose = () => {
        if (timer !== null) clearTimeout(timer);
        task?.abort();
        task = null;
    };
    const promise = new Promise<BalanceAnalysisResult>((resolve, reject) => {
        rejectTask = reject;
        try {
            // 装备作者模型的可选字段（如 fireNoise）允许 undefined；JSON 消息里未设置的字段必须省略。
            // 先按作者 schema 解析，再省略可选空值；NaN、Infinity、函数等始终拒绝，绝不转换成 null。
            const required = new Set((input.rundown.weapons ?? []).map(equipmentReferenceKey));
            const equipment = input.assumptions.equipment
                .filter(item => required.has(equipmentReferenceKey(item.reference)))
                .map(item => {
                    try {
                        const identity = {reference: item.reference, source: item.source, name: item.name, ...(item.error ? {error: item.error} : {})};
                        if (item.state === null) return {...identity, state: null};
                        const parsed = equipmentProjectSchema.parse(item.state);
                        const state = JSON.parse(
                            JSON.stringify(parsed, function (this: unknown, _key, value) {
                                if (value === undefined && Array.isArray(this)) throw Error('invalid equipment value');
                                if (
                                    (typeof value === 'number' && !Number.isFinite(value)) ||
                                    typeof value === 'function' ||
                                    typeof value === 'symbol' ||
                                    typeof value === 'bigint'
                                )
                                    throw Error('invalid equipment value');
                                return value;
                            })
                        );
                        assertForgeJson(state, 'equipment');
                        return {...identity, state};
                    } catch (error) {
                        throw Error(t('map.balanceRequest.equipmentInvalid', {name: item.name}), {cause: error});
                    }
                });
            const requestInput = {...input, assumptions: {...input.assumptions, equipment}};
            try {
                assertForgeJson(requestInput, 'balance request');
            } catch (error) {
                throw Error(t('map.balanceRequest.invalid'), {cause: error});
            }
            task = new AbortController();
            const client = new MapCheckClient(task.signal);
            timer = setTimeout(() => {
                if (settled) return;
                settled = true;
                dispose();
                reject(Error(t('map.balanceRequest.timeout')));
            }, 20000);
            void client.request<unknown>({kind: 'balance', input: requestInput}, task.signal).then(
                result => {
                    if (settled) return;
                    settled = true;
                    dispose();
                    try {
                        resolve(readBalanceWorkerResult(result));
                    } catch (error) {
                        reject(Error(t('map.balanceRequest.failed'), {cause: error}));
                    }
                },
                (error: unknown) => {
                    if (settled) return;
                    settled = true;
                    dispose();
                    reject(Error(t('map.balanceRequest.failed'), {cause: error}));
                }
            );
        } catch (error) {
            settled = true;
            dispose();
            reject(error);
        }
    });
    return {
        promise,
        cancel() {
            if (settled) return;
            settled = true;
            dispose();
            rejectTask(new DOMException('Balance analysis cancelled', 'AbortError'));
        }
    };
}
