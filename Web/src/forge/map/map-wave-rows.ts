import {deepCopyForgeJson} from '../json.ts';
import {blockFor} from './map-native-lookup.ts';
import {nativeNumber} from './map-native-values.ts';
import {exactRowTiming, viewSettingsId, type MapWavePatch} from './map-waves.ts';
import type {NativeEditingDocument, NativeGameData} from './map-native-types.ts';
import type {MapWave} from './map-types.ts';

/** 底部「波次」表的一行就是一条子波次：精确名单每个敌人一行，按预算整条一行。 */
export type WaveRowField = 'count' | 'endless' | 'group' | 'interval' | 'wait';
export interface WaveSubRow {
    wave: MapWave;
    /** 精确名单里第几行；按预算为 null。 */
    index: number | null;
    enemy: number | null;
    endless: boolean;
    /** 精确名单是只数，按预算是总点数；一直刷时为 0。 */
    count: number;
    /** 精确名单是每次刷几只，按预算是每波点数。 */
    group: number;
    /** 精确名单是每次间隔，按预算是组间间隔（秒）。 */
    interval: number;
    /** 开始前等待（秒）。 */
    wait: number;
}

export function waveSubRows(game: NativeEditingDocument, data: NativeGameData, wave: MapWave): WaveSubRow[] {
    const base = blockFor(game, data, 'SurvivalWaveSettings', viewSettingsId(game, wave.settings) ?? 0);
    if (!base) return [];
    if (wave.mode === 'exact')
        return (wave.roster ?? []).map((row, index) => {
            const timing = exactRowTiming(base, row);
            return {
                wave,
                index,
                enemy: row.enemy,
                endless: row.endless === true,
                count: row.count,
                group: timing.group,
                interval: timing.interval,
                wait: nativeNumber(row.settings?.m_pauseBeforeStart ?? base.m_pauseBeforeStart) ?? 0
            };
        });
    const total = nativeNumber(base.m_populationPointsTotal) ?? -1;
    return [
        {
            wave,
            index: null,
            enemy: null,
            endless: total <= 0,
            count: total > 0 ? total : 0,
            group: nativeNumber(base.m_populationPointsPerWaveStart) ?? 0,
            interval: nativeNumber(base.m_pauseBetweenGroups) ?? 0,
            wait: nativeNumber(base.m_pauseBeforeStart) ?? 0
        }
    ];
}

/** 改一行的一个字段所需的 `editWave` 补丁：精确名单写回名单那一行，按预算写回节奏块。 */
export function waveRowPatch(row: WaveSubRow, field: WaveRowField, value: number | boolean): MapWavePatch {
    const number = value as number;
    if (row.index !== null) {
        const roster = deepCopyForgeJson(row.wave.roster ?? []),
            entry = roster[row.index];
        switch (field) {
            case 'count':
                entry.count = number;
                break;
            case 'endless':
                if (value) entry.endless = true;
                else delete entry.endless;
                break;
            case 'group':
                entry.settings = {...entry.settings, m_populationPointsPerGroupStart: number};
                break;
            case 'interval':
                entry.settings = {...entry.settings, m_wavePauseMin: number, m_wavePauseMax: number};
                break;
            case 'wait':
                entry.settings = {...entry.settings, m_pauseBeforeStart: number};
                break;
        }
        return {roster};
    }
    switch (field) {
        case 'count':
            return {settingsFields: {m_populationPointsTotal: number}};
        case 'endless':
            return {settingsFields: {m_populationPointsTotal: value ? -1 : 40}};
        case 'group':
            return {settingsFields: {m_populationPointsPerWaveStart: number, m_populationPointsPerWaveEnd: number}};
        case 'interval':
            return {settingsFields: {m_pauseBetweenGroups: number}};
        case 'wait':
            return {settingsFields: {m_pauseBeforeStart: number}};
    }
}
