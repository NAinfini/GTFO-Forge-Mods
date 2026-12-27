import {t} from '../../shared/i18n/i18n.ts';
import {isRecord} from '../json.ts';
import {editNativeBlock} from './map-native-document.ts';
import {blockFor} from './map-native-lookup.ts';
import {addTerminalCommand, addZoneControl, commandTaken, controlEvents, terminalCommandProblem, type ControlEventOptions} from './map-native-commands.ts';
import {collectNativeEvents, type NativeEventEntry} from './map-native-event-index.ts';
import {objectiveEventTriggers} from './map-native-objective.ts';
import {objectiveLayerKeys, resolveObjectiveContext, type ObjectiveContext} from './map-native-objective-context.ts';
import {replaceSceneScanEvents} from './map-native-scene-scan.ts';
import {nativeNumber, nativeObject, nativeObjects, nativeString} from './map-native-values.ts';
import type {NativeEditingDocument, NativeGameData} from './map-native-types.ts';
import {terminalCommandLimit} from './map-terminal-layout.ts';
import type {MapProject, NativeBlock} from './map-types.ts';
import type {JsonValue} from '../contracts.ts';
import {nativeSingleMax} from '../native-single.ts';
import type {TextResourceContract} from '../text-resource.ts';

// 原版事件挂点（终端上新加的一条指令、区域入口门打开时、扫描完成时、目标开始或完成时）的写入与认领。维度旅程向导和机关的
// 原版事件部件都经这里写：同一种宿主写出同一种原版事件数据。作者效果的身份是事件的 `authorId`（`fx/<效果 id>/…`），
// 按效果 id 就能找回、改写或移走一条效果，不另存位置。

export type NativeEventHost =
    /** 终端上新加的一条指令；`terminalIndex` 是区域里第几台终端，不给时由调用方先选好（`commandTerminal`）。
     *  `append`：这台终端上已经有这条指令（按原样拼写），效果接着写在它上面。 */
    | {kind: 'terminal'; zoneId: string; command: string; terminalIndex: number; append?: boolean}
    | {kind: 'door'; zoneId: string}
    /** 区域入口门的扫描，或作者装的场景扫描。 */
    | {kind: 'scan'; zoneId: string; sceneScanId?: string}
    | {kind: 'objective'; objective: ObjectiveContext; phase: 'start' | 'complete'};
/** 事件写在哪个布局的哪个区域：层、维度与区域号都从当前布局绑定取，不固定写主维度。 */
export interface HostOrigin {
    layoutId: number;
    index: number;
    layer: number;
    dimension: number;
}

/** 这个区域在编辑视图里的布局与序号。 */
export function zoneBinding(view: NativeEditingDocument, zoneId: string): HostOrigin {
    const zone = view.bindings.zones[zoneId],
        layout = zone ? view.bindings.layouts[zone.layoutId] : undefined;
    if (!zone || !layout) throw Error(t('mapShell.journey.zoneMissing'));
    return {layoutId: layout.id, index: zone.index, layer: layout.layer, dimension: layout.dimension};
}
/** 新指令写在这个区域第一台还有空位、且没有同名指令的终端上（重名只按一台终端算）；没有这样的终端就新建一台。 */
export function commandTerminal(view: NativeEditingDocument, data: NativeGameData, layoutId: number, zoneIndex: number, command: string): number {
    const problem = terminalCommandProblem(command);
    if (problem) throw Error(problem);
    const zone = nativeObjects(blockFor(view, data, 'LevelLayout', layoutId)?.Zones).find(row => nativeNumber(row.LocalIndex) === zoneIndex);
    const terminals = nativeObjects(zone?.TerminalPlacements);
    const free = terminals.findIndex(terminal => nativeObjects(terminal.UniqueCommands).length < terminalCommandLimit && !commandTaken(terminal, command));
    return free < 0 ? terminals.length : free;
}
/** 目标事件按阶段执行：激活表的事件带 OnStart，完成（去撤离）表的事件带 OnEnd，否则写成 0 的事件永远不会执行。 */
export function appendObjectiveEvents(
    draft: NativeEditingDocument,
    data: NativeGameData,
    context: ObjectiveContext,
    table: keyof typeof objectiveEventTriggers,
    events: NativeBlock[]
): void {
    const objectiveId = nativeNumber(resolveObjectiveContext(draft, data, context).reference?.DataBlockId);
    if (objectiveId === undefined) throw Error(t('mapShell.journey.objectiveMissing'));
    editNativeBlock(draft, data, 'WardenObjective', objectiveId, row => {
        row[table] = [...nativeObjects(row[table]), ...events.map(event => ({...event, Trigger: objectiveEventTriggers[table]}))];
    });
}
/** 宿主的事件写在哪：目标层的事件写在那一层现实布局的起始区域上（目标不属于任何区域，原版事件只要一个合法的区域号）。 */
export function hostOrigin(draft: NativeEditingDocument, data: NativeGameData, host: NativeEventHost): HostOrigin {
    if (host.kind !== 'objective') return zoneBinding(draft, host.zoneId);
    const objective = resolveObjectiveContext(draft, data, host.objective);
    return {layoutId: objective.layoutId, index: nativeNumber(nativeObjects(objective.layout.Zones)[0]?.LocalIndex) ?? 0, layer: objective.layer, dimension: 0};
}
/** 往宿主写一条效果（原版事件）：终端写成一条新指令，门与扫描追加到它们的事件表，目标追加到开始或完成表。 */
export function writeHostEvents(
    draft: NativeEditingDocument,
    data: NativeGameData,
    host: NativeEventHost,
    origin: HostOrigin,
    options: Omit<ControlEventOptions, 'zoneIndex' | 'layer'>
): void {
    const placed = {...options, zoneIndex: origin.index, layer: origin.layer};
    if (host.kind === 'terminal')
        addTerminalCommand(draft, data, origin.layoutId, {
            ...placed,
            command: host.command.trim(),
            terminalIndex: host.terminalIndex,
            ...(host.append ? {appendTo: host.command} : {})
        });
    else if (host.kind === 'door') addZoneControl(draft, data, origin.layoutId, {...placed, trigger: 'EventsOnOpenDoor'});
    else if (host.kind === 'scan' && host.sceneScanId)
        replaceSceneScanEvents(draft, data, host.sceneScanId, () => false, controlEvents(draft, data, origin.layoutId, placed));
    else if (host.kind === 'scan') addZoneControl(draft, data, origin.layoutId, {...placed, trigger: 'EventsOnDoorScanDone'});
    else
        appendObjectiveEvents(
            draft,
            data,
            host.objective,
            host.phase === 'start' ? 'EventsOnActivate' : 'EventsOnGotoWin',
            controlEvents(draft, data, origin.layoutId, placed)
        );
}

/** 限时进入的那条原版事件：「全队闪入维度若干秒」，到时原版自动送回；进出提示写在同一条效果上（进入提示是闪入事件自己的提示，
 *  回来提示是同一效果里延迟闪入秒数的提示事件），秒数只在这一处。维度旅程向导的「限时」和「限时异界」机关都经它写。 */
export function dimensionFlashOptions(
    dimension: number,
    seconds: number,
    hints?: {enter?: TextResourceContract; back?: TextResourceContract}
): Pick<ControlEventOptions, 'action' | 'dimension' | 'seconds' | 'message' | 'returnMessage'> {
    if (!(Number.isFinite(seconds) && seconds > 0 && seconds <= nativeSingleMax)) throw Error(t('mapShell.journey.timedSecondsRequired'));
    return {
        action: 'dimension-flash',
        dimension,
        seconds,
        ...(hints?.enter ? {message: hints.enter as unknown as JsonValue} : {}),
        ...(hints?.back ? {returnMessage: hints.back as unknown as JsonValue} : {})
    };
}

/** 一条原版事件属于哪条作者效果（`authorId` 的第二段）。 */
export const effectOf = (event: unknown): string | undefined =>
    isRecord(event) && typeof event.authorId === 'string' ? event.authorId.split('/')[1] : undefined;
/** 工程里一条作者效果的全部原版事件（按效果 id 认；给判断函数时是 id 合它的全部效果），读的是已有原生事件索引，不另写一份事件遍历。 */
export function effectEvents(project: MapProject, effectId: string | ((id: string) => boolean)): NativeEventEntry[] {
    const native = project.native;
    if (!native) return [];
    const mine = typeof effectId === 'string' ? (id: string | undefined) => id === effectId : (id: string | undefined) => id !== undefined && effectId(id);
    return [
        ...collectNativeEvents('LevelLayout', 0, {Zones: project.zones.map(zone => ({...zone.nativeFields, authorId: zone.id}))}),
        ...native.blocks.flatMap(block => (block.type === 'WardenObjective' ? collectNativeEvents('WardenObjective', 0, block.fields) : []))
    ].filter(entry => mine(effectOf(entry.event)));
}
/** 一条效果写在哪个宿主上（看第一条事件）：终端给区域、第几台和指令名，门与扫描给区域，目标给数据块。 */
export type EffectHost =
    | {kind: 'terminal'; zoneId: string; terminalIndex: number; command: string}
    | {kind: 'door' | 'scan'; zoneId: string}
    /** `layer`：哪一层的目标引用着这个数据块（没有层引用时 -1）。 */
    | {kind: 'objective'; blockId: string; table: string; layer: number};
export function effectHost(project: MapProject, effectId: string): EffectHost | null {
    const entry = effectEvents(project, effectId)[0];
    if (!entry) return null;
    if (entry.ownerType === 'WardenObjective') {
        const block = project.native?.blocks.find(
            row => row.type === 'WardenObjective' && collectNativeEvents('WardenObjective', 0, row.fields).some(item => effectOf(item.event) === effectId)
        );
        const layer = objectiveLayerKeys.findIndex(key => {
            const ref = nativeObject(nativeObject(nativeObject(project.native?.levelFields[key])?.ObjectiveData)?.DataBlockId);
            return ref?.$ref === 'block' && ref.id === block?.id;
        });
        return {kind: 'objective', blockId: block?.id ?? '', table: String(entry.path[0]), layer};
    }
    const zone = project.zones.find(row => row.id === entry.zoneId);
    if (!zone) return null;
    const [, , field, terminal, , command] = entry.path;
    if (field === 'TerminalPlacements')
        return {
            kind: 'terminal',
            zoneId: zone.id,
            terminalIndex: Number(terminal),
            command:
                nativeString(nativeObjects(nativeObjects(zone.nativeFields.TerminalPlacements)[Number(terminal)]?.UniqueCommands)[Number(command)]?.Command) ??
                ''
        };
    return {kind: field === 'EventsOnOpenDoor' ? 'door' : 'scan', zoneId: zone.id};
}
/** 移走一条效果的全部原版事件。`dropCommand` 时，只装着这条效果的终端指令连同指令一起移走（这条指令是写这条效果时新加的）；
 *  作者往同一条指令上另加了效果时只移走这条效果。直接改工程里的原生字段，不经编辑视图，不需要原版数据。 */
export function removeEffectEvents(project: MapProject, effectId: string, dropCommand: boolean): void {
    const mine = (event: unknown) => effectOf(event) === effectId;
    const prune = (value: unknown, key: string): unknown => {
        if (Array.isArray(value)) {
            const rows = value.filter(row => !mine(row)).map(row => prune(row, key));
            // 一条指令的事件全是这条效果的：整条指令拿掉。
            return key === 'UniqueCommands' && dropCommand
                ? rows.filter((row, index) => {
                      const events = isRecord(value[index]) ? nativeObjects((value[index] as NativeBlock).CommandEvents) : [];
                      return !(events.length && events.every(mine));
                  })
                : rows;
        }
        if (!isRecord(value)) return value;
        return Object.fromEntries(Object.entries(value).map(([name, child]) => [name, prune(child, name)]));
    };
    for (const zone of project.zones) zone.nativeFields = prune(zone.nativeFields, '') as typeof zone.nativeFields;
    for (const block of project.native?.blocks ?? []) if (block.type === 'WardenObjective') block.fields = prune(block.fields, '') as NativeBlock;
}
/** 把一条效果的 id 换成另一个（复制随房间带走的机关换实例号、拆开机关时换成普通效果）。 */
export function renameEffectEvents(project: MapProject, from: string, to: string): void {
    const rename = (value: unknown): void => {
        if (Array.isArray(value)) {
            for (const row of value) rename(row);
            return;
        }
        if (!isRecord(value)) return;
        if (effectOf(value) === from) value.authorId = String(value.authorId).replace(`fx/${from}/`, `fx/${to}/`);
        for (const child of Object.values(value)) rename(child);
    };
    for (const zone of project.zones) rename(zone.nativeFields);
    for (const block of project.native?.blocks ?? []) if (block.type === 'WardenObjective') rename(block.fields);
}
