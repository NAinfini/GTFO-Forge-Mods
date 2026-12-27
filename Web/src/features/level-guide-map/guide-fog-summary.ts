import {useEffect, useMemo} from 'react';
import {useQuery} from '@tanstack/react-query';
import {fogWorldHeight} from '../../forge/map/map-fog-preview.ts';
import {guideFogPreview} from '../../forge/level-guide/guide-fog.ts';
import type {ReadyGuideTerrain} from '../../forge/level-guide/guide-terrain.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {formatNumber} from './map-format.ts';
import {loadFog} from './guide-fog-data.ts';
import {notify} from '../../shared/ui/toast.tsx';

/** 迷雾页签与头部雾句子共用的一份读取；读不到时为 null：头部不写雾，也没有迷雾页签，失败照实提示一次。 */
export function useGuideFogInput() {
    const query = useQuery({queryKey: ['level-guide', 'fog'], queryFn: ({signal}) => loadFog(signal), staleTime: Infinity});
    useEffect(() => {
        if (!query.error) return;
        console.error('Guide fog data failed:', query.error);
        notify(t('levelGuide.loadFailed'), {id: 'guide-fog'});
    }, [query.error]);
    return query.data ?? null;
}

/**
 * 攻略头部的雾句子：开局雾（普通或感染）与雾面世界高度、事件改雾的次数，全部来自原版数据块与维度基线，
 * 与 3D 迷雾页签用同一份 guideFogPreview；没有雾、数据读不到、或没有读回过的地面高度时不写对应部分。
 */
export function useGuideFogLine(terrain: ReadyGuideTerrain | undefined, dimension: number): string {
    const input = useGuideFogInput();
    return useMemo(() => {
        if (!input || !terrain) return '';
        let projection: ReturnType<typeof guideFogPreview>;
        try {
            projection = guideFogPreview(terrain, input.data, input.library, dimension);
        } catch {
            return '';
        }
        const initial = projection.stages.find(stage => stage.kind === 'initial' && stage.target?.enabled);
        const changes = projection.stages.filter(stage => stage.kind === 'change' && stage.dimension === dimension).length;
        const parts: string[] = [];
        if (initial?.target) {
            const toxic = initial.target.toxic || initial.target.infectionPerSecond > 0;
            parts.push(t('levelGuide.guidePage.fog.' + (toxic ? 'infectious' : 'plain')));
            const height = fogWorldHeight(initial, 0, projection.groundY);
            if (height !== null) parts.push(t('levelGuide.guidePage.fog.height', {height: formatNumber(height)}));
        }
        if (changes) parts.push(t('levelGuide.guidePage.fog.changes', {count: changes}));
        return parts.join(' · ');
    }, [input, terrain, dimension]);
}
