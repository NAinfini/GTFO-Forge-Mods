import {doorKey, type DoorOpener} from './map-door-openers.ts';
import {nativeNumber, nativeObject, nativeObjects} from './map-native-values.ts';
import type {NativeBlock} from './map-types.ts';

/** 反应堆一波的三段时长（秒）：预热、敌潮、验证。失败重试另算，这里只算一次走完。 */
function reactorWaveSeconds(wave: NativeBlock): number {
    return ['Warmup', 'Wave', 'Verify'].reduce((sum, key) => sum + Math.max(0, nativeNumber(wave[key]) ?? 0), 0);
}
/** 整段启动一次走完的秒数。 */
export function reactorTotalSeconds(objective: NativeBlock): number {
    return nativeObjects(objective.ReactorWaves).reduce((sum, wave) => sum + reactorWaveSeconds(wave), 0);
}

/** eWardenObjectiveEventType：1 打开安全门、2 解锁安全门。 */
const DOOR_OPENING = new Set([1, 2]);
/** eProgressionPuzzleType：3 锁死、无钥匙——只能由事件打开。钥匙卡与发电机门玩家自己能开。 */
const LOCKED_NO_KEY = 3;
/** 反应堆波次事件的时机：1 预热开始、2 敌潮开始、3 验证完成。第 i 波要看验证码之前，已经发生的是前几波的全部事件与本波的前两个时机。 */
const BEFORE_VERIFY = new Set([1, 2]);

type ReactorIssue =
    | {code: 'reactor-no-waves'}
    | {code: 'reactor-verify-zone-missing'; wave: number; zoneIndex: number}
    | {code: 'reactor-verify-zone-terminal'; wave: number; zoneIndex: number}
    | {code: 'reactor-verify-zone-locked'; wave: number; zoneIndex: number; door: number};

/** 反应堆能不能按设计走完：至少一波；验证码写在别的区域时，那个区域要有终端，而且去那里要穿过的每扇锁死门在这一波验证前都能打开。
 *  `zones` 是反应堆所在层的区域块，`layer` 是这一层（门事件按层与区域序号找门）。`openers` 是整关按门分好的开门事件：
 *  本反应堆（`objectiveId`）波次里的开门按时机计入，别处的开门（终端指令、区域时机等）视为玩家可以先用上。 */
export function reactorIssues(
    objective: NativeBlock,
    objectiveId: number,
    zones: readonly NativeBlock[],
    layer: number,
    openers: ReadonlyMap<string, DoorOpener[]>
): ReactorIssue[] {
    const waves = nativeObjects(objective.ReactorWaves);
    if (!waves.length) return [{code: 'reactor-no-waves'}];
    const issues: ReactorIssue[] = [];
    const byIndex = new Map(
        zones.flatMap(zone => {
            const index = nativeNumber(zone.LocalIndex);
            return index === undefined ? [] : [[index, zone] as const];
        })
    );
    // 从验证码区域沿 `BuildFromLocalIndex` 往回走到起点区域：路上每个区域的入口门都要穿过。
    const route = (zoneIndex: number): number[] => {
        const path: number[] = [];
        for (
            let at: number | undefined = zoneIndex;
            at !== undefined && at !== 0 && !path.includes(at);
            at = nativeNumber(byIndex.get(at)?.BuildFromLocalIndex)
        )
            path.push(at);
        return path;
    };
    const openedElsewhere = (zoneIndex: number) =>
        (openers.get(doorKey(layer, 0, zoneIndex)) ?? []).some(
            row => !(row.ownerType === 'WardenObjective' && row.ownerId === objectiveId && row.path[0] === 'ReactorWaves')
        );
    const opened = new Set<number>();
    const openings = (events: readonly NativeBlock[], filter: (event: NativeBlock) => boolean) => {
        for (const event of events)
            if (filter(event) && DOOR_OPENING.has(nativeNumber(event.Type) ?? -1) && (nativeNumber(event.Layer) ?? 0) === layer) {
                const index = nativeNumber(event.LocalIndex);
                if (index !== undefined) opened.add(index);
            }
    };
    waves.forEach((wave, index) => {
        const events = nativeObjects(wave.Events);
        openings(events, event => BEFORE_VERIFY.has(nativeNumber(event.Trigger) ?? 0));
        if (wave.VerifyInOtherZone === true) {
            const zoneIndex = nativeNumber(wave.ZoneForVerification) ?? 0,
                zone = zones.find(row => nativeNumber(row.LocalIndex) === zoneIndex);
            if (!zone) issues.push({code: 'reactor-verify-zone-missing', wave: index, zoneIndex});
            else if (zone.ForbidTerminalsInZone === true || !nativeObjects(zone.TerminalPlacements).length)
                issues.push({code: 'reactor-verify-zone-terminal', wave: index, zoneIndex});
            else {
                const door = route(zoneIndex).find(
                    at =>
                        nativeNumber(nativeObject(byIndex.get(at)?.ProgressionPuzzleToEnter)?.PuzzleType) === LOCKED_NO_KEY &&
                        !opened.has(at) &&
                        !openedElsewhere(at)
                );
                if (door !== undefined) issues.push({code: 'reactor-verify-zone-locked', wave: index, zoneIndex, door});
            }
        }
        openings(events, event => !BEFORE_VERIFY.has(nativeNumber(event.Trigger) ?? 0));
    });
    return issues;
}
