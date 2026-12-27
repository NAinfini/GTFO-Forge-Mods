/** 波次节奏预设的选择：原版每条 SurvivalWaveSettings 画成一对“开始、结束”每波点数的高度条，名字按总点数与每波点数生成，
 *  原版名作小字并可搜索。选中后把这条预设的字段写进当前波次的草稿（由调用方决定），不改原版。 */
import {useMemo} from 'react';
import {t} from '../../../shared/i18n/i18n.ts';
import {nativeNumber} from '../../../forge/map/map-native-values.ts';
import {vanillaWavePresets, type WavePresetGroup} from '../../../forge/map/map-waves.ts';
import type {NativeGameData} from '../../../forge/map/map-native-types.ts';
import {BlockPicker, type BlockCard} from './map-block-picker.tsx';
import './map-wave-picker.css';

const tl = (key: string, params?: Record<string, unknown>) => t('mapEnvironment.waveLook.' + key, params as never);
const groupIds: WavePresetGroup[] = ['alarm', 'error', 'surge', 'finite', 'other'];

export function WavePresetPicker({label, data, onPick}: {label: string; data: NativeGameData; onPick: (id: number) => void}) {
    const cards = useMemo<BlockCard[]>(() => {
        const blocks = new Map((data.SurvivalWaveSettings?.Blocks ?? []).map(block => [block.persistentID, block]));
        return vanillaWavePresets(data).map(row => {
            const block = blocks.get(row.id)!,
                total = nativeNumber(block.m_populationPointsTotal) ?? -1,
                start = nativeNumber(block.m_populationPointsPerWaveStart) ?? 0,
                end = nativeNumber(block.m_populationPointsPerWaveEnd) ?? 0;
            const high = (value: number) => Math.min(100, Math.max(8, (value / 30) * 100));
            const title = [
                total > 0 ? tl('total', {count: total}) : tl('endless'),
                start === end ? tl('perWave', {count: start}) : tl('perWaveRange', {start, end})
            ].join(' · ');
            return {
                id: row.id,
                name: row.name,
                group: row.group,
                title,
                tile: (
                    <span className="map-wave-tile" aria-hidden="true">
                        <span style={{height: high(start) + '%'}} />
                        <span style={{height: high(end) + '%'}} />
                    </span>
                )
            };
        });
    }, [data]);
    const groups = useMemo(() => groupIds.map(id => ({id, label: t('mapWaves.edit.presetGroup.' + id)})), []);
    return (
        <BlockPicker
            label={label}
            cards={cards}
            groups={groups}
            value={0}
            searchLabel={tl('search')}
            placeholder={t('mapWaves.edit.presetPick')}
            onPick={id => {
                if (id) onPick(id);
            }}
        />
    );
}
