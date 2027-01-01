import type {ForgeGraphEdge, JsonValue} from '../contracts.ts';
import {graphDocumentRevision, type GraphDocument} from '../graph-document.ts';
import {buildSystemBehavior, type SystemBehaviorNode} from '../system-behavior.ts';
import {ticksFromSeconds} from '../tick-time.ts';
import {customSoundKey, type CustomSound} from '../custom-sound.ts';
import type {AuthorAudioReference} from '../resource-contracts.ts';
import {
    mapObjectDoorAddress,
    mapObjectLevelZoneAddress,
    mapObjectLevelZoneResource,
    mapObjectTerminalAddresses,
    type MapObjectAddressSource
} from './map-object-address.ts';
import type {MapWaveResource} from './map-wave-resources.ts';
import {zoneTitle} from './map-zone-alias.ts';
import {nativeSingleMax} from '../native-single.ts';
import type {MapProject} from './map-types.ts';
import {terminalCommandProblem, type ControlEventOptions} from './map-native-commands.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {hashResourceContent} from '../resource-schema.ts';
import {objectiveReference} from './map-native-objective-context.ts';
import {readTextResource, type TextResourceContract} from '../text-resource.ts';
import {isFiniteNumber, deepCopyForgeJson} from '../json.ts';

// 区域事件里原版事件表给不了完整效果的时机：有人第一次进入这个区域（原版的进入区域表只收声音、噪音、提示），
// 这个区域的终端上输入任意或指定指令、有人登录终端、读取终端日志。作者在同一张区域事件列表里、用同一份
// 效果菜单配置它们；导出时每一行在这里翻译成一张普通的地图行为图，走和作者手画的行为同一条编译闸门，挂在整关上。
// 这里只放基础效果，更复杂的组合交给行为编辑器。
//
// 挂在整关、再在图里按「触发的终端 / 区域属于这个区域」过滤：终端的对象地址不带关卡作用域，挂到地址上
// 就要参与跨关地址检查；而按整关挂载、在图里比较对象，计划只会在这一关派发。

/** 一条区域事件里的一个效果：效果菜单里能翻译成卡片的那几种，字段只存翻译要用的值。 */
export interface MapZoneEffect {
    id: string;
    action: MapZoneEffectAction;
    /** 触发后等几秒再执行。 */
    delay: number;
    /** 同时显示给全队的一行提示；`message` 效果本身就是这行字。 */
    message?: TextResourceContract;
    /** 游戏声音编号；`audio` 是作者自己的音频（工程 `audio` 里的一段）。 */
    sound?: number;
    audio?: AuthorAudioReference;
    dialogue?: number;
    /** 开门、解锁、锁门的目标区域：与事件区域同一张布局里的区域序号。 */
    targetZone?: number;
    layer?: number;
    dimension?: number;
    /** 惊动敌人：从触发的那个人身上发出的噪音半径（米），`radiusMin` 以内不算。 */
    radius?: number;
    radiusMin?: number;
    /** 执行前要求的关卡开关状态（原版 `WorldEventConditionPair`）。 */
    when?: {index: number; on: boolean};
    enabled?: boolean;
    fogId?: number;
    transition?: number;
    waveResource?: {host: string; ordinal: number};
}
export interface MapZoneEvent {
    id: string;
    zoneId: string;
    timing: MapZoneEventTiming;
    /** 只在输入这条指令时触发；不写就是这个区域里的任何指令。 */
    command?: string;
    effects: MapZoneEffect[];
}

interface TimingDefinition {
    id: string;
    capabilityId: string;
    label: string;
    /** 「属于这个区域」怎么认：`zone` 由触发卡选的区域认（离开用带出的区域筛），`terminal` 把带出的终端与这个区域的终端逐个比较。 */
    scope: 'zone' | 'terminal';
    /** 触发卡带出的「是谁」：惊动敌人的噪音从这个人身上发出，角色台词也由这个人说。 */
    actor: string;
    /** 只在这个布尔输出为真时算数（登录终端：`active` 为真是登录，为假是退出）。 */
    when?: string;
    /** 只执行第一次：进入区域对每个玩家、每次走进来都会报，和原版一样只在第一次有人进来时执行。 */
    once?: true;
}
/** 区域里的玩家、敌人事件没有列进来：入口安全门没有锁、也不会被打破，撬锁与破门在它身上不会发生；
 *  门的其余时机原版事件表就有，完整效果菜单在那里用。 */
export const zoneEventTimings = [
    {id: 'zone-enter', capabilityId: 'forge.trigger.map.zone_entered', label: 'mapNativeAudio.timingZoneEnter', scope: 'zone', actor: 'player', once: true},
    {id: 'zone-enter-each', capabilityId: 'forge.trigger.map.zone_entered', label: 'mapNativeAudio.timingZoneEnterEach', scope: 'zone', actor: 'player'},
    {id: 'zone-leave', capabilityId: 'forge.trigger.map.zone_entered', label: 'mapNativeAudio.timingZoneLeave', scope: 'zone', actor: 'player'},
    {
        id: 'terminal-command',
        capabilityId: 'forge.trigger.interaction.terminal_command',
        label: 'mapNativeAudio.timingTerminalCommand',
        scope: 'terminal',
        actor: 'actor'
    },
    {
        id: 'terminal-login',
        capabilityId: 'forge.trigger.interaction.terminal_session',
        label: 'mapNativeAudio.timingTerminalLogin',
        scope: 'terminal',
        actor: 'actor',
        when: 'active'
    },
    {
        id: 'terminal-log-read',
        capabilityId: 'forge.trigger.interaction.terminal_log_read',
        label: 'mapNativeAudio.timingTerminalLogRead',
        scope: 'terminal',
        actor: 'actor'
    }
] as const satisfies readonly TimingDefinition[];
export type MapZoneEventTiming = (typeof zoneEventTimings)[number]['id'];
/** 所有快捷效果都编译成目录已有动作；区域实体与波次资源沿用对象地址、波次宿主。 */
export const zoneEventActions = [
    'sound',
    'dialogue',
    'message',
    'noise',
    'open-door',
    'unlock-door',
    'lock-door',
    'dimension-warp',
    'clear-dimension',
    'lights-on',
    'lights-off',
    'lights-zone',
    'lights-zone-toggle',
    'fog',
    'start-wave',
    'complete-objective'
] as const;
type MapZoneEffectAction = (typeof zoneEventActions)[number];
export const zoneEventTiming = (id: string): TimingDefinition | undefined => zoneEventTimings.find(row => row.id === id);
const doorActions: Partial<Record<MapZoneEffectAction, {capabilityId: string; parameters: Record<string, JsonValue>}>> = {
    'open-door': {capabilityId: 'forge.action.map.door_open', parameters: {operation: 'open', bypass_policy: 'force'}},
    // 原版事件 2：解除进度条件后保留门自己的扫描链，不能直接写 Unlock 状态跳过扫描。
    'unlock-door': {capabilityId: 'forge.action.map.door_lock', parameters: {operation: 'unlock'}},
    'lock-door': {capabilityId: 'forge.action.map.door_lock', parameters: {operation: 'lock'}}
};
/** 触发卡带出的区域坐标里层的写法，按导出绑定的层号取。 */
const zoneLayerNames = ['main', 'secondary', 'third'];
/** 新加的惊动敌人效果默认的外圈，与原版进入区域噪音的默认值一致。 */
export const noiseRadiusDefault = 50;
/** 噪音半径（米）：外圈是游戏可保存的有限正数，内圈不大于外圈。 */
const noiseRadiusValid = (radius: number | undefined, radiusMin: number | undefined) =>
    isFiniteNumber(radius) &&
    radius > 0 &&
    radius <= nativeSingleMax &&
    (radiusMin === undefined || (Number.isFinite(radiusMin) && radiusMin >= 0 && radiusMin <= radius));

/** 工程里这张列表的问题，一行一个字段路径；空表就是没问题。 */
export function zoneEventIssues(project: MapProject): string[] {
    const rows = project.zoneEvents;
    if (rows === undefined) return [];
    if (!Array.isArray(rows)) return ['zoneEvents must be an array'];
    const issues: string[] = [],
        ids = new Set<string>();
    rows.forEach((row, index) => {
        const path = `zoneEvents[${index}]`;
        if (!row || typeof row.id !== 'string' || !row.id || ids.has(row.id)) {
            issues.push(path + '.id');
            return;
        }
        ids.add(row.id);
        const zone = project.zones.find(candidate => candidate.id === row.zoneId),
            timing = zoneEventTiming(row.timing);
        if (!zone) issues.push(path + '.zoneId');
        if (!timing) issues.push(path + '.timing');
        if (
            row.command !== undefined &&
            (row.timing !== 'terminal-command' ||
                typeof row.command !== 'string' ||
                row.command !== row.command.trim() ||
                terminalCommandProblem(row.command) !== null)
        )
            issues.push(path + '.command');
        if (!Array.isArray(row.effects) || !row.effects.length) {
            issues.push(path + '.effects');
            return;
        }
        row.effects.forEach((effect, effectIndex) => {
            const at = `${path}.effects[${effectIndex}]`;
            if (!zoneEventActions.includes(effect?.action)) issues.push(at + '.action');
            if (!(isFiniteNumber(effect.delay) && effect.delay >= 0 && effect.delay <= nativeSingleMax)) issues.push(at + '.delay');
            if (effect.action === 'message' && effect.message === undefined) issues.push(at + '.message');
            if (effect.message !== undefined)
                try {
                    readTextResource(effect.message);
                } catch {
                    issues.push(at + '.message');
                }
            if (effect.action === 'complete-objective' && (!Number.isInteger(effect.layer) || !zoneLayerNames[effect.layer!])) issues.push(at + '.layer');
            else if (
                effect.action === 'complete-objective' &&
                project.native &&
                ((effect.layer === 1 && project.native.levelFields.SecondaryLayerEnabled !== true) ||
                    (effect.layer === 2 && project.native.levelFields.ThirdLayerEnabled !== true) ||
                    !objectiveReference(project.native.levelFields, {layer: effect.layer as 0 | 1 | 2}))
            )
                issues.push(at + '.layer');
            if (
                effect.action === 'sound' &&
                !(effect.audio
                    ? effect.sound === undefined &&
                      (project.audio ?? []).some(sound => sound.reference.id === effect.audio!.id && sound.reference.revision === effect.audio!.revision)
                    : Number.isInteger(effect.sound) && effect.sound! > 0 && effect.sound! <= 0xffffffff)
            )
                issues.push(at + '.sound');
            if (effect.action === 'dialogue' && !(Number.isInteger(effect.dialogue) && effect.dialogue! > 0)) issues.push(at + '.dialogue');
            if (
                effect.action === 'fog' &&
                (!Number.isSafeInteger(effect.fogId) || effect.fogId! <= 0 || !Number.isFinite(effect.transition) || effect.transition! < 0)
            )
                issues.push(at + '.fog');
            if (
                effect.action === 'start-wave' &&
                (!effect.waveResource ||
                    typeof effect.waveResource.host !== 'string' ||
                    !effect.waveResource.host ||
                    !Number.isSafeInteger(effect.waveResource.ordinal) ||
                    effect.waveResource.ordinal < 0)
            )
                issues.push(at + '.wave');
            if (effect.action in doorActions && !(Number.isInteger(effect.targetZone) && effect.targetZone! > 0)) issues.push(at + '.targetZone');
            if (effect.action === 'dimension-warp' && !(Number.isInteger(effect.dimension) && effect.dimension! >= 0 && effect.dimension! <= 20))
                issues.push(at + '.dimension');
            if (effect.action === 'noise' && !noiseRadiusValid(effect.radius, effect.radiusMin)) issues.push(at + '.radius');
            if (effect.transition !== undefined && (!Number.isFinite(effect.transition) || effect.transition < 0)) issues.push(at + '.transition');
            if (
                (effect.action === 'lights-zone' || effect.action === 'lights-zone-toggle') &&
                !(Number.isInteger(effect.targetZone) && effect.targetZone! >= 0)
            )
                issues.push(at + '.targetZone');
            if (effect.when && !(Number.isInteger(effect.when.index) && effect.when.index >= 0 && effect.when.index < 16)) issues.push(at + '.when');
        });
    });
    return issues;
}

/** 只导出原版数据表时这些时机没有地方放：点名拒绝，而不是导出一份悄悄丢掉它们的关卡。 */
export function assertZoneEventPackageExport(project: MapProject): void {
    if (project.zoneEvents?.length) throw Error(t('mapNativeAudio.zoneEventPackageOnly', {name: project.name}));
}

/** 把选中的自定义声音带进工程：已带的原样留着；新加一段时先丢掉工程里已经没有区域事件效果在用它的声音。 */
export function carryZoneSound(project: Pick<MapProject, 'zoneEvents' | 'audio'>, sound: CustomSound): void {
    const key = customSoundKey(sound.reference),
        carried = project.audio ?? [];
    if (carried.some(row => customSoundKey(row.reference) === key)) return;
    const used = new Set(
        (project.zoneEvents ?? []).flatMap(row =>
            row.effects.flatMap(effect => (effect.action === 'sound' && effect.audio ? [customSoundKey(effect.audio)] : []))
        )
    );
    project.audio = [...carried.filter(row => used.has(customSoundKey(row.reference))), deepCopyForgeJson(sound)];
}

/** 效果菜单填好的一个效果存成区域事件里的效果：只留这种效果用得到的值；作者自定义声音只存引用，整段由调用方带进工程 `audio`。 */
export function zoneEffectFromOptions(options: ControlEventOptions): MapZoneEffect {
    const action = zoneEventActions.find(row => row === options.action);
    if (!action) throw Error(t('mapNativeAudio.zoneEventEffectUnsupported', {name: t('mapNativeAudio.zoneEvents'), action: options.action}));
    const effect: MapZoneEffect = {id: options.effectId ?? crypto.randomUUID(), action, delay: options.delay ?? 0};
    if (options.message !== undefined) effect.message = readTextResource(options.message);
    if (action === 'sound') {
        if (options.audioClip) {
            if (!options.audioSource) throw Error(t('logic.soundSource.chooseAgain'));
            effect.audio = {...deepCopyForgeJson(options.audioClip.reference), source: options.audioSource};
        } else if (options.soundId) effect.sound = options.soundId;
    }
    if (action === 'dialogue' && options.dialogueId) effect.dialogue = options.dialogueId;
    if (action in doorActions) effect.targetZone = options.targetZone ?? options.zoneIndex;
    if (action === 'complete-objective') effect.layer = options.layer ?? 0;
    if (action === 'dimension-warp') effect.dimension = options.dimension ?? 0;
    if (action === 'noise') {
        effect.radius = options.noiseRadius ?? noiseRadiusDefault;
        effect.radiusMin = options.noiseRadiusMin ?? 0;
    }
    if (action === 'lights-zone' || action === 'lights-zone-toggle') {
        effect.targetZone = options.targetZone ?? options.zoneIndex;
        effect.enabled = options.enabled === true;
        if (action === 'lights-zone') effect.transition = options.seconds ?? 0;
    }
    if (action === 'fog') {
        if (options.fog) throw Error(t('authoringMessages.mapZoneEvents.choose_a_vanilla_fog_preset_b39cdf'));
        effect.fogId = options.fogId;
        effect.transition = options.fogTransition ?? 3;
    }
    if (action === 'start-wave') {
        if (!options.waveResource) throw Error(t('authoringMessages.mapZoneEvents.choose_a_wave_from_this_b9c882'));
        effect.waveResource = {...options.waveResource};
    }
    if (options.when) effect.when = {...options.when};
    // 和工程校验同一套规则，只是在作者保存的那一刻用能看懂的话说出来。
    if (action === 'message' && !effect.message) throw Error(t('mapNativeCommands.messageRequired'));
    if (action === 'sound' && !effect.sound && !effect.audio) throw Error(t('mapNativeAudio.zoneEventSoundRequired'));
    if (action === 'dialogue' && !effect.dialogue) throw Error(t('mapNativeAudio.zoneEventDialogueRequired'));
    if (action in doorActions && !(effect.targetZone! > 0)) throw Error(t('mapNativeAudio.zoneEventDoorRequired'));
    if (action === 'noise' && !noiseRadiusValid(effect.radius, effect.radiusMin)) throw Error(t('mapNativeAudio.zoneEventNoiseRadius'));
    return effect;
}
/** 反过来：把存下的效果摊回效果菜单编辑。 */
export function zoneEffectOptions(effect: MapZoneEffect, project: MapProject, zoneIndex: number): ControlEventOptions {
    const clip = effect.audio ? (project.audio ?? []).find(row => customSoundKey(row.reference) === customSoundKey(effect.audio!)) : undefined;
    return {
        effectId: effect.id,
        zoneIndex,
        project,
        action: effect.action,
        delay: effect.delay,
        message: effect.message === undefined ? undefined : readTextResource(effect.message),
        soundId: effect.sound,
        audioClip: clip,
        audioSource: effect.audio?.source,
        dialogueId: effect.dialogue,
        targetZone: effect.targetZone,
        layer: effect.layer,
        dimension: effect.dimension,
        noiseRadius: effect.radius,
        noiseRadiusMin: effect.radiusMin,
        when: effect.when && {...effect.when},
        enabled: effect.enabled,
        seconds: effect.transition,
        fogId: effect.fogId,
        fogTransition: effect.transition,
        waveResource: effect.waveResource && {...effect.waveResource}
    };
}

/** 一行区域事件翻译成的行为图。区域的坐标、门与终端地址都读这一关导出时的绑定，所以区域改号、
 *  门或终端增删后导出的图跟着变，工程里不存第二份地址。 */
export async function zoneEventDocument(source: MapObjectAddressSource, row: MapZoneEvent, resources: readonly MapWaveResource[] = []): Promise<GraphDocument> {
    const timing = zoneEventTiming(row.timing);
    if (!timing) throw Error(t('mapNativeAudio.zoneEventTimingUnknown', {timing: row.timing}));
    const {project, bindings} = source,
        binding = bindings.zones[row.zoneId];
    const zoneName = project.zones.some(zone => zone.id === row.zoneId) ? zoneTitle(project, row.zoneId) : row.zoneId;
    const name = t('mapNativeAudio.zoneEventBehavior', {zone: zoneName, timing: t(timing.label)});
    if (!binding) throw Error(t('mapNativeAudio.zoneEventZoneMissing', {name}));
    const nodes: SystemBehaviorNode[] = [{id: 'event', capabilityId: timing.capabilityId}],
        edges: ForgeGraphEdge[] = [];
    const link = (from: string, fromPort: string, to: string, toPort: string) => edges.push({from: {node: from, port: fromPort}, to: {node: to, port: toPort}});
    let flow: [string, string] = ['event', 'next'];
    const gate = (id: string, condition: [string, string]) => {
        nodes.push({id, capabilityId: 'forge.control.flow.branch'});
        link(...flow, id, 'in');
        link(...condition, id, 'condition');
        flow = [id, 'then'];
    };
    if (timing.scope === 'zone' && row.timing !== 'zone-leave') {
        // 「属于这个区域」：触发卡自己只听走进这个区域。
        nodes[0].parameters = {resource: mapObjectLevelZoneResource(source, row.zoneId)};
    } else if (timing.scope === 'zone') {
        // 离开是同一条「走进区域」事实的边沿：触发卡听走进任何区域，按玩家存一个「在不在这个区域」，
        // 先读上一次再写这一次。走进的区域是不是这里，用「区域内的对象」把这个区域自己放进走进的区域里筛一遍。
        nodes.push(
            {id: 'here', capabilityId: 'forge.selector.target.map_object', parameters: {address: mapObjectLevelZoneAddress(source, row.zoneId)}},
            {id: 'same-zone', capabilityId: 'forge.selector.target.zone_members', parameters: {empty: 'emit-empty'}},
            {id: 'not-here', capabilityId: 'forge.condition.list.is_empty'},
            {id: 'is-here', capabilityId: 'forge.condition.predicate.all', parameters: {operation: 'not', input_count: 1}},
            {
                id: 'membership',
                capabilityId: 'forge.variable.store.declare',
                parameters: {name: 'zone-membership:' + row.id, value_type: 'boolean', scope: 'player'},
                inputs: {initial: false}
            },
            {id: 'previous-zone', capabilityId: 'forge.variable.store.read', parameters: {value_type: 'boolean'}},
            {id: 'remember-zone', capabilityId: 'forge.variable.store.write', parameters: {value_type: 'boolean'}}
        );
        link('here', 'target', 'same-zone', 'candidates');
        link('event', 'zone', 'same-zone', 'zone');
        link('same-zone', 'targets', 'not-here', 'items');
        link('not-here', 'value', 'is-here', 'a');
        link('event', 'next', 'previous-zone', 'in');
        for (const id of ['previous-zone', 'remember-zone']) {
            link('membership', 'variable', id, 'variable');
            link('event', 'player', id, 'subject');
        }
        link('previous-zone', 'next', 'remember-zone', 'in');
        link('is-here', 'value', 'remember-zone', 'value');
        flow = ['remember-zone', 'next'];
        gate('was-here', ['previous-zone', 'value']);
        gate('left-zone', ['not-here', 'value']);
    } else {
        // 「属于这个区域」：触发的终端与这个区域的每个终端比较，有一个相同就算。
        const matches = mapObjectTerminalAddresses(source, row.zoneId).map((address, index) => {
            nodes.push(
                {id: `here-${index}`, capabilityId: 'forge.selector.target.map_object', parameters: {address}},
                {id: `same-${index}`, capabilityId: 'forge.condition.predicate.compare', parameters: {value_type: 'entity'}, inputs: {operator: 'eq'}}
            );
            link('event', 'terminal', `same-${index}`, 'left');
            link(`here-${index}`, 'target', `same-${index}`, 'right');
            return `same-${index}`;
        });
        if (matches.length === 1) gate('in-zone', [matches[0], 'value']);
        else {
            nodes.push({id: 'any', capabilityId: 'forge.condition.predicate.all', parameters: {operation: 'any', input_count: matches.length}});
            matches.forEach((match, index) => link(match, 'value', 'any', index < 2 ? ['a', 'b'][index] : `input_${index + 1}`));
            gate('in-zone', ['any', 'value']);
        }
    }
    if (timing.when) gate('only-' + timing.when, ['event', timing.when]);
    if (timing.once) {
        nodes.push({id: 'first', capabilityId: 'forge.control.flow.once'});
        link(...flow, 'first', 'in');
        flow = ['first', 'first'];
    }
    if (row.command) {
        nodes.push({
            id: 'command',
            capabilityId: 'forge.condition.predicate.compare',
            parameters: {value_type: 'string'},
            inputs: {operator: 'eq', right: row.command}
        });
        link('event', 'command', 'command', 'left');
        gate('command-match', ['command', 'value']);
    }
    const clips: CustomSound[] = [];
    const objectiveReferences = await Promise.all(
        zoneLayerNames.map(async layer => ({id: 'layer:' + layer, revision: await hashResourceContent({layer, nativeEnum: 'LG_LayerType'})}))
    );
    let steps: [string, string][] = [flow];
    if (row.effects.length > 1) {
        nodes.push({id: 'steps', capabilityId: 'forge.control.flow.sequence', parameters: {step_count: row.effects.length}});
        link(...flow, 'steps', 'in');
        steps = row.effects.map((_, index) => ['steps', `step_${index + 1}`]);
    }
    // A world-event condition slot is named by the same objective resource the resource catalogue lists (`world-event-condition:<index>`).
    const conditionSlots = new Map(
        await Promise.all(
            [...new Set(row.effects.flatMap(effect => (effect.when ? [effect.when.index] : [])))].map(
                async index =>
                    [
                        index,
                        {
                            id: 'world-event-condition:' + index,
                            revision: await hashResourceContent({index, nativeState: 'pWorldEventManagerState', scope: 'level'})
                        }
                    ] as const
            )
        )
    );
    row.effects.forEach((effect, index) => {
        let at = steps[index];
        const id = (part: string) => `fx-${index + 1}-${part}`;
        const step = (node: SystemBehaviorNode, next = 'next') => {
            nodes.push(node);
            link(...at, node.id, 'in');
            at = [node.id, next];
        };
        if (effect.delay > 0) step({id: id('wait'), capabilityId: 'forge.control.flow.delay', inputs: {duration: ticksFromSeconds(effect.delay)}});
        if (effect.when) {
            nodes.push({
                id: id('switch'),
                capabilityId: 'forge.query.map.world_event_condition',
                inputs: {condition_slot: conditionSlots.get(effect.when.index)!}
            });
            let condition: [string, string] = [id('switch'), 'solved'];
            if (!effect.when.on) {
                nodes.push({id: id('switch-off'), capabilityId: 'forge.condition.predicate.all', parameters: {operation: 'not', input_count: 1}});
                link(...condition, id('switch-off'), 'a');
                condition = [id('switch-off'), 'value'];
            }
            step({id: id('gate'), capabilityId: 'forge.control.flow.branch'}, 'then');
            link(...condition, id('gate'), 'condition');
        }
        const toTeam = (node: SystemBehaviorNode, port = 'viewers') => {
            if (!nodes.some(row => row.id === 'team')) nodes.push({id: 'team', capabilityId: 'forge.selector.target.players'});
            step(node);
            link('team', 'targets', node.id, port);
        };
        const door = doorActions[effect.action];
        if (effect.action === 'complete-objective') {
            const layer = effect.layer ?? 0;
            if (!objectiveReferences[layer]) throw Error(t('logic.objectiveChoice.unsupportedValue'));
            step({
                id: id('do'),
                capabilityId: 'forge.action.map.objective_phase',
                parameters: {chain: -1},
                inputs: {objectives: objectiveReferences[layer], phase: 'CompleteChain'}
            });
        } else if (effect.action === 'start-wave') {
            const wave = resources.find(resource => resource.host === effect.waveResource?.host && resource.ordinal === effect.waveResource.ordinal);
            if (!wave) throw Error(t('authoringMessages.mapZoneEvents.selected_wave_no_longer_exists_fddd34'));
            step({id: id('do'), capabilityId: 'forge.action.map.wave_start', inputs: {wave: {id: wave.address, revision: wave.revision}}});
        } else if (effect.action === 'fog' || effect.action.startsWith('lights-')) {
            const target =
                effect.targetZone === undefined
                    ? row.zoneId
                    : Object.entries(bindings.zones).find(([, zone]) => zone.layoutId === binding.layoutId && zone.index === effect.targetZone)?.[0];
            if (!target) throw Error(t('authoringMessages.mapZoneEvents.selected_zone_no_longer_exists_ba6ad8'));
            nodes.push({id: id('zone'), capabilityId: 'forge.selector.target.map_object', parameters: {address: mapObjectLevelZoneAddress(source, target)}});
            if (effect.action === 'fog')
                step({
                    id: id('do'),
                    capabilityId: 'forge.action.presentation.fog',
                    inputs: {fog: effect.fogId!, transition: ticksFromSeconds(effect.transition ?? 3)}
                });
            else
                step({
                    id: id('do'),
                    capabilityId: 'forge.action.presentation.lighting',
                    parameters: {
                        scope: effect.action === 'lights-on' || effect.action === 'lights-off' ? 'expedition' : 'zones',
                        mode: effect.action === 'lights-zone-toggle' ? 'toggle' : effect.action === 'lights-on' || effect.enabled ? 'on' : 'off'
                    },
                    ...(effect.transition === undefined ? {} : {inputs: {transition: ticksFromSeconds(effect.transition)}})
                });
            link(id('zone'), 'target', id('do'), effect.action === 'fog' ? 'zone' : 'zones');
        } else if (effect.action === 'message')
            toTeam({id: id('do'), capabilityId: 'forge.action.presentation.hud_message', inputs: {text: effect.message! as unknown as JsonValue}});
        else if (effect.action === 'sound' && effect.audio) {
            const clip = (project.audio ?? []).find(row => customSoundKey(row.reference) === customSoundKey(effect.audio!));
            if (!clip) throw Error(t('mapNativeAudio.zoneEventAudioMissing', {name}));
            if (!clips.includes(clip)) clips.push(clip);
            toTeam({
                id: id('do'),
                capabilityId: 'forge.action.presentation.audio_play',
                inputs: {clip: {id: clip.reference.id, revision: clip.reference.revision, source: effect.audio.source}}
            });
        } else if (effect.action === 'sound') toTeam({id: id('do'), capabilityId: 'forge.action.presentation.audio_play', inputs: {sound: effect.sound!}});
        else if (effect.action === 'dialogue') {
            step({id: id('do'), capabilityId: 'forge.action.player.voice', inputs: {voice: effect.dialogue!}});
            link('event', timing.actor, id('do'), 'speaker');
        } else if (door) {
            const target = Object.entries(bindings.zones).find(([, zone]) => zone.layoutId === binding.layoutId && zone.index === effect.targetZone)?.[0];
            if (!target) throw Error(t('mapNativeAudio.zoneEventDoorMissing', {name, zone: String(effect.targetZone)}));
            nodes.push({id: id('door'), capabilityId: 'forge.selector.target.map_object', parameters: {address: mapObjectDoorAddress(source, target)}});
            step({id: id('do'), capabilityId: door.capabilityId, parameters: door.parameters});
            link(id('door'), 'target', id('do'), 'doors');
        } else if (effect.action === 'dimension-warp')
            // 传送进维度是传送卡的事：接上维度、不填位置，每名玩家落在那个维度给他的落点上。
            toTeam({id: id('do'), capabilityId: 'forge.action.player.teleport', inputs: {dimension: effect.dimension ?? 0}}, 'players');
        else if (effect.action === 'clear-dimension')
            toTeam(
                {id: id('do'), capabilityId: 'forge.action.player.dimension', parameters: {mode: 'clear'}, inputs: {dimension: effect.dimension ?? 0}},
                'players'
            );
        // 噪音从触发的那个人所在的位置发出；卡上的 `position` 在 `origin:'source'` 下不读，只是必填口的占位。
        else if (effect.action === 'noise') {
            step({
                id: id('do'),
                capabilityId: 'forge.action.enemy.noise_emit',
                parameters: {origin: 'source'},
                inputs: {position: [0, 0, 0], radius: effect.radius!, radius_min: effect.radiusMin ?? 0}
            });
            link('event', timing.actor, id('do'), 'source');
        } else throw Error(t('mapNativeAudio.zoneEventEffectUnsupported', {name, action: String(effect.action)}));
        if (effect.message && effect.action !== 'message')
            toTeam({id: id('say'), capabilityId: 'forge.action.presentation.hud_message', inputs: {text: effect.message as unknown as JsonValue}});
    });
    const document = buildSystemBehavior({
        id: 'zone-event:' + row.id,
        name,
        domain: 'map',
        nodes,
        edges,
        entrypoints: ['event'],
        notes: t('mapNativeAudio.zoneEventBehaviorNote')
    });
    return clips.length ? {...document, audio: clips.map(clip => deepCopyForgeJson(clip))} : document;
}

/** 一关里每一行区域事件的行为图与修订号，交给导出按整关挂载。 */
export async function zoneEventBehaviors(
    source: MapObjectAddressSource,
    resources: readonly MapWaveResource[] = []
): Promise<{reference: {id: string; revision: string}; document: GraphDocument}[]> {
    return Promise.all(
        (source.project.zoneEvents ?? []).map(async row => {
            const document = await zoneEventDocument(source, row, resources);
            return {reference: {id: document.id, revision: await graphDocumentRevision(document)}, document};
        })
    );
}
