/** 原版扫描类型（`ChainedPuzzleType`）与扫描预设（`ChainedPuzzle`）的可读名字。名字就是原版块自己的 `name`：
 *  去掉 `SecurityScan` 前缀后按词拆开，词按文案里的 `scanWord.*` 翻成玩家的叫法，不编一个原版没有的名字。
 *  区编号、关卡内部记号这类对玩家没有意思的词直接略去。 */
import {distinctNativeLabels, nativeNameLabel} from './map-native-names.ts';
import {nativeNumber, nativeObjects, nativeString} from './map-native-values.ts';
import {nativeScanFacts, scanSeconds} from './map-scan-preview.ts';
import type {NativeBlock} from './map-types.ts';
import type {CatalogEntry} from '../lib/catalog-entry.ts';

const scanStyle = {
    prefix: 'mapDoorInspector.scanWord.',
    // 连字符夹在数字之间（「5-30」）时不拆。
    split: /[\s_.–]+|(?<!\d)-+|-+(?!\d)/,
    drop: /^(?:[zlec]\d+|[abd]\d*|sp|alt)$/i
};
/** 扫描类型名（`SecurityScan_Small_Cluster`）：词很少，中文词之间连写（「小圈集群」）。 */
export const scanTypeLabel = (name: string): string => nativeNameLabel(name.replace(/^SecurityScan[._]?/, ''), {...scanStyle, compact: true});
/** 扫描预设名（「Single x1 - Alarm Diminished」）：词多，词与词之间留空格才读得开。 */
const scanPresetLabel = (name: string): string => nativeNameLabel(name.replace(/^SecurityScan[._]?/, ''), scanStyle);

/** 一组预设的显示名：几个预设略去内部记号后重名时按原版顺序编号，列表里每一项都能区分。 */
export function scanPresetLabels(blocks: readonly {persistentID: number; name?: unknown}[]): ReadonlyMap<number, string> {
    return distinctNativeLabels(blocks, scanPresetLabel, (label, n) => `${label} ${n}`);
}

/** 内容库的原版扫描预设（`scan_add` 的扫描、门的警报扫描）：每一块 ChainedPuzzle 一条，事实来自原版数据与 `data/native/scan-facts.json`：
 *  每一轮是哪种扫描、扫描圈半径、要不要全队站进圈（`m_playerRequirement` 1，界面字样 FULL TEAM）、集群几个点、圈会不会移动，
 *  1–4 人站着扫完的估算秒数（`scanSeconds`，不含走位和打怪），以及扫描时会不会拉警报、刷哪对波次。
 *  标签 `scan:alarm|silent`、`scan:full-team`、`scan:cluster`、`scan:moving`。 */
export function scanCatalogEntries(blocks: readonly NativeBlock[]): CatalogEntry[] {
    const labels = scanPresetLabels(blocks as readonly {persistentID: number; name?: unknown}[]),
        presets = nativeScanFacts.get().presets;
    return blocks
        .filter(block => block.internalEnabled !== false && typeof block.persistentID === 'number')
        .map(block => {
            const id = block.persistentID as number,
                rounds = nativeObjects(block.ChainedPuzzle).map(round => {
                    const type = nativeNumber(round.PuzzleType),
                        preset = presets.find(row => row.id === type),
                        scanner = preset?.scanners[0];
                    return {
                        type,
                        name: preset ? scanTypeLabel(preset.name) : null,
                        radius: scanner ? Number(scanner.radius.toFixed(2)) : null,
                        fullTeam: scanner?.players === 1,
                        clusterPoints: preset?.clusterCount ?? null,
                        moving: preset?.cores.some(core => core.movable) ?? false
                    };
                });
            const alarm = block.TriggerAlarmOnActivate === true,
                english = nativeString(block.name) ?? String(id);
            return {
                kind: 'scans',
                id: String(id),
                name: {zh: labels.get(id) ?? english, en: english},
                tags: [
                    alarm ? 'scan:alarm' : 'scan:silent',
                    ...(rounds.some(row => row.fullTeam) ? ['scan:full-team'] : []),
                    ...(rounds.some(row => (row.clusterPoints ?? 0) > 1) ? ['scan:cluster'] : []),
                    ...(rounds.some(row => row.moving) ? ['scan:moving'] : [])
                ],
                facts: {
                    rounds,
                    alarm,
                    ...(alarm ? {waveSettings: nativeNumber(block.SurvivalWaveSettings), wavePopulation: nativeNumber(block.SurvivalWavePopulation)} : {}),
                    secondsStandingBy: Object.fromEntries(
                        [1, 2, 3, 4].map(players => [players + (players === 1 ? ' player' : ' players'), roundSeconds(scanSeconds(block, players))])
                    )
                },
                use: 'scan_add scan; door alarm scans are settings (map_fields)'
            };
        });
}
const roundSeconds = (value: number | null) => (value === null ? null : Math.round(value));
