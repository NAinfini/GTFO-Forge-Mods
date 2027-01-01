import {removeSystemObjectsOf} from './map-system-objects.ts';
import {extractionRoomId} from './map-extraction.ts';
import type {MapProject, NativeMapProject, NativeBlock} from './map-types.ts';
import {nativeNumber, nativeObject, nativeObjects, nativeString} from './map-native-values.ts';
import {type NativeEditingDocument, type NativeGameData} from './map-native-types.ts';
import {createNativeEditingView, submitNativeEdit, validateNativeAuthoring} from './map-native-authoring.ts';
import {addTerminalCommand, controlEvents} from './map-native-commands.ts';
import {collectNativeEvents, type NativeEventEntry} from './map-native-event-index.ts';
import {type ObjectiveContext} from './map-native-objective-context.ts';
import {sceneScans} from './map-native-scene-scan.ts';
import {
    appendObjectiveEvents,
    commandTerminal,
    dimensionFlashOptions,
    hostOrigin,
    writeHostEvents,
    zoneBinding,
    type NativeEventHost
} from './map-event-hosts.ts';
import {isRecord, deepCopyForgeJson} from '../json.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {addGraphNode, connectGraphNodes, pinGraphBindings, readGraphDocument, setGraphNodeInput, type GraphDocument} from '../graph-document.ts';
import type {TextResourceContract} from '../text-resource.ts';
import {hostRequest, libraryWith, objectAddress} from './map-object-host.ts';
import type {LogicHostRequest} from '../graph-host-lock.ts';
import {addMount, mountDefinition} from './map-mounts.ts';
import {ensureLevelObject} from './map-level-objects.ts';
import {journeyCountdowns} from './map-dimension-countdown.ts';
import {vanillaDimensionChoices, vanillaDimensionName} from './map-vanilla-dimensions.ts';

export function dimensionZones(project: MapProject, dimensionId: string | null) {
    return project.zones.filter(zone => (project.native?.layouts.find(layout => layout.id === zone.layoutId)?.dimensionId ?? null) === dimensionId);
}
export function dimensionProject(project: MapProject, dimensionId: string | null): MapProject {
    const zones = dimensionZones(project, dimensionId),
        ids = new Set(zones.map(zone => zone.id));
    return {...project, zones, rooms: project.rooms.filter(room => ids.has(room.zoneId))};
}
export function dimensionName(project: MapProject, id: string): string {
    const dimension = project.native?.dimensions.find(row => row.id === id),
        reference = nativeObject(dimension?.fields.DimensionData),
        vanilla = nativeNumber(dimension?.fields.DimensionData);
    if (dimension && vanilla !== undefined) return vanillaDimensionName(vanilla, dimension.index);
    return String(project.native?.blocks.find(block => block.id === reference?.id)?.fields.name ?? dimension?.index ?? '');
}
export function renameDimension(project: MapProject, id: string, name: string): void {
    const dimension = project.native?.dimensions.find(row => row.id === id),
        reference = nativeObject(dimension?.fields.DimensionData),
        block = project.native?.blocks.find(block => block.id === reference?.id);
    if (!block) throw Error(t('authoringMessages.englisherrors.dimensionMissing'));
    block.fields.name = name.trim() || dimensionName(project, id);
}
/** A blank author-owned procedural layout, using native structural defaults only. */
export function addDimension(project: NativeMapProject, data: NativeGameData, name: string): string {
    const source = data.Dimension?.Blocks.find(block => block.persistentID === 2),
        fields: NativeBlock | null = source ? deepCopyForgeJson(source) : null,
        settings = nativeObject(fields?.DimensionData);
    if (!fields || !settings || settings.IsStaticDimension !== false) throw Error(t('authoringMessages.englisherrors.dimensionDefaults'));
    delete fields.persistentID;
    const id = 'dimension:' + crypto.randomUUID(),
        layoutId = 'layout:' + crypto.randomUUID(),
        zoneId = 'zone:' + crypto.randomUUID(),
        blockId = 'dimension-data:' + crypto.randomUUID();
    const index = nextDimensionIndex(project);
    fields.name = name;
    settings.LevelLayoutData = {$ref: 'layout', id: layoutId};
    settings.LinkedToLayer = 0;
    settings.ForbidTerminalsInDimension = false;
    project.native.blocks.push({id: blockId, type: 'Dimension', layoutId, fields});
    project.native.dimensions.push({id, index, fields: {Enabled: true, DimensionIndex: index, DimensionData: {$ref: 'block', id: blockId}}});
    project.native.layouts.push({id: layoutId, layer: 0, dimensionId: id, rootZoneId: zoneId, fields: {}});
    project.zones.push({id: zoneId, tags: [], enemies: [], layoutId, parentZoneId: null, entryDoorId: null, nativeFields: {}});
    return id;
}
function nextDimensionIndex(project: NativeMapProject): number {
    let index = 1;
    while (project.native.dimensions.some(row => row.index === index)) index++;
    return index;
}
/** 新建一个直接引用原版维度的维度：只写维度序号和原版块号，场地、天色和维度自带的事件跟游戏走；要改先「复制一份来改」
 *  （`ownDimensionSettings`）。只收原版关卡用过的现成场地（`vanillaDimensionChoices`）。 */
export function addVanillaDimension(project: NativeMapProject, data: NativeGameData, vanillaId: number): string {
    if (!vanillaDimensionChoices(data).some(row => row.id === vanillaId)) throw Error(t('authoringMessages.englisherrors.dimensionMissing'));
    const id = 'dimension:' + crypto.randomUUID(),
        index = nextDimensionIndex(project);
    project.native.dimensions.push({id, index, fields: {Enabled: true, DimensionIndex: index, DimensionData: vanillaId}});
    return id;
}
/** 原版静态 Dimension 块 14（`Dimension_Pouncer_Arena`，预制体 `Dimension_Pouncer_Arena_01`）：Enemy 46（扑击者）的 `ArenaDimensions=[14]`。 */

/** Refuse deletion while another owner still refers to this dimension. No silent retargeting. */
export function removeDimension(project: NativeMapProject, id: string): void {
    const dimension = project.native.dimensions.find(row => row.id === id);
    if (!dimension) throw Error(t('authoringMessages.englisherrors.dimensionMissing'));
    const layouts = project.native.layouts.filter(row => row.dimensionId === id),
        layoutIds = new Set(layouts.map(row => row.id));
    const zones = project.zones.filter(row => layoutIds.has(row.layoutId)),
        zoneIds = new Set(zones.map(row => row.id));
    const rooms = project.rooms.filter(row => zoneIds.has(row.zoneId)),
        roomIds = new Set(rooms.map(row => row.id)),
        doorIds = new Set(zones.flatMap(zone => (zone.entryDoorId ? [zone.entryDoorId] : [])));
    const blockRef = nativeObject(dimension.fields.DimensionData),
        blocks = project.native.blocks.filter(row => layoutIds.has(row.layoutId ?? '') || row.id === blockRef?.id);
    const triggerIds = new Set((project.triggerZones ?? []).filter(row => roomIds.has(row.roomId)).map(row => row.id));
    const deleted = new Set([id, ...layoutIds, ...zoneIds, ...roomIds, ...doorIds, ...blocks.map(row => row.id), ...triggerIds]);
    const references = (value: unknown): boolean =>
        typeof value === 'string'
            ? deleted.has(value)
            : Array.isArray(value)
              ? value.some(references)
              : isRecord(value)
                ? Object.values(value).some(references)
                : false;
    const remainingBlocks = project.native.blocks.filter(row => !blocks.includes(row)),
        remainingZones = project.zones.filter(row => !zoneIds.has(row.id));
    if (
        references([
            project.native.levelFields,
            ...remainingBlocks,
            ...remainingZones.map(zone => zone.nativeFields),
            ...project.native.dimensions.filter(row => row.id !== id),
            project.mounts,
            project.behaviors,
            project.zoneEvents
        ]) ||
        roomIds.has(extractionRoomId(project) ?? '')
    )
        throw Error(t('authoringMessages.mapDimensions.remove_objective_event_or_behavior_b612bd'));
    project.native.layouts = project.native.layouts.filter(row => !layoutIds.has(row.id));
    project.native.dimensions = project.native.dimensions.filter(row => row.id !== id);
    project.native.blocks = remainingBlocks;
    if (project.generation?.dimensions) delete project.generation.dimensions[id];
    project.zones = remainingZones;
    project.rooms = project.rooms.filter(row => !roomIds.has(row.id));
    project.doors = project.doors.filter(row => !doorIds.has(row.id));
    for (const pickup of project.pickups) pickup.candidateZoneIds = pickup.candidateZoneIds.filter(zoneId => !zoneIds.has(zoneId));
    project.pickups = project.pickups.filter(pickup => project.doors.some(door => door.keyId === pickup.id));
    for (const door of project.doors) if (door.power) door.power.candidateZoneIds = door.power.candidateZoneIds.filter(zoneId => !zoneIds.has(zoneId));
    project.triggerZones = (project.triggerZones ?? []).filter(row => !triggerIds.has(row.id));
    removeSystemObjectsOf(project, {roomIds: [...roomIds], zoneIds: [...zoneIds]});
    const objects = project.levelObjects.filter(
            row => deleted.has(row.target) || [...zoneIds].some(zoneId => row.target.startsWith('terminal:' + zoneId + ':'))
        ),
        objectIds = new Set(objects.map(row => row.id));
    if (project.mounts.some(row => objectIds.has(row.host))) throw Error(t('authoringMessages.mapDimensions.remove_behavior_attachments_first_e3d35f'));
    project.levelObjects = project.levelObjects.filter(row => !objectIds.has(row.id));
}

// ---- 维度旅程（合同 §4.2.7）：维度是空间，旅程是引用维度的定向连接。旅程不是另存的一份记录：
// 它就是宿主上的原版传送全队事件（`DimensionWarpTeam`，事件类型 8），由新增维度时的向导生成，关掉向导后
// 仍是终端指令、门事件或目标事件里一条普通效果，可以照常拆开修改。向导只在事件的效果身份
// （`fx/journey:<旅程 id>:<角色>/…`，和其它作者效果同一种 `fx/<id>/` 身份）里写下旅程 id 与角色，
// 返回方式因此随事件一起保存与重开，不需要第二个事实来源。

/** 四种返回方式：完成目标后返回、条件返回（维度里的设备）、限时（原版「全队闪入维度若干秒」，到时自动送回）、
 *  单向前进（必须有别的出路）。 */
const journeyReturnModes = ['objective', 'condition', 'timed', 'one-way'] as const;
export type JourneyReturnMode = (typeof journeyReturnModes)[number];
/** 限时返回的默认秒数：原版 R8E2 的沙漠闪入就是 60 秒。 */
export const journeyTimedDefault = 60;
/** 进入维度的宿主，都是已有的效果表：终端上新加的一条指令、区域入口门打开时、扫描完成时（区域入口门的扫描，
 *  或作者装的场景扫描）、有人第一次走进某个区域时（区域事件，翻译成普通行为）、有人第一次走进某个触发区时
 *  （触发区上挂的普通行为）、某个目标开始或完成时。 */
export type JourneyEntryHost =
    | {kind: 'terminal'; zoneId: string; command: string}
    | {kind: 'door'; zoneId: string}
    | {kind: 'scan'; zoneId: string; sceneScanId?: string}
    | {kind: 'zone-enter'; zoneId: string}
    /** 有人走进触发区：触发区只挂行为，向导给它挂一份普通行为（`behavior` 由调用方按触发区造好：
     *  进入触发 → 全体玩家 → 传送进维度，传送卡的 id 是给它的那个旅程身份）。 */
    | {kind: 'trigger-zone'; triggerZoneId: string; behavior: (nodeId: string, dimension: number) => GraphDocument}
    | {kind: 'objective'; objective: ObjectiveContext; phase: 'start' | 'complete'};
/** 一次向导的结果。`objective` 给「完成目标后返回」指名是哪个目标完成；`returnZoneId`/`returnCommand` 给
 *  「条件返回」指名维度里的哪个区域、终端上叫什么指令（区域缺省为维度的起始区域）；`seconds` 是限时返回的秒数；
 *  `landingZoneId` 是返回时落在出发维度的哪个区域（缺省是原版默认）。 */
export interface JourneyPlan {
    dimensionId: string;
    entry: JourneyEntryHost;
    mode: JourneyReturnMode;
    objective?: ObjectiveContext;
    returnZoneId?: string;
    returnCommand?: string;
    seconds?: number;
    landingZoneId?: string;
    /** 限时返回的进出提示，写在同一条闪入效果上：进入提示是闪入事件自己的提示，回来提示是同一效果里延迟闪入秒数的提示事件。
     *  留空的那条不写。 */
    hints?: {enter?: TextResourceContract; back?: TextResourceContract};
}
/** 回来落在哪的默认：`native` 不写区域号，交给原版（实测回到出发时站的位置）；`origin` 落回出发的区域。改这一个常量即可换默认。 */
export const journeyReturnLanding: 'native' | 'origin' = 'native';

/** 这个维度怎么来：`site` 是现成的异界场地（原版静态维度，一区一房）；`build` 是自己搭（原生生成：维度起点房加作者接上的房间）。 */
export const dimensionSpaceKinds = {site: 'static', build: 'native'} as const;
export type DimensionSpaceKind = keyof typeof dimensionSpaceKinds;
/** 新建维度时写下它的生成方式；与生成高级面板里的「空间类型」是同一个设置。自己搭的维度首区只放作者摆的起点房、
 *  不让游戏再扩房间（与生成高级面板里区域的「扩展数」同一个设置）：起点房多是转运井这类「全部／过渡」子类型，
 *  只有首区冻结为零扩展时导出才认得它的子类型（`map-native-rules.ts` 的 zone-subcomplex 规则）。 */
export function setDimensionSpace(project: MapProject, dimensionId: string, kind: DimensionSpaceKind): void {
    const generation = (project.generation ??= {});
    generation.dimensions = {...generation.dimensions, [dimensionId]: {...generation.dimensions?.[dimensionId], mode: dimensionSpaceKinds[kind]}};
    const root = project.native?.layouts.find(layout => layout.dimensionId === dimensionId)?.rootZoneId;
    if (kind === 'build' && root) generation.zones = {...generation.zones, [root]: {...generation.zones?.[root], expansionCount: 0}};
}

/** `eWardenObjectiveEventType.DimensionWarpTeam`（8）把全队传送到事件指名的维度；`DimensionFlashTeam`（7）闪入若干秒后自动送回。 */
const warpTeamEvent = 8,
    flashTeamEvent = 7;
const journeyRoles = '(enter-objective|enter-condition|enter-timed|enter-one-way|return)';
const journeyTag = new RegExp(`^fx/journey:([0-9a-f-]{36}):${journeyRoles}/`),
    zoneEffectTag = new RegExp(`^journey:([0-9a-f-]{36}):${journeyRoles}$`),
    // 触发区行为里传送卡的 id：卡 id 里不放冒号。
    behaviorNodeTag = new RegExp(`^journey-([0-9a-f-]{36})-${journeyRoles}$`);
/** 传送玩家卡：区域事件与触发区旅程都用它把全队传进维度。 */
const teleportCapability = 'forge.action.player.teleport';

/** 宿主在哪：终端指令、区域的某个时机、区域事件（有人走进区域）、触发区（`zoneId` 是它所在的区域）、目标事件表，或维度自带的事件。 */
export type JourneyHost =
    | {kind: 'terminal'; zoneId: string; command: string}
    | {kind: 'zone'; zoneId: string; trigger: string}
    | {kind: 'zone-event'; zoneId: string}
    | {kind: 'trigger-zone'; zoneId: string; triggerZoneId: string}
    | {kind: 'objective'; blockId: string; trigger: string}
    | {kind: 'dimension'; dimensionId: string | null};
/** 工程里的一条传送全队事件。`located` 是宿主所在的维度（`dimensionId` 为 null 即现实维度）；目标事件不属于
 *  任何空间，`located` 为 false。`target` 是它送去的维度：null 为现实维度，undefined 为认不出。闪入事件带 `seconds`。 */
export interface DimensionWarp {
    host: JourneyHost;
    located: {dimensionId: string | null} | false;
    target: string | null | undefined;
    seconds?: number;
    journey?: {id: string; role: string};
}

function layoutDimension(project: MapProject, layoutId: string | null | undefined): string | null {
    return project.native?.layouts.find(layout => layout.id === layoutId)?.dimensionId ?? null;
}
const zoneDimension = (project: MapProject, zoneId: string): string | null =>
    layoutDimension(project, project.zones.find(zone => zone.id === zoneId)?.layoutId);
/** 传送事件送去的维度：工程里区域号已解码成区域引用，维度就是那个区域所在布局的维度；静态维度与认不出的
 *  区域各自带着维度；都没有时按原版维度序号找。 */
function warpTarget(project: MapProject, event: NativeBlock): string | null | undefined {
    const local = nativeObject(event.LocalIndex),
        dimensions = project.native?.dimensions ?? [];
    if (local?.$ref === 'zone' && typeof local.id === 'string') {
        const id = local.id,
            zone = project.zones.find(row => row.id === id);
        return zone ? layoutDimension(project, zone.layoutId) : undefined;
    }
    if (local?.$ref === 'static-zone' && typeof local.id === 'string') {
        const id = local.id;
        return dimensions.some(row => row.id === id) ? id : undefined;
    }
    const index = local?.$ref === 'missing-zone' ? nativeNumber(local.dimension) : nativeNumber(event.DimensionIndex);
    return index === 0 ? null : dimensions.find(row => row.index === index)?.id;
}

/** 工程里全部传送全队事件，读的是已有原生事件索引（`collectNativeEvents`），不另写一份事件遍历。 */
export function dimensionWarps(project: MapProject): DimensionWarp[] {
    const native = project.native;
    if (!native) return [];
    const warps: DimensionWarp[] = [];
    const push = (entry: NativeEventEntry, host: JourneyHost, located: DimensionWarp['located']) => {
        const type = nativeNumber(entry.event.Type);
        if (type !== warpTeamEvent && type !== flashTeamEvent) return;
        const tag = nativeString(entry.event.authorId)?.match(journeyTag);
        warps.push({
            host,
            located,
            target: warpTarget(project, entry.event),
            ...(type === flashTeamEvent ? {seconds: nativeNumber(entry.event.Duration) ?? 0} : {}),
            ...(tag ? {journey: {id: tag[1], role: tag[2]}} : {})
        });
    };
    for (const entry of collectNativeEvents('LevelLayout', 0, {Zones: project.zones.map(zone => ({...zone.nativeFields, authorId: zone.id}))})) {
        const zoneId = entry.zoneId,
            zone = project.zones.find(row => row.id === zoneId);
        if (!zoneId || !zone) continue;
        const [, , field, terminal, , command] = entry.path;
        const host: JourneyHost =
            field === 'TerminalPlacements' || field === 'SpecificTerminalSpawnDatas'
                ? {
                      kind: 'terminal',
                      zoneId,
                      command:
                          nativeString(nativeObjects(nativeObjects(zone.nativeFields[field])[Number(terminal)]?.UniqueCommands)[Number(command)]?.Command) ?? ''
                  }
                : {kind: 'zone', zoneId, trigger: String(field)};
        push(entry, host, {dimensionId: zoneDimension(project, zoneId)});
    }
    // 行为里的传送（区域事件的效果、触发区上的传送卡）：目标是维度号，身份里同样带旅程 id 与角色。
    const pushBehavior = (host: JourneyHost & {zoneId: string}, index: number, tag: RegExpMatchArray | null) =>
        warps.push({
            host,
            located: {dimensionId: zoneDimension(project, host.zoneId)},
            target: index === 0 ? null : native.dimensions.find(dimension => dimension.index === index)?.id,
            ...(tag ? {journey: {id: tag[1], role: tag[2]}} : {})
        });
    // 区域事件里的「传送进维度」是翻译成行为的效果，不在原版事件表里。
    for (const row of project.zoneEvents ?? [])
        for (const effect of row.effects)
            if (effect.action === 'dimension-warp')
                pushBehavior({kind: 'zone-event', zoneId: row.zoneId}, effect.dimension ?? 0, effect.id.match(zoneEffectTag));
    // 触发区上挂的行为：向导写的那张传送卡带着旅程身份；作者另接的、填了维度的传送卡照样算一条传送。
    for (const mount of project.mounts ?? []) {
        const host = project.levelObjects?.find(row => row.id === mount.host);
        const trigger = host?.category === 'trigger_zone' ? project.triggerZones?.find(row => row.id === host.target) : undefined,
            room = trigger && project.rooms.find(row => row.id === trigger.roomId);
        if (!trigger || !room) continue;
        for (const node of mountDefinition(project, mount.behavior)?.document.graph.nodes ?? []) {
            const index = node.capabilityId === teleportCapability ? nativeNumber(node.inputs?.dimension) : undefined;
            if (index !== undefined)
                pushBehavior({kind: 'trigger-zone', zoneId: room.zoneId, triggerZoneId: trigger.id}, index, node.id.match(behaviorNodeTag));
        }
    }
    for (const block of native.blocks) {
        if (block.type === 'WardenObjective')
            for (const entry of collectNativeEvents('WardenObjective', 0, block.fields))
                push(entry, {kind: 'objective', blockId: block.id, trigger: String(entry.path[0])}, false);
        if (block.type === 'Dimension') {
            const owner = native.dimensions.find(row => nativeObject(row.fields.DimensionData)?.id === block.id)?.id ?? null;
            for (const entry of collectNativeEvents('Dimension', 0, block.fields)) push(entry, {kind: 'dimension', dimensionId: owner}, {dimensionId: owner});
        }
    }
    return warps;
}

/** 一条旅程：进入事件（角色 `enter-<返回方式>`）与返回事件（角色 `return`）按旅程 id 归在一起。
 *  `dimensionId` 是进入事件送去的维度，`origin` 是进入事件的宿主所在的维度（返回要回到这里）。 */
export interface DimensionJourney {
    id: string;
    mode: JourneyReturnMode | null;
    dimensionId: string | null | undefined;
    origin: string | null | undefined;
    entries: DimensionWarp[];
    returns: DimensionWarp[];
}
export function dimensionJourneys(project: MapProject, warps = dimensionWarps(project)): DimensionJourney[] {
    const journeys = new Map<string, DimensionJourney>();
    for (const warp of warps) {
        if (!warp.journey) continue;
        const row = journeys.get(warp.journey.id) ?? {id: warp.journey.id, mode: null, dimensionId: undefined, origin: undefined, entries: [], returns: []};
        if (warp.journey.role === 'return') row.returns.push(warp);
        else {
            row.entries.push(warp);
            row.mode ??= warp.journey.role.slice('enter-'.length) as JourneyReturnMode;
        }
        journeys.set(warp.journey.id, row);
    }
    // 目标事件不属于任何空间，但目标层都在现实维度里：从目标进入的旅程从现实出发。
    return [...journeys.values()].map(row => {
        const entry = row.entries[0];
        return {...row, dimensionId: entry?.target, origin: entry ? (entry.located === false ? null : entry.located.dimensionId) : undefined};
    });
}

const journeyProblemCodes = [
    'entry-missing',
    'entry-target',
    'timed-seconds',
    'countdown-seconds',
    'return-missing',
    'return-target',
    'return-host',
    'dead-end'
] as const;
type JourneyProblemCode = (typeof journeyProblemCodes)[number];
/** 旅程问题。缺必要引用的阻止游戏包导出（§4.2.7）；`blocking` 为 false 的只是提示（§1.1「不替作者做主」）：
 *  单向进入后没有出路、返回事件挂在别的宿主上（例如返回终端不在维度里），都是作者的取舍，游戏照样加载。
 *  `zoneId` 是能定位到的宿主区域。 */
interface JourneyProblem {
    journeyId: string;
    code: JourneyProblemCode;
    blocking: boolean;
    dimensionId: string | null | undefined;
    zoneId: string | null;
    /** `countdown-seconds`：闪入秒数与倒计时起始值各是多少。 */
    seconds?: number;
    start?: string;
}
const hintCodes: ReadonlySet<JourneyProblemCode> = new Set(['dead-end', 'return-host', 'countdown-seconds']);
const hostZone = (host: JourneyHost | undefined): string | null => (host && 'zoneId' in host ? host.zoneId : null);
/** 单向前进的维度有没有明确的后续：撤离点在这个维度里，或维度里有别的宿主把玩家传送走。目标事件不算：
 *  目标本身可能在玩家已经回不去的维度里完成，不能证明这里有出路。没有只给提示。 */
function dimensionHasWayOut(project: MapProject, dimensionId: string, warps = dimensionWarps(project)): boolean {
    {
        const room = project.rooms.find(row => row.id === extractionRoomId(project));
        if (room && zoneDimension(project, room.zoneId) === dimensionId) return true;
    }
    return warps.some(warp => isOnwardWarp(warp, dimensionId));
}
/** 从这个维度出去、不会自动送回的传送（闪入到时会送回原处，不算出路）。 */
export const isOnwardWarp = (warp: DimensionWarp, dimensionId: string): boolean =>
    warp.seconds === undefined &&
    warp.target !== undefined &&
    warp.target !== dimensionId &&
    warp.located !== false &&
    warp.located.dimensionId === dimensionId;
export function dimensionJourneyProblems(project: MapProject): JourneyProblem[] {
    const warps = dimensionWarps(project),
        countdowns = journeyCountdowns(project),
        problems: JourneyProblem[] = [];
    for (const journey of dimensionJourneys(project, warps)) {
        const report = (code: JourneyProblemCode, host = journey.entries[0]?.host ?? journey.returns[0]?.host) =>
            problems.push({journeyId: journey.id, code, blocking: !hintCodes.has(code), dimensionId: journey.dimensionId, zoneId: hostZone(host)});
        if (!journey.entries.length) {
            report('entry-missing');
            continue;
        }
        const target = journey.dimensionId;
        if (typeof target !== 'string' || journey.entries.some(entry => entry.target !== target)) {
            report('entry-target');
            continue;
        }
        if (journey.mode === 'one-way') {
            if (!dimensionHasWayOut(project, target, warps)) report('dead-end');
            continue;
        }
        // 限时：进入就是闪入，秒数到了原版自动送回，不需要返回事件；秒数必须大于 0。
        if (journey.mode === 'timed') {
            if (journey.entries.some(entry => !(entry.seconds! > 0))) report('timed-seconds');
            // 顶部倒计时的起始值跟着闪入秒数；作者在行为里改成别的数只提醒，导出照常。
            const seconds = journey.entries[0]!.seconds!;
            for (const row of countdowns.filter(item => item.journeyId === journey.id && item.start !== seconds))
                problems.push({
                    journeyId: journey.id,
                    code: 'countdown-seconds',
                    blocking: false,
                    dimensionId: journey.dimensionId,
                    zoneId: hostZone(journey.entries[0]!.host),
                    seconds,
                    start: JSON.stringify(row.start ?? null)
                });
            continue;
        }
        if (!journey.returns.length) {
            report('return-missing');
            continue;
        }
        for (const back of journey.returns) {
            if (back.target !== journey.origin) report('return-target', back.host);
            const host = journey.mode === 'objective' ? back.host.kind === 'objective' : back.located !== false && back.located.dimensionId === target;
            if (!host) report('return-host', back.host);
        }
    }
    return problems;
}
export function journeyProblemText(project: MapProject, problem: JourneyProblem): string {
    return t('mapShell.journey.problem.' + problem.code, {
        dimension: typeof problem.dimensionId === 'string' ? dimensionName(project, problem.dimensionId) : t('mapShell.realityDimension'),
        seconds: problem.seconds,
        start: problem.start
    });
}
/** 游戏包导出前的旅程检查：任一旅程缺必要引用就整份拒绝，列出全部阻断问题；提示不拦导出。 */
export function assertDimensionJourneys(project: MapProject): void {
    const problems = dimensionJourneyProblems(project).filter(problem => problem.blocking);
    if (problems.length)
        throw Error(
            t('mapShell.journey.exportRefused', {level: project.name, problems: problems.map(problem => journeyProblemText(project, problem)).join('; ')})
        );
}

/** 向导生成一条旅程：`源宿主 → 触发 → 全队 → 传送 → 目标维度的起点 → 返回或后续`。全部写成宿主上的原版事件，
 *  一次原生编辑提交；调用方把它和新建维度放进同一个 `store.change`，是一条撤销记录。返回新旅程的 id。 */
export function addDimensionJourney(project: NativeMapProject, data: NativeGameData, plan: JourneyPlan): string {
    validateNativeAuthoring(project);
    const dimension = project.native.dimensions.find(row => row.id === plan.dimensionId);
    if (!dimension) throw Error(t('mapShell.journey.dimensionMissing'));
    if (!journeyReturnModes.includes(plan.mode)) throw Error(t('mapShell.journey.modeMissing'));
    // 入口在维度里面、返回终端在维度外面都是合法的原版传送，只在向导里提示；没有入口门的区域（布局的起始区域）
    // 没有门可开，开门事件永远不会触发，所以拒绝。
    const entry = plan.entry,
        trigger = entry.kind === 'trigger-zone' ? project.triggerZones?.find(row => row.id === entry.triggerZoneId) : undefined;
    if (entry.kind === 'trigger-zone' && !trigger) throw Error(t('mapShell.journey.triggerZoneMissing'));
    const entryZoneId =
            entry.kind === 'objective' ? null : entry.kind === 'trigger-zone' ? project.rooms.find(room => room.id === trigger!.roomId)?.zoneId : entry.zoneId,
        entryZone = entryZoneId ? project.zones.find(zone => zone.id === entryZoneId) : null;
    if ((entry.kind === 'door' || (entry.kind === 'scan' && !entry.sceneScanId)) && !entryZone?.parentZoneId) throw Error(t('mapShell.journey.entryNoDoor'));
    // 原版闪入只能写进原版事件表；「走进区域」是翻译成行为的区域事件，那里的闪入没有秒数。
    if (plan.mode === 'timed' && (entry.kind === 'zone-enter' || entry.kind === 'trigger-zone')) throw Error(t('mapShell.journey.timedNeedsEvent'));
    const returnZoneId =
        plan.mode === 'condition'
            ? (plan.returnZoneId ?? project.native.layouts.find(layout => layout.dimensionId === plan.dimensionId)?.rootZoneId ?? '')
            : '';
    if (plan.mode === 'objective' && !plan.objective) throw Error(t('mapShell.journey.objectiveMissing'));
    const id = crypto.randomUUID(),
        effect = (role: string) => `journey:${id}:${role}`;
    const view = createNativeEditingView(project, data),
        draft = deepCopyForgeJson(view);
    const host: NativeEventHost | null =
        entry.kind === 'terminal'
            ? {kind: 'terminal', zoneId: entry.zoneId, command: entry.command, terminalIndex: 0}
            : entry.kind === 'door' || entry.kind === 'scan' || entry.kind === 'objective'
              ? entry
              : null;
    const origin = host ? hostOrigin(draft, data, host) : zoneBinding(draft, entryZone?.id ?? '');
    const enter = {
        ...(plan.mode === 'timed' ? dimensionFlashOptions(dimension.index, plan.seconds!, plan.hints) : {action: 'dimension-warp', dimension: dimension.index}),
        effectId: effect('enter-' + plan.mode),
        project
    };
    if (host?.kind === 'terminal') host.terminalIndex = commandTerminal(draft, data, origin.layoutId, origin.index, host.command.trim());
    if (host) writeHostEvents(draft, data, host, origin, enter);
    // 返回送回进入时的那个维度（宿主所在布局的维度），不固定写现实维度；落在哪个区域由作者选，缺省交给原版。
    const back = (layout: {layer: number}) => {
        const landing = plan.landingZoneId ? zoneBinding(draft, plan.landingZoneId) : null;
        if (landing && (landing.dimension !== origin.dimension || landing.layer !== layout.layer)) throw Error(t('mapShell.journey.landingZoneInvalid'));
        return {action: 'dimension-warp', dimension: origin.dimension, effectId: effect('return'), project, ...(landing ? {landingZone: landing.index} : {})};
    };
    if (plan.mode === 'objective')
        appendObjectiveEvents(
            draft,
            data,
            plan.objective!,
            'EventsOnGotoWin',
            controlEvents(draft, data, origin.layoutId, {...back(origin), zoneIndex: origin.index, layer: origin.layer})
        );
    if (plan.mode === 'condition') {
        const device = zoneBinding(draft, returnZoneId),
            command = (plan.returnCommand ?? '').trim();
        addTerminalCommand(draft, data, device.layoutId, {
            ...back(device),
            zoneIndex: device.index,
            layer: device.layer,
            command,
            terminalIndex: commandTerminal(draft, data, device.layoutId, device.index, command)
        });
    }
    Object.assign(project, submitNativeEdit(project, view, draft, data));
    // 走进区域：区域事件「有人第一次进入这个区域」，效果是普通的「传送进维度」，导出时和作者手配的区域事件一样翻译。
    if (entry.kind === 'zone-enter')
        (project.zoneEvents ??= []).push({
            id: crypto.randomUUID(),
            zoneId: entry.zoneId,
            timing: 'zone-enter',
            effects: [{id: effect('enter-' + plan.mode), action: 'dimension-warp', delay: 0, dimension: dimension.index}]
        });
    // 走进触发区：触发区上挂一份普通行为，和作者自己挂的行为一样能在行为编辑器里拆开修改。
    // 触发区改成只认玩家（与「触发区刷怪」快捷操作相同），敌人走进来不会把全队传走。
    if (entry.kind === 'trigger-zone') {
        const zone = project.triggerZones!.find(row => row.id === entry.triggerZoneId)!;
        zone.who = 'player';
        const {library, behaviorId} = libraryWith(project, entry.behavior(`journey-${id}-enter-${plan.mode}`, dimension.index));
        project.behaviors = library;
        addMount(project, behaviorId, ensureLevelObject(project, {category: 'trigger_zone', target: zone.id, name: zone.name}).id);
    }
    return id;
}
/** 能当「扫描完成时」入口的扫描：有入口门的区域的门扫描，和作者在区域里装的场景扫描。 */
export function journeyScans(project: NativeMapProject, data: NativeGameData): {zoneId: string; sceneScanId?: string}[] {
    const view = createNativeEditingView(project, data);
    const scenes = sceneScans(view, data).flatMap(row => {
        const zoneId = Object.entries(view.bindings.zones).find(
            ([, zone]) => zone.index === row.zoneIndex && view.bindings.layouts[zone.layoutId]?.id === row.layoutId
        )?.[0];
        return zoneId && row.placement.authorId ? [{zoneId, sceneScanId: row.placement.authorId}] : [];
    });
    return [...project.zones.filter(zone => zone.parentZoneId).map(zone => ({zoneId: zone.id})), ...scenes];
}

/** 「走进触发区」进入维度时那份行为挂在哪个触发区：宿主请求（`hostedDocument` 用它做出锁定触发卡的空行为）。 */
export function triggerZoneHostRequest(project: MapProject, triggerZoneId: string): LogicHostRequest {
    const zone = project.triggerZones?.find(row => row.id === triggerZoneId);
    if (!zone) throw Error(t('mapShell.journey.triggerZoneMissing'));
    const spec = {category: 'trigger_zone' as const, target: zone.id, name: zone.name},
        located = objectAddress(project, spec);
    if ('reason' in located) throw Error(located.reason);
    return hostRequest(spec, located.address);
}
/** 进入维度的那份行为：在触发区的空行为（`hosted`）上接好：进入触发（只算第一次）→ 全体玩家 → 传送卡填上维度、不填位置，
 *  每名玩家落在那个维度给他的落点上（与区域事件的「传送进维度」同一张卡）。`nodeId` 带着旅程身份。旅程向导与 `dimension.addJourney` 共用。 */
export function triggerWarpBehavior(hosted: GraphDocument, nodeId: string, dimension: number): GraphDocument {
    let document = readGraphDocument(deepCopyForgeJson(hosted));
    const trigger = document.layout.host!.trigger;
    document.graph.nodes.find(node => node.id === trigger)!.gate = {once: true};
    document = addGraphNode(document, 'forge.selector.target.players', '', 'Team', {x: 420, y: 220});
    document = addGraphNode(document, 'forge.action.player.teleport', '', nodeId, {x: 740, y: 80});
    document = setGraphNodeInput(document, nodeId, 'dimension', dimension);
    document = connectGraphNodes(document, {from: {node: trigger, port: 'next'}, to: {node: nodeId, port: 'in'}});
    document = connectGraphNodes(document, {from: {node: 'Team', port: 'targets'}, to: {node: nodeId, port: 'players'}});
    return pinGraphBindings(document);
}
