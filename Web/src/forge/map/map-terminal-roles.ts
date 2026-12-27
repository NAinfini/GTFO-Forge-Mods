import {nativeNumber, nativeObjects, nativeString} from './map-native-values.ts';
import type {ObjectiveContext, ResolvedObjectiveContext} from './map-native-objective-context.ts';
import type {JsonValue} from '../contracts.ts';

/** 一个区域在终端类任务里承担的角色。任务终端由游戏在候选区域里安排，不对应某一台摆放的终端，
 *  所以角色按区域给出：上行第 i 台（腐化上行的最后一台是接收端）、任务指令、下载收集、定时序列，
 *  以及反应堆第 n 轮的验证码写在这里的终端上。 */
export type TerminalRole =
    | {kind: 'uplink'; context: ObjectiveContext; objectiveType: 8 | 13; terminal: number; receiver: boolean}
    | {kind: 'command'; context: ObjectiveContext; command: string}
    | {kind: 'download'; context: ObjectiveContext}
    | {kind: 'sequence'; context: ObjectiveContext}
    | {kind: 'reactor'; context: ObjectiveContext; wave: number};

const placementGroups = (value: JsonValue | undefined) => (Array.isArray(value) ? value.map(group => nativeObjects(group)) : []);

/** 某层某维度里序号为 `zoneIndex` 的区域承担的角色。 */
export function zoneTerminalRoles(contexts: readonly ResolvedObjectiveContext[], layer: number, dimension: number, zoneIndex: number): TerminalRole[] {
    const roles: TerminalRole[] = [];
    for (const {context, reference, objective} of contexts) {
        if (context.layer !== layer || !objective) continue;
        const type = nativeNumber(objective.Type),
            groups = placementGroups(reference?.ZonePlacementDatas);
        const here = (group: readonly {DimensionIndex?: JsonValue; LocalIndex?: JsonValue}[]) =>
            group.some(row => (nativeNumber(row.DimensionIndex) ?? 0) === dimension && nativeNumber(row.LocalIndex) === zoneIndex);
        if (type === 8 || type === 13) {
            const count = Math.max(1, nativeNumber(objective.Uplink_NumberOfTerminals) ?? 1);
            groups.slice(0, count).forEach((group, terminal) => {
                if (here(group))
                    roles.push({kind: 'uplink', context, objectiveType: type, terminal, receiver: type === 13 && count > 1 && terminal === count - 1});
            });
        } else if (type === 5 || type === 12 || type === 15) {
            if (groups.some(here))
                roles.push(
                    type === 5
                        ? {kind: 'command', context, command: nativeString(objective.SpecialTerminalCommand) ?? ''}
                        : {kind: type === 12 ? 'download' : 'sequence', context}
                );
        } else if ((type === 1 || type === 2) && dimension === 0) {
            nativeObjects(objective.ReactorWaves).forEach((wave, index) => {
                if (wave.VerifyInOtherZone === true && (nativeNumber(wave.ZoneForVerification) ?? 0) === zoneIndex)
                    roles.push({kind: 'reactor', context, wave: index});
            });
        }
    }
    return roles;
}
