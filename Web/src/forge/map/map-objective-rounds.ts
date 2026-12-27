import {formatVersion} from '../forge-version.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {mapPluginFolder} from './map-plugin-folder.ts';
import {nativeNumber, nativeObjects} from './map-native-values.ts';
import {sceneScans, type SceneScanRow} from './map-native-scene-scan.ts';
import {stripNativeAuthorIds} from './map-native-codec.ts';
import {isRecord} from '../json.ts';
import type {NativeBlock} from './map-types.ts';
import type {NativeGameData, NativeGameDocument} from './map-native-types.ts';

/** 上传终端原版打印验证行的三段等待（秒）：开始验证、验证完成、输错后恢复。 */
export const uplinkNativeWaits = {startSeconds: 5, completeSeconds: 6, restoreSeconds: 6} as const;

export interface UplinkRound {
    round: number;
    startSeconds?: number;
    completeSeconds?: number;
    restoreSeconds?: number;
    endScan?: string;
}
export interface TimedRound {
    round: number;
    seconds?: number;
    confirmSeconds?: number;
    receiverZones?: number[];
    endScan?: string;
}
/** 目标块上的作者字段（导出原版数据时剥掉，见 `stripNativeAuthorIds`）：只写和这一轮原版值不同的部分。
 *  没写就是原版：原版的统一时长仍是默认值，每轮事件表也还是原版那几张。`endScan` 是场景扫描的 `authorId`：
 *  扫描块的数字编号只在这次打开时有效，存盘要用摆放自己的身份。 */
export interface ObjectiveRounds {
    scanPrompt?: string;
    noRepeat?: boolean;
    uplink?: UplinkRound[];
    timed?: TimedRound[];
}
export type ObjectiveRoundList = 'uplink' | 'timed';

const documentPath = mapPluginFolder + '/forge/objective-rounds.forge';
const reactorWaveTextKey = 'authorEventVerify';

export function objectiveRounds(objective: NativeBlock): ObjectiveRounds {
    return isRecord(objective.authorRounds) ? (objective.authorRounds as ObjectiveRounds) : {};
}

function writeRounds(objective: NativeBlock, rounds: ObjectiveRounds): void {
    const next = Object.fromEntries(
        Object.entries(rounds).filter(([, value]) => value !== undefined && value !== '' && value !== false && !(Array.isArray(value) && !value.length))
    );
    if (Object.keys(next).length) objective.authorRounds = next as never;
    else delete objective.authorRounds;
}

export function setObjectiveRoundOption(objective: NativeBlock, patch: Pick<ObjectiveRounds, 'scanPrompt' | 'noRepeat'>): void {
    writeRounds(objective, {...objectiveRounds(objective), ...patch});
}

/** 改一轮：`undefined` 表示回到原版；这一轮什么都不改了就整行不留。 */
export function setObjectiveRound(objective: NativeBlock, list: ObjectiveRoundList, round: number, patch: Partial<UplinkRound & TimedRound>): void {
    const rounds = objectiveRounds(objective),
        rows = (rounds[list] ?? []) as (UplinkRound & TimedRound)[];
    const merged = Object.fromEntries(
        Object.entries({...rows.find(row => row.round === round), round, ...patch}).filter(
            ([key, value]) => value !== undefined && !(key === 'receiverZones' && !(value as number[]).length)
        )
    );
    const next = rows.filter(row => row.round !== round);
    if (Object.keys(merged).length > 1) next.push(merged as unknown as UplinkRound & TimedRound);
    writeRounds(objective, {...rounds, [list]: next.sort((a, b) => a.round - b.round)});
}

export const reactorWaveEventText = (wave: NativeBlock): string | undefined =>
    typeof wave[reactorWaveTextKey] === 'string' ? (wave[reactorWaveTextKey] as string) : undefined;
export function setReactorWaveEventText(wave: NativeBlock, text: string | undefined): void {
    if (text === undefined) delete wave[reactorWaveTextKey];
    else wave[reactorWaveTextKey] = text;
}

const objectiveRoundCount = (objective: NativeBlock, list: ObjectiveRoundList) =>
    nativeNumber(list === 'uplink' ? objective.Uplink_NumberOfVerificationRounds : objective.TimedTerminalSequence_NumberOfRounds) ?? 0;

export type ObjectiveRoundIssue = {code: 'objective-round-scan-missing'; round: number} | {code: 'objective-round-scan-shared'; round: number};
/** 一个扫描只能给一轮用：同一个扫描扫完一次就不会再开始，第二轮永远等不到它。
 *  两处摆放共用一个扫描块时，游戏里也分不清是哪一处，同样不能选。 */
export function objectiveRoundIssues(objective: NativeBlock, scans: readonly SceneScanRow[]): ObjectiveRoundIssue[] {
    const issues: ObjectiveRoundIssue[] = [],
        seen = new Set<string>(),
        rounds = objectiveRounds(objective);
    for (const list of ['uplink', 'timed'] as const)
        for (const row of rounds[list] ?? []) {
            if (row.endScan === undefined || row.round >= objectiveRoundCount(objective, list)) continue;
            const scan = scans.find(entry => entry.placement.authorId === row.endScan);
            if (!scan) issues.push({code: 'objective-round-scan-missing', round: row.round});
            else if (seen.has(row.endScan) || scans.filter(entry => entry.placement.ChainedPuzzle === scan.placement.ChainedPuzzle).length > 1)
                issues.push({code: 'objective-round-scan-shared', round: row.round});
            seen.add(row.endScan);
        }
    return issues;
}

export function collectObjectiveRoundDocuments(
    levels: readonly {game: NativeGameDocument; data: NativeGameData; reference: string; exportedIds: ReadonlyMap<string, number>}[]
): Record<string, string> {
    const objectives = levels.flatMap(level =>
        (level.game.blocks.WardenObjective ?? []).flatMap(objective => {
            const rounds = objectiveRounds(objective);
            const scan = (row: {endScan?: string}) => {
                const puzzle = sceneScans(level.game, level.data).find(entry => entry.placement.authorId === row.endScan)?.placement.ChainedPuzzle;
                return {endScan: puzzle === undefined ? undefined : (level.exportedIds.get('ChainedPuzzle:' + puzzle) ?? puzzle)};
            };
            const within = <T extends {round: number}>(list: ObjectiveRoundList) =>
                (stripNativeAuthorIds((rounds[list] ?? []) as never) as unknown as T[]).filter(row => row.round < objectiveRoundCount(objective, list));
            const uplink = within<UplinkRound>('uplink').map(row => ({...row, ...scan(row)}));
            const timed = within<TimedRound>('timed').map(row => ({...row, ...scan(row)}));
            const reactor = nativeObjects(objective.ReactorWaves).flatMap((wave, index) => {
                const text = reactorWaveEventText(wave);
                return text === undefined ? [] : [{wave: index, text: text || t('mapShell.objectiveRounds.defaultWaveText')}];
            });
            if (!uplink.length && !timed.length && !reactor.length && !rounds.noRepeat) return [];
            return [
                {
                    level: level.reference,
                    objective: level.exportedIds.get('WardenObjective:' + objective.persistentID) ?? objective.persistentID,
                    ...(uplink.some(row => row.endScan !== undefined) || timed.some(row => row.endScan !== undefined)
                        ? {scanPrompt: rounds.scanPrompt || t('mapShell.objectiveRounds.defaultScanPrompt')}
                        : {}),
                    ...(rounds.noRepeat ? {noRepeat: true} : {}),
                    ...(uplink.length ? {uplink} : {}),
                    ...(timed.length ? {timed} : {}),
                    ...(reactor.length ? {reactor} : {})
                }
            ];
        })
    );
    return objectives.length ? {[documentPath]: JSON.stringify({schemaVersion: formatVersion, objectives}, null, 2) + '\n'} : {};
}
