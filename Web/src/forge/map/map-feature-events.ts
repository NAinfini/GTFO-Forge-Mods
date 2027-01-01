import {deepCopyForgeJson} from '../json.ts';
import {t} from '../../shared/i18n/i18n.ts';
import type {JsonValue} from '../contracts.ts';
import {authoredTextResource, mechanismEventHostCategory, textResourceWords, type MechanismEventPart} from '../mechanism-library.ts';
import {isTextResource, readTextResource, type TextResourceContract} from '../text-resource.ts';
import {
    dimensionFlashOptions,
    effectEvents,
    effectHost,
    effectOf,
    hostOrigin,
    removeEffectEvents,
    renameEffectEvents,
    writeHostEvents,
    type NativeEventHost
} from './map-event-hosts.ts';
import {levelObjectFor, parseTerminalObjectTarget, terminalObjectTarget, type LevelObjectSpec, type MapLevelObject} from './map-level-objects.ts';
import {levelObjectTargetGone} from './map-mounts.ts';
import {mapObjectChoiceSpec, mapObjectChoices} from './map-object-choices.ts';
import {createNativeEditingView, submitNativeEdit} from './map-native-authoring.ts';
import {sameTerminalCommand, type ControlEventOptions} from './map-native-commands.ts';
import type {NativeGameData} from './map-native-types.ts';
import {nativeObjects, nativeString} from './map-native-values.ts';
import type {MapProject, NativeBlock} from './map-types.ts';
import {zoneTitle} from './map-zone-alias.ts';

// 机关的原版事件部件（合同 §3.3「机关」）：放下时往挂点写一条普通原版效果，和作者在效果表单里加的一样导出、一样能手改。
// 认领只靠效果 id：`mech:<实例号>:<部件 id>`，和本机关内消息名带实例号同一种认法；机关记录不另存事件位置，作者手写的效果
// 不带这个 id，机关永远不会动到它们。

/** 目标挂点的 `objective` 空：哪一层的目标。 */
export const featureObjectiveLayers = ['main', 'secondary', 'third'] as const;
export const featureEffectId = (token: string, part: string): string => `mech:${token}:${part}`;
/** 这个部件此刻装着没有：这条效果还有原版事件。 */
export const featureEventPresent = (project: MapProject, token: string, part: string): boolean =>
    effectEvents(project, featureEffectId(token, part)).length > 0;

const words = (value: unknown): string => (isTextResource(value) ? textResourceWords(readTextResource(value)) : typeof value === 'string' ? value : '');
/** 一个空此刻的值，从这条效果的原版事件读回（字段与 `encodeEvents` 写的同名）；没装时 undefined。 */
export function featureEventInput(project: MapProject, token: string, part: string, input: string): JsonValue | undefined {
    const id = featureEffectId(token, part),
        events = effectEvents(project, id).map(row => row.event as NativeBlock);
    const first = events[0];
    if (!first) return undefined;
    const host = effectHost(project, id);
    switch (input) {
        case 'command':
            return host?.kind === 'terminal' ? host.command : undefined;
        case 'objective':
            return host?.kind === 'objective' ? featureObjectiveLayers[host.layer] : undefined;
        case 'delay':
            return (first.Delay as number | undefined) ?? 0;
        case 'seconds':
            return (first.Duration as number | undefined) ?? 0;
        case 'count':
            return (first.Count as number | undefined) ?? 0;
        case 'dimension':
            return (first.DimensionIndex as number | undefined) ?? 0;
        case 'clearDimension':
            return first.ClearDimension === true;
        case 'message':
            return words(first.WardenIntel);
        // 闪入的第二条事件是回来时的提示。
        case 'returnMessage':
            return words(events[1]?.WardenIntel);
    }
    return undefined;
}
/** 部件定义里列的全部空此刻的值。 */
export const featureEventInputs = (project: MapProject, token: string, part: string, event: MechanismEventPart): Record<string, JsonValue> =>
    Object.fromEntries(
        Object.keys(event.inputs).flatMap(input => {
            const now = featureEventInput(project, token, part, input);
            return now === undefined ? [] : [[input, now]];
        })
    );
/** 宿主格子此刻的对象：这条效果写在哪台终端、哪扇门上。 */
export function featureEventObject(
    project: MapProject,
    token: string,
    part: string
): {category: MapLevelObject['category']; target: string; name: string; gone: boolean} | null {
    const host = effectHost(project, featureEffectId(token, part));
    if (!host || host.kind === 'objective') return null;
    const zone = project.zones.find(row => row.id === host.zoneId);
    if (!zone) return null;
    const category = host.kind === 'terminal' ? 'terminal' : 'door',
        target = host.kind === 'terminal' ? terminalObjectTarget(project, zone.id, host.terminalIndex) : zone.entryDoorId;
    if (!target) return null;
    // 名字和选对象时列表里的一样。
    const choice = mapObjectChoices(project).find(row => row.category === category && row.objectId === target);
    const name = levelObjectFor(project, category, target)?.name ?? (choice ? mapObjectChoiceSpec(choice).name : zoneTitle(project, zone.id));
    return {category, target, name, gone: levelObjectTargetGone(project, {category, target})};
}

/** 挂点：宿主格子里的终端或门，或 `objective` 空选的那一层目标。 */
function eventHost(
    project: MapProject,
    event: MechanismEventPart,
    object: LevelObjectSpec | undefined,
    inputs: Readonly<Record<string, JsonValue>>
): NativeEventHost {
    const category = mechanismEventHostCategory[event.on];
    if (category && object?.category !== category) throw Error(t('mapFeatures.eventHostMissing'));
    if (event.on === 'terminal-command') {
        const terminal = parseTerminalObjectTarget(project, object!.target);
        if (!terminal) throw Error(t('mapFeatures.eventHostMissing'));
        const command = String(inputs.command ?? '').trim();
        // 这台终端上已经有同名指令（作者自己的，或作者往机关的指令上另加过效果）：效果接着写在它上面，不另开一条重名指令。
        const zone = project.zones.find(row => row.id === terminal.zoneId),
            existing = nativeObjects(nativeObjects(zone?.nativeFields.TerminalPlacements)[terminal.placementIndex]?.UniqueCommands)
                .map(row => nativeString(row.Command) ?? '')
                .find(name => sameTerminalCommand(name, command));
        return {
            kind: 'terminal',
            zoneId: terminal.zoneId,
            command: existing ?? command,
            terminalIndex: terminal.placementIndex,
            append: existing !== undefined
        };
    }
    if (event.on === 'door-open' || event.on === 'door-scan') {
        const zone = project.zones.find(row => row.entryDoorId === object!.target);
        if (!zone) throw Error(t('mapFeatures.eventHostMissing'));
        return {kind: event.on === 'door-open' ? 'door' : 'scan', zoneId: zone.id};
    }
    const layer = featureObjectiveLayers.indexOf(inputs.objective as (typeof featureObjectiveLayers)[number]);
    if (layer < 0) throw Error(t('mapFeatures.eventHostMissing'));
    return {kind: 'objective', objective: {layer: layer as 0 | 1 | 2}, phase: event.on === 'objective-start' ? 'start' : 'complete'};
}
/** 作者写的一句话存成文字资源；空着就不写。 */
const hint = (value: JsonValue | undefined): TextResourceContract | undefined =>
    typeof value === 'string'
        ? value.trim()
            ? (authoredTextResource(value.trim()) as unknown as TextResourceContract)
            : undefined
        : isTextResource(value)
          ? value
          : undefined;
/** 部件的空换成效果表单同名的字段；「全队闪入」走维度旅程向导的「限时」同一个函数。 */
function eventOptions(event: MechanismEventPart, inputs: Readonly<Record<string, JsonValue>>): Omit<ControlEventOptions, 'zoneIndex' | 'layer'> {
    const number = (id: string) => (typeof inputs[id] === 'number' ? (inputs[id] as number) : undefined);
    const shared = {
        ...(number('delay') !== undefined ? {delay: number('delay')} : {}),
        ...(inputs.clearDimension === true ? {clearDimension: true} : {})
    };
    if (event.action === 'dimension-flash')
        return {
            ...dimensionFlashOptions(number('dimension') ?? 0, number('seconds') ?? 0, {enter: hint(inputs.message), back: hint(inputs.returnMessage)}),
            ...shared
        };
    const message = hint(inputs.message);
    return {
        action: event.action,
        ...shared,
        ...(number('seconds') !== undefined ? {seconds: number('seconds')} : {}),
        ...(number('count') !== undefined ? {count: number('count')} : {}),
        ...(number('dimension') !== undefined ? {dimension: number('dimension')} : {}),
        ...(message ? {message: message as unknown as JsonValue} : {})
    };
}
/** 写（或改写）一个部件的原版效果：先移走它原来的事件（只装着它的终端指令连指令一起走），再按此刻的宿主和空写一遍。
 *  一次原生编辑提交，和效果表单同一条写入路。 */
export function writeFeatureEvent(
    project: MapProject,
    data: NativeGameData | undefined,
    token: string,
    part: string,
    event: MechanismEventPart,
    object: LevelObjectSpec | undefined,
    inputs: Readonly<Record<string, JsonValue>>
): void {
    if (!data) throw Error(t('mapFeatures.gameDataMissing'));
    const effectId = featureEffectId(token, part);
    removeEffectEvents(project, effectId, true);
    const host = eventHost(project, event, object, inputs);
    const view = createNativeEditingView(project, data),
        draft = deepCopyForgeJson(view);
    writeHostEvents(draft, data, host, hostOrigin(draft, data, host), {...eventOptions(event, inputs), effectId, project});
    Object.assign(project, submitNativeEdit(project, view, draft, data));
}
/** 拿掉一个部件的原版效果。 */
export const removeFeatureEvent = (project: MapProject, token: string, part: string): void => removeEffectEvents(project, featureEffectId(token, part), true);
/** 这个实例写了原版效果的部件（删除、拆开和随房间带走时不用查定义）。 */
export const featureEventParts = (project: MapProject, token: string): string[] => {
    const prefix = featureEffectId(token, '');
    return [...new Set(effectEvents(project, id => id.startsWith(prefix)).map(row => effectOf(row.event)!.slice(prefix.length)))];
};
/** 换实例号（随房间带进别的工程）；`to` 为 null 时每条换成一个普通效果 id（拆开机关）。 */
export const renameFeatureEvents = (project: MapProject, token: string, to: string | null): void => {
    for (const part of featureEventParts(project, token))
        renameEffectEvents(project, featureEffectId(token, part), to === null ? crypto.randomUUID() : featureEffectId(to, part));
};
