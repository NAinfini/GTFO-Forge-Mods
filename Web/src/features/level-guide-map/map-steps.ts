import {defineDataResource} from '../../forge/lib/data-resource.ts';
import type {GuideUplinkChoices} from '../../forge/level-guide/guide-uplink.ts';
import type {PublicCheckpoint, PublicCommand, PublicLevelGuide, PublicObject, PublicPlan, PublicText} from '../../forge/level-guide/guide-public.ts';
import {layoutItemKey} from '../../forge/level-guide/guide-layout.ts';
import {nativeEffectIdentity} from '../../forge/level-guide/guide-effects.ts';
import type {GuideAnimationFile, GuideStepAction} from '../../forge/level-guide/guide-source.ts';
import {selectedGuideBranches} from '../../forge/level-guide/guide-branches.ts';
import {
    checkpointDestination,
    checkpointIndex,
    fillCheckpoints,
    resolveObject,
    emptyProgress,
    type GuideProgress
} from '../../shared/level-guide/guide-checkpoints.ts';
import {objectLabel} from '../../shared/level-guide/guide-parts.tsx';
import {cellChipsFor, generatorAddress, objectZone, zoneWalk} from './map-model.ts';
import {itemPairs, pairId, type StepPair} from './map-pairs.ts';
import {
    simulateJourney,
    type CommandIntent,
    type JourneyOptions,
    type JourneyStep,
    type PartyGroup,
    type ResourceCarry,
    type Spot,
    type StepCommand,
    type StopRule,
    type WaveRule,
    type WaveTrigger,
    type Waypoint,
    type ZoneTactic
} from './map-journey.ts';
import type {GuideScene} from './map-scene.ts';
import type {MapEmphasis, MapModel, MapPath} from './map-types.ts';
import {stepEventEffects, type StepEffect} from './map-step-effects.ts';

export type StepIcon = 'zone' | 'door' | 'alarm' | 'terminal' | 'objective';
/** 右侧面板的一步：做什么、到哪里。motion 是这一步四名队员实际怎么走、搬什么（见 map-journey），
 *  paths 就是队员走的路：可选的步骤整步画虚线；随机位置一次只查一个，排除后从查过的位置继续。
 *  items 是这一步要找的这类物品（按 layout.items 下标），悬停时高亮它的全部候选位置；zones 是这一步走过和要到的区域；
 *  pairs 是这一步拿起或用掉的钥匙与电池（编号与地图共用）；checkpoints / commands 是这一步要查的随机位置和要输入的终端指令。 */
type StepScope = 'main' | 'secondary' | 'third' | 'shared';
type StepDetail = {text: PublicText | null; targets: PublicObject[]};
export type MapStep = {
    key: string;
    number: number;
    text: PublicText | null;
    targets: PublicObject[];
    paths: MapPath[];
    items: number[];
    optional: boolean;
    icon: StepIcon;
    scope: StepScope;
    details: StepDetail[];
    zones: string[];
    pairs: StepPair[];
    motion: GuideScene;
    /** 过法路线的一步由路点合并而成：这一步包含的第一个到最后一个路点（下标），动作声明写在这些路点上。通关流程没有。 */
    span?: readonly [number, number];
    uplink?: {connection: string; target: string; selected?: string};
    checkpoints: PublicCheckpoint[];
    commands: PublicCommand[];
    effects?: StepEffect[];
    cellActions?: {source: string; cells: number[]}[];
};

function iconFor(model: MapModel, target: PublicObject | undefined): StepIcon {
    if (!target || target.kind === 'checkpoint') return 'zone';
    if (target.kind === 'door') return model.layout.zones.find(zone => zone.door?.address === target.address)?.door?.scan?.alarm ? 'alarm' : 'door';
    return target.kind;
}

/** 流程对象在地图上的停留位置：区域；门是门前（门外父区一侧）；终端是它所在的区域。 */
function spotOf(model: MapModel, target: PublicObject): Spot | null {
    if (target.kind === 'door') {
        const door = model.doors.get(target.address);
        return door ? (door.parent ? {zone: door.parent, door: door.address} : {zone: door.zone}) : null;
    }
    const zone = objectZone(model, target);
    return zone && model.byAddress.has(zone) ? {zone} : null;
}

type RawStep = {
    text: PublicText | null;
    targets: PublicObject[];
    optional: boolean;
    details?: StepDetail[];
    branch?: {group: string; options: string[]};
    sequenceZone?: string;
    actions?: readonly GuideStepAction[];
    span?: readonly [number, number];
    sequence?: Omit<NonNullable<JourneyStep['sequence']>, 'receiver'>;
    deferObjectives?: string[];
    triggers?: string[];
    party?: {players: number[]; to: PublicObject; task?: PublicText; role?: 'carry' | 'guard' | 'code'}[];
    carries?: ReadonlyMap<number, ResourceCarry>;
    checkpoints?: PublicCheckpoint[];
    commands?: PublicCommand[];
};

/** 同一步的门、区域和终端依次走过，不为随机候选另画分支。 */
function waypointsOf(model: MapModel, targets: PublicObject[]): Waypoint[] {
    return targets.flatMap((target): Waypoint[] => {
        const spot = spotOf(model, target);
        return spot ? [target.kind === 'terminal' ? {kind: 'spot', spot, terminal: target.address} : {kind: 'spot', spot}] : [];
    });
}

/** 步骤生成的输入。步骤、动画、搬运与路线总是按全部任务层生成，不按任务层筛选。
 *  logZones：日志资料里这一关有日志的区域（队员路过停下时一起拾取）。 */
export type StepFilter = {
    logZones?: ReadonlySet<string>;
    branches?: readonly string[];
    uplinks?: GuideUplinkChoices;
    /** 原生波次投影：警报门的波次敌群（官方中文名）与刷怪规则。 */
    animation?: GuideAnimationFile | null;
};

/** A native scan that wins immediately is the ending, rather than a nominal elevator exit. */
export function guideObjectiveCompletionZone(layout: MapModel['layout'], targets: readonly PublicObject[]): string | null {
    const goals = [
        ...new Set(
            (layout.effects ?? [])
                .filter(
                    entry =>
                        entry.on === 'world-scan-done' &&
                        !entry.condition &&
                        entry.effect.kind === 'objective' &&
                        entry.effect.mode === 'complete' &&
                        entry.effect.target !== 'objective/main'
                )
                .flatMap(entry => entry.sourceZones ?? [])
        )
    ];
    const selected = goals.filter(zone => targets.some(target => target.address === zone));
    return selected.length === 1 ? selected[0]! : null;
}
export function guideEndingZone(layout: MapModel['layout']): string | null {
    const wins = [
        ...new Set(
            (layout.effects ?? [])
                .filter(entry => entry.on === 'world-scan-done' && !entry.condition && entry.effect.kind === 'objective' && entry.effect.mode === 'win')
                .flatMap(entry => entry.sourceZones ?? [])
        )
    ];
    if (wins.length === 1) return wins[0]!;
    // 场景触发盒负责正式胜利时，名义出口或主任务完成位置不能替代尚未核实的结局。
    if ((layout.effects ?? []).some(entry => entry.on === 'world-trigger' && entry.effect.kind === 'objective' && entry.effect.mode === 'win')) return null;
    return layout.extraction?.zone ?? null;
}
/** 原生波次挂在哪个事件上：直接警报门；投影给出的事件（effect.on）；没有 effect 的按原生字段名（门事件、反应堆轮次、任务扫描）。
 *  EventsOnTrigger、世界事件扫描等没有可判定时机的写成 unlocated，交给推演时不在任何地方出现，也不猜在入区时启动。 */
function waveTrigger(wave: Pick<GuideAnimationFile['waves'][number], 'id' | 'door' | 'trigger'>, on: string | undefined): WaveTrigger {
    // 要在游戏里由实际对象触发的（EventsOnTrigger 等）：不能按走进区域就刷，交给推演时只写明触发条件待确认。
    if (wave.trigger?.requiresGameTrigger) return 'unlocated';
    if (wave.door) return 'door-scan';
    if (/[./]ReactorWaves\[\d+\]\./.test(wave.id)) return 'reactor';
    if (/\.EventsOnOpenDoor\[/.test(wave.id)) return 'door-open';
    if (/\.EventsOnApproachDoor\[/.test(wave.id)) return 'door-approach';
    if (/\.EventsOnDoorScanStart\[/.test(wave.id)) return 'door-scan-start';
    if (/\.EventsOnDoorScanDone\[/.test(wave.id)) return 'door-scan-done';
    if (/\/ChainedPuzzleToActive$/.test(wave.id)) return 'objective-activation-scan';
    if (/\/ChainedPuzzleMidObjective$/.test(wave.id)) return 'objective-mid-scan';
    switch (on) {
        case 'elevator-land':
            return 'elevator-land';
        case 'objective-activate':
            return 'objective-activate';
        case 'hsu-activate':
            return 'hsu-activate';
        case 'objective-complete':
        case 'objective-exit-phase':
        case 'objective-before-exit':
            return 'objective-complete';
        case 'exit-scan-progress':
            return 'exit-scan';
        case 'terminal-command':
            return 'terminal-command';
        case 'terminal-sequence-start':
        case 'terminal-sequence-done':
        case 'terminal-sequence-fail':
            return on;
    }
    return 'unlocated';
}
/** 推演要的攻略数据：每层的原生任务类型，攻略的守点、布雷、站位、潜行与清敌标注，本路线的击杀（含条件），全部原生波次与停波事件。
 *  没有可判定时机的波次与停波（unlocated）照原样交给推演，推演不在任何地方演它。 */
function journeyOptions(
    model: MapModel,
    guide: PublicLevelGuide | undefined,
    filter: StepFilter,
    tactics: readonly {kind: string; at: {address: string}}[],
    zoneTactics: PublicPlan['zoneTactics'],
    route: string
): JourneyOptions {
    const effects = model.layout.effects ?? [];
    const waves: WaveRule[] = (filter.animation?.waves ?? []).map(wave => {
        const effect = wave.effect === null ? undefined : effects[wave.effect],
            round = /[./]ReactorWaves\[(\d+)\]\./.exec(wave.id);
        // 来敌筛选没有解析（Include 空表、缺设置或缺敌群）时不填敌种，不拿全部敌种充数。
        const resolved = !wave.filter || wave.filter.status === 'resolved';
        return {
            id: wave.id,
            door: wave.door,
            trigger: waveTrigger(wave, effect?.on),
            source: effect?.source ?? wave.source,
            command: effect?.command ?? null,
            round: round ? Number(round[1]) : effect?.on.startsWith('terminal-sequence-') && effect.step !== null ? effect.step - 1 : null,
            enemies: resolved ? wave.enemyKinds.map(kind => kind.name.zh) : [],
            spawn: wave.spawn && {kind: wave.spawn.kind, referenceZone: wave.spawn.referenceZone},
            endless: wave.endless
        };
    });
    // 停波事件：任务、终端指令、终端序列的停波（含 StopAllWavesBeforeGotoWin）在布局 effects 里；门事件（开门、靠近门、门扫描开始 / 完成）的停波只在动画投影的事件表里。
    const stops = new Map<string, StopRule>();
    for (const effect of effects) {
        if (effect.effect.kind !== 'stop-waves') continue;
        const id = nativeEffectIdentity(effect);
        stops.set(id, {
            id,
            trigger: waveTrigger({id, door: null}, effect.on),
            source: effect.source,
            command: effect.command,
            round: effect.on.startsWith('terminal-sequence-') && effect.step !== null ? effect.step - 1 : null
        });
    }
    for (const event of filter.animation?.events ?? []) {
        const trigger = event.kind === 'StopEnemyWaves' ? waveTrigger({id: event.id, door: null, trigger: event.trigger}, undefined) : 'unlocated';
        if (trigger.startsWith('door-') && !stops.has(event.id)) stops.set(event.id, {id: event.id, trigger, source: event.source, command: null});
    }
    // 逐区打法：区域、条件发生的门或区域按地址；敌种按原生 persistentID 交给推演。
    const zones: ZoneTactic[] = zoneTactics.map(entry => {
        const kinds = filter.animation?.zoneTactics.find(value => value.route === route && value.zone === entry.zone.address)?.enemyKinds ?? [];
        return {
            zone: entry.zone.address,
            pending: entry.review === 'pending',
            approach: entry.approach,
            spared: entry.spared,
            kills: entry.kills.map(kill => ({
                ids: kill.enemyIds,
                names: kill.enemyIds.flatMap(id => kinds.filter(kind => kind.id === id).map(kind => kind.name.zh)),
                scope: kill.scope,
                condition: kill.condition ? {action: kill.condition.action, at: kill.condition.at.address} : null
            }))
        };
    });
    const conditions = (filter.animation?.events ?? []).flatMap(event =>
        event.kind === 'SetWorldEventCondition' && event.trigger.condition && !event.trigger.requiresGameTrigger && event.trigger.delay === 0
            ? [
                  {
                      id: event.id,
                      trigger: waveTrigger({id: event.id, door: null, trigger: event.trigger}, undefined),
                      source: event.source,
                      ...event.trigger.condition
                  }
              ]
            : []
    );
    return {
        terminalCommands: terminalCatalog.get().commands.filter(entry => entry.level === model.layout.level),
        uplinks: filter.uplinks,
        interactions: effects.flatMap(effect =>
            effect.on === 'world-trigger' && effect.triggerFilter
                ? [{id: nativeEffectIdentity(effect), source: effect.source, filter: effect.triggerFilter}]
                : []
        ),
        conditions,
        logZones: filter.logZones,
        objectiveTypes: Object.fromEntries((guide?.summary.objectives ?? []).map(entry => [entry.layer, entry.type])),
        tactics: tactics.map(tactic => ({kind: tactic.kind, at: tactic.at.address})),
        waves,
        stops: [...stops.values()],
        zones
    };
}
const verifyCommand = /REACTOR_VERIFY/i;
/** 指令动词的用途：关警报、反应堆验证、查询；布局终端配置里开 / 解锁门的指令另由 stepCommands 认出。 */
const queryVerbs = new Set(['PING', 'QUERY', 'LIST', 'READ', 'LOGS', 'HELP', 'COMMANDS', 'INFO']);
function commandIntent(verb: string): CommandIntent {
    if (verb === 'DEACTIVATE_ALARMS') return 'alarm-off';
    if (verb === 'REACTOR_VERIFY') return 'verify';
    return queryVerbs.has(verb) ? 'query' : 'operate';
}
/** 每条指令的用途与输入位置。位置依次取：布局终端配置（这条指令配置在哪台终端、开哪扇门）、这一步去的终端、攻略写明的区域（commandSites）；
 *  都没有时 basis 为 none，由推演在这一步的终点执行并写明未核实，不靠英文用途猜。 */
function stepCommands(
    model: MapModel,
    commands: readonly PublicCommand[],
    targets: readonly PublicObject[],
    resolver: Resolver,
    text: PublicText | null
): StepCommand[] {
    const terminals = targets.flatMap(target => (target.kind === 'terminal' ? [objectZone(model, target)!] : []));
    const visited = new Set(targets.flatMap(target => objectZone(model, target) ?? [])),
        action = (text?.en?.split('\n')[0] ?? '') + ' ' + (text?.zh?.split('\n')[0] ?? '');
    // 正文写了关警报指令（游戏指令名原样出现）却没列进指令表：照样算一条关警报指令，位置由推演按警报的原生关警报终端区域确定。
    const listed = commands.some(command => /^DEACTIVATE_ALARMS\b/i.test(command.text));
    const extra: StepCommand[] =
        !listed && /\bDEACTIVATE_ALARMS\b/.test((text?.en ?? '') + ' ' + (text?.zh ?? ''))
            ? [{text: 'DEACTIVATE_ALARMS', verb: 'DEACTIVATE_ALARMS', intent: 'alarm-off', zones: [], doors: [], basis: 'none'}]
            : [];
    // 正文明确使用的指令也属于路线输入，但只接受本步访问的原生终端入口。
    const native = (model.layout.effects ?? []).filter(
        effect => effect.on === 'terminal-command' && effect.command && effect.sourceZones?.some(zone => visited.has(zone))
    );
    const verbs = new Set(
        (model.layout.terminals ?? []).filter(terminal => visited.has(terminal.zone)).flatMap(terminal => terminal.controls.map(control => control.command))
    );
    for (const verb of verbs)
        if (/^[A-Z][A-Z0-9_]*$/.test(verb) && new RegExp('\\b' + verb + '\\b').test(action) && !commands.some(command => command.text.split(' ')[0] === verb)) {
            const zones = [
                ...new Set(
                    native
                        .filter(effect => effect.command === verb)
                        .flatMap(effect => effect.sourceZones ?? [])
                        .filter(zone => visited.has(zone))
                )
            ];
            const doors = (model.layout.terminals ?? [])
                .filter(terminal => zones.includes(terminal.zone))
                .flatMap(terminal => terminal.controls.filter(control => control.command === verb && control.target).map(control => control.target!));
            extra.push({text: verb, verb, intent: doors.length ? 'unlock' : 'operate', zones, doors, basis: 'layout'});
        }
    const downloads = model.layout.items
        .filter(
            item =>
                item.objectiveKind === 'terminal' && model.layout.objectiveNeeds?.some(need => need.target === item.target && need.type === 'GatherTerminal')
        )
        .flatMap(item => item.zones.filter(zone => visited.has(zone)));
    if (
        downloads.length &&
        /\bEXTRACT_DATACORE\b/.test((text?.en ?? '') + ' ' + (text?.zh ?? '')) &&
        !commands.some(command => command.text.split(' ')[0] === 'EXTRACT_DATACORE')
    )
        extra.push({text: 'EXTRACT_DATACORE', verb: 'EXTRACT_DATACORE', intent: 'download', zones: [...new Set(downloads)], doors: [], basis: 'target'});
    return [
        ...extra,
        ...commands.map((command): StepCommand => {
            const verb = command.text.split(' ')[0]!.toUpperCase();
            const sites = commandSites(model, [command], resolver).zones;
            const registered = terminalCatalog
                .get()
                .commands.filter(
                    entry => entry.level === model.layout.level && entry.command.toUpperCase() === verb && (!sites.length || sites.includes(entry.zone))
                );
            if (registered.some(entry => entry.intent === 'download'))
                return {text: command.text, verb, intent: 'download', zones: [...new Set(registered.map(entry => entry.zone))], doors: [], basis: 'layout'};
            if (verb === 'EXTRACT_DATACORE' && downloads.length)
                return {text: command.text, verb, intent: 'download', zones: [...new Set(downloads)], doors: [], basis: 'target'};
            const configured = (model.layout.terminals ?? [])
                .filter(terminal => !sites.length || sites.includes(terminal.zone))
                .flatMap(terminal =>
                    terminal.controls
                        .filter(control => control.command.toUpperCase() === verb && control.target)
                        .map(control => ({zone: terminal.zone, door: control.target!}))
                );
            if (configured.length)
                return {
                    text: command.text,
                    verb,
                    intent: 'unlock',
                    zones: [...new Set(configured.map(entry => entry.zone))],
                    doors: [...new Set(configured.map(entry => entry.door))],
                    basis: 'layout'
                };
            const intent = commandIntent(verb);
            if (sites.length) return {text: command.text, verb, intent, zones: sites, doors: [], basis: 'purpose'};
            if (terminals.length)
                return {
                    text: command.text,
                    verb,
                    intent,
                    zones: [...new Set(terminals)],
                    doors: [],
                    terminals: targets.filter(target => target.kind === 'terminal').map(target => target.address),
                    basis: 'target'
                };
            if (verb === 'LOGS' || verb === 'READ') {
                const sources = [
                    ...new Set(
                        (model.layout.terminals ?? [])
                            .filter(terminal => visited.has(terminal.zone))
                            .flatMap(terminal => terminal.password?.sourceGroups.flatMap(group => group.candidates.map(candidate => candidate.zone)) ?? [])
                            .filter((zone): zone is string => zone !== null && visited.has(zone))
                    )
                ];
                if (sources.length) return {text: command.text, verb, intent, zones: sources, doors: [], basis: 'layout'};
            }
            const zones: string[] = [];
            return {text: command.text, verb, intent, zones, doors: [], basis: zones.length ? 'purpose' : 'none'};
        })
    ];
}

/** 这一步的终端指令要在哪里输入：攻略给每条指令写了用途（英文用途里写明「在哪个区域的终端输入」）。
 *  zones：写明了区域的（ZONE 编号，或检查点 {id} 查到的区域，没答案时是全部候选）；
 *  anywhere：没写区域、在哪台终端都能输的查询指令（LIST、QUERY、READ……）。
 *  PING 只能在物品所在区域的终端用，没写区域时不知道在哪，不算；任务终端与反应堆验证由任务目标处理。 */
type CommandSites = {zones: string[]; anywhere: boolean};
function commandSites(model: MapModel, commands: readonly PublicCommand[], resolver: Resolver): CommandSites {
    const zones = new Set<string>();
    let anywhere = false;
    const byNumber = (number: string) => model.layout.zones.filter(zone => zone.zone === Number(number)).map(zone => zone.address);
    for (const command of commands) {
        const purpose = command.purpose.en ?? '';
        const numbered =
            /terminal in ZONE (\d+)(?:\s*\/\s*(\d+))?/i.exec(purpose) ??
            /(?:the|that same|same) ZONE (\d+) (?:reactor )?terminal/i.exec(purpose) ??
            /terminal in the zone you opened \((\d+) or (\d+)\)/i.exec(purpose) ??
            /At ZONE (\d+)/i.exec(purpose);
        const checkpoint = /terminal in \{([a-z0-9]+(?:-[a-z0-9]+)*)\}/i.exec(purpose);
        if (numbered) {
            const named = numbered.slice(1).flatMap(number => (number ? byNumber(number) : []));
            for (const zone of named) {
                const other = [...resolver.chosen].some(([id, candidate]) => {
                    const candidates = resolver.index.get(id)?.candidates ?? [];
                    return (
                        candidates.filter(entry => named.includes(entry.zone.address)).length > 1 &&
                        candidates.some(entry => entry.zone.address === zone) &&
                        candidate.zone.address !== zone
                    );
                });
                if (!other) zones.add(zone);
            }
            continue;
        }
        if (checkpoint) {
            const object = destinationObject(
                model,
                {kind: 'checkpoint', address: 'checkpoint/' + checkpoint[1], checkpoint: checkpoint[1]!, door: false},
                resolver
            );
            if (object?.kind === 'zone') zones.add(object.address);
            continue;
        }
        if (/objective terminal/i.test(purpose) || verifyCommand.test(command.text) || /^PING\b/i.test(command.text)) continue;
        anywhere = true;
    }
    return {zones: [...zones], anywhere};
}

/** 一步属于哪些任务层：有任务目标时按目标的层，否则按它去的区域、门与终端所在的层。 */
function layersOf(model: MapModel, entry: RawStep, resolver: Resolver): string[] {
    const targets = entry.targets.flatMap(target => resolveObject(target, resolver.index, resolver.progress).objects);
    const objectives = targets.filter(target => target.kind === 'objective');
    return [
        ...new Set(
            objectives.length
                ? objectives.map(target => target.layer)
                : targets.flatMap(target => {
                      const zone = target.kind === 'door' ? model.doors.get(target.address)?.zone : objectZone(model, target);
                      const layer = model.byAddress.get(zone ?? '')?.zone.layer;
                      return layer ? [layer] : [];
                  })
        )
    ];
}

/** 只留所选分支的步骤，再对留下的步骤按真实顺序推演一次。
 *  步骤的 key 用它在攻略里的原始序号，换分支时已勾的完成状态不错位；编号按留下的步骤重排。 */
function withPaths(model: MapModel, all: RawStep[], prefix: string, options: JourneyOptions, resolver: Resolver, branches: readonly string[] = []): MapStep[] {
    const rows = all
        .map((entry, index) => ({entry, index, layers: layersOf(model, entry, resolver)}))
        .filter(row => !row.entry.branch || row.entry.branch.options.some(option => branches.includes(option)));
    let branch: Resolver | undefined;
    const connections = new Map<string, string>();
    let branchConnections: Map<string, string> | undefined;
    const raw = rows.map(({entry, index}) => {
        if (entry.optional) branch ??= {...resolver, chosen: new Map(resolver.chosen), visited: new Set(resolver.visited)};
        else branch = undefined;
        const current = branch ?? resolver,
            resolved = resolveTargets(model, entry.targets, current);
        const party = resolveParty(model, entry.party ?? [], current, entry.carries);
        const commands = [...(entry.commands ?? []), ...(entry.checkpoints?.flatMap(checkpoint => checkpoint.commands) ?? [])].filter(
            (command, index, list) => list.findIndex(other => other.text === command.text) === index
        );
        const commandList = stepCommands(model, commands, resolved.targets, current, entry.text);
        // 明确的分队仍按攻略行动；全队重新集合后，下一检查点从集合区算路程。
        if (party.length === 1) current.origin = party[0]!.to;
        const hud = entry.checkpoints?.find(checkpoint => checkpoint.subject.kind === 'terminal');
        const sequence = entry.sequence ? {...entry.sequence, receiver: hud ? current.chosen.get(hud.id)?.zone.address : undefined} : undefined;
        if (entry.optional) branchConnections ??= new Map(connections);
        else branchConnections = undefined;
        const activeConnections = branchConnections ?? connections,
            target = sequence ? 'objective/' + sequence.objective : null;
        let uplink: MapStep['uplink'];
        if (
            sequence?.actions &&
            target &&
            model.layout.objectiveRounds?.some(native => native.target === target && native.type === 'CorruptedTerminalUplink')
        ) {
            if (sequence.actions.some(action => action.round === 1 && action.phase === 'start')) activeConnections.set(target, prefix + index);
            const connection = activeConnections.get(target) ?? prefix + index,
                binding = model.plan?.terrain.uplinkBindings;
            const selected =
                binding && options.uplinks?.generationId === binding.generationId && options.uplinks.sourceSha256 === binding.sourceSha256
                    ? options.uplinks.byConnection[connection]
                    : undefined;
            uplink = {connection, target, selected};
        }
        return {
            ...entry,
            sequence,
            uplink,
            ...resolved,
            text: entry.text ? fillText(entry.text, current) : null,
            party,
            commands: entry.commands?.map(command => ({...command, purpose: fillText(command.purpose, current)})),
            checkpoints: entry.checkpoints?.map(checkpoint => ({
                ...checkpoint,
                read: fillText(checkpoint.read, current),
                commands: checkpoint.commands.map(command => ({...command, purpose: fillText(command.purpose, current)}))
            })),
            details: entry.details?.map(detail => ({
                text: detail.text ? fillText(detail.text, current) : null,
                targets: detail.targets.flatMap(target => {
                    const object = destinationObject(model, target, current);
                    return object ? [object] : [];
                })
            })),
            sites: {
                zones: [...new Set(commandList.flatMap(command => command.zones))],
                anywhere: commandList.some(command => command.intent === 'query' && !command.zones.length && command.verb !== 'PING')
            },
            commandList
        };
    });
    const collectionReady = (index: number) =>
        (model.layout.objectiveNeeds ?? [])
            .filter(need => need.type === 'GatherSmallItems' && need.target === 'objective/main')
            .every(need => {
                if (need.requiredCount === null) return false;
                const visited = new Set(
                    raw
                        .slice(0, index + 1)
                        .filter(step => !step.optional)
                        .flatMap(step => step.targets.flatMap(target => objectZone(model, target) ?? []))
                );
                // A route cannot promise a successful extraction using a candidate area's maximum.
                // Count the minimum forced into the visited areas by the native pool and per-area cap.
                const guaranteed = model.layout.items
                    .filter(item => item.target === need.target && item.item?.inventorySlot?.name === 'InPocket')
                    .reduce((sum, item) => {
                        const unseen = item.zones.filter(zone => !visited.has(zone)).length;
                        return sum + Math.max(0, item.count - unseen * (item.maxPerZone ?? item.count));
                    }, 0);
                return guaranteed >= need.requiredCount;
            });
    const inputs = raw.map(
        (entry, index): JourneyStep => ({
            waypoints: waypointsOf(model, entry.targets),
            party: entry.party.length ? entry.party : null,
            optional: entry.optional,
            final:
                !entry.optional &&
                !raw.slice(index + 1).some(row => !row.optional) &&
                collectionReady(index) &&
                !!model.layout.extraction &&
                guideEndingZone(model.layout) === model.layout.extraction.zone &&
                !guideObjectiveCompletionZone(model.layout, entry.targets),
            actions: entry.actions ?? [],
            sequence: entry.sequence,
            sequenceZone: entry.sequenceZone,
            ...(entry.uplink?.selected && options.uplinks
                ? {uplink: {generationId: options.uplinks.generationId, sourceSha256: options.uplinks.sourceSha256, source: entry.uplink.selected}}
                : {}),
            deferObjectives: entry.deferObjectives,
            interactions: entry.triggers?.flatMap(id => options.interactions?.filter(event => event.id === id) ?? []),
            objectives: entry.targets.flatMap(target => (target.kind === 'objective' ? [target.address] : [])),
            commands: entry.commandList.length > 0,
            terminalZones: entry.sites?.zones ?? [],
            anyTerminal: entry.sites?.anywhere ?? false,
            commandList: entry.commandList ?? [],
            verify: !!entry.commands?.some(command => verifyCommand.test(command.text)) || verifyCommand.test(entry.text?.en ?? '')
        })
    );
    // 已检查的位置属于同一次顺序推演，但不重播：可见动画从最后检查的位置继续。
    const sequence = (index: number): JourneyStep[] =>
        raw[index]!.searched.length
            ? [
                  {
                      ...inputs[index]!,
                      waypoints: waypointsOf(model, raw[index]!.searched),
                      party: null,
                      actions: [],
                      final: false,
                      objectives: [],
                      commands: false,
                      verify: false,
                      terminalZones: [],
                      anyTerminal: false,
                      commandList: []
                  },
                  inputs[index]!
              ]
            : [inputs[index]!];
    // Optional branches never mutate the main route's doors, carried items or party positions.
    // 支路从主路线分岔状态出发；返程重新经过合法门路，传送仍由原生事件产生。
    const simulation = checkpointModel(model, resolver),
        pairs = itemPairs(simulation.layout, simulation.cellAssignments);
    const main = simulateJourney(
        simulation,
        pairs,
        inputs.flatMap((entry, index) => (entry.optional ? [] : sequence(index))),
        options
    );
    let mainIndex = 0;
    const motions = inputs.map((entry, index) => {
        if (!entry.optional) {
            mainIndex += sequence(index).length;
            return main[mainIndex - 1]!;
        }
        let branchStart = index;
        while (branchStart > 0 && inputs[branchStart - 1]!.optional) branchStart--;
        const prefix = inputs
            .slice(0, branchStart)
            .flatMap((row, at) => (row.optional ? [] : sequence(at)))
            .map(row => ({...row, final: false}));
        const branch = inputs
            .slice(branchStart, index + 1)
            .flatMap((_, at) => sequence(branchStart + at))
            .map(row => ({...row, final: false}));
        const rejoin = inputs.slice(index + 1).flatMap(row => {
            const last = row.optional ? undefined : row.waypoints.at(-1);
            return last && !last.spot.door ? [last.spot.zone] : [];
        });
        const branchOptions = {...options, rejoin};
        const segments = simulateJourney(simulation, pairs, [...prefix, ...branch], branchOptions).slice(prefix.length);
        const origins = segments[0]!.origins;
        const returnGroups: PartyGroup[] = [];
        for (const origin of origins) {
            const group = returnGroups.find(group => {
                const first = origins.find(entry => entry.player === group.players[0])!;
                return (
                    first.spot.zone === origin.spot.zone &&
                    first.spot.door === origin.spot.door &&
                    first.point.x === origin.point.x &&
                    first.point.y === origin.point.y
                );
            });
            if (group) group.players.push(origin.player);
            else returnGroups.push({players: [origin.player], to: origin.spot.zone, task: null});
        }
        const returning: JourneyStep = {
            waypoints: [],
            actions: [],
            party: returnGroups,
            optional: true,
            final: false,
            objectives: [],
            commands: false,
            verify: false,
            terminalZones: [],
            anyTerminal: false,
            commandList: [],
            resume: origins
        };
        // 支路每一步只演它自己的那一段（前面几步的支路状态照样推演，但不重播）；支路最后一步再接上回主路线的返程。
        // 和主路线一样，已检查位置那一段只推演不重播。
        let own = sequence(index).length - 1;
        for (let at = branchStart; at < index; at++) own += sequence(at).length;
        const last = !inputs[index + 1]?.optional;
        const returned = last ? [simulateJourney(simulation, pairs, [...prefix, ...branch, returning], branchOptions).at(-1)!] : [];
        return combineBranch([...segments.slice(own), ...returned]);
    });
    let previousMain: GuideScene | undefined, previousBranch: GuideScene | undefined;
    motions.forEach((motion, index) => {
        motion.previous = inputs[index]!.optional ? (previousBranch ?? previousMain) : previousMain;
        if (inputs[index]!.optional) previousBranch = motion;
        else {
            previousMain = motion;
            previousBranch = undefined;
        }
    });
    const insertedCells = new Map<string, Set<string>>();
    return raw.map((entry, index): MapStep => {
        const motion = motions[index]!,
            {layers, index: original} = rows[index]!;
        motion.key = prefix + original;
        const shared =
            original === 0 &&
            entry.targets.some(target => target.address === model.layout.start) &&
            model.layout.zones.some(zone => zone.layer !== 'main') &&
            !entry.targets.some(target => target.kind === 'objective');
        const zones = new Set(motion.zones);
        for (const target of entry.targets) {
            if (target.kind === 'door') {
                const door = model.doors.get(target.address);
                if (door) {
                    zones.add(door.zone);
                    if (door.parent) zones.add(door.parent);
                }
            } else {
                const zone = objectZone(model, target);
                if (zone) zones.add(zone);
            }
        }
        const step: MapStep = {
            key: prefix + original,
            number: entry.optional ? 0 : raw.slice(0, index + 1).filter(row => !row.optional).length,
            text: entry.text,
            targets: entry.targets,
            paths: motion.lines,
            items: entry.items,
            optional: entry.optional,
            icon: iconFor(model, entry.targets.at(-1)),
            scope: shared || layers.length !== 1 ? 'shared' : (layers[0] as StepScope),
            details: entry.details ?? [],
            zones: [...zones],
            pairs: motion.pairs,
            motion,
            checkpoints: entry.checkpoints ?? [],
            commands: entry.commands ?? [],
            ...(entry.span ? {span: entry.span} : {}),
            ...(entry.uplink ? {uplink: entry.uplink} : {})
        };
        const cellActions = new Map<string, number[]>();
        for (const carry of motion.carries) {
            if (carry.kind !== 'power-cell' || carry.end === null || !carry.to) continue;
            const chip = simulation.chips.find(
                chip => chip.objectiveKind === 'generator-cluster' && Math.hypot(chip.point.x - carry.to!.x, chip.point.y - carry.to!.y) < 0.01
            );
            const target = chip?.itemIndex !== undefined ? simulation.layout.items[chip.itemIndex]?.target : null;
            if (!target) continue;
            const inserted = new Set(insertedCells.get(target));
            if (inserted.has(carry.id)) continue;
            inserted.add(carry.id);
            cellActions.set(target, [...(cellActions.get(target) ?? []), inserted.size]);
            if (!entry.optional) insertedCells.set(target, inserted);
        }
        step.cellActions = [...cellActions].map(([source, cells]) => ({source, cells}));
        const scans = motion.acts.flatMap(act => (act.scan?.filter ? [act.scan.filter] : []));
        step.effects = stepEventEffects(model, step)
            .filter(({entry: effect}) => {
                if (entry.deferObjectives?.some(layer => effect.source === 'objective/' + layer)) return false;
                if (effect.on.startsWith('terminal-sequence-') && (!entry.sequence || effect.step !== entry.sequence.round)) return false;
                if (effect.on === 'terminal-command') {
                    const sites = entry.commandList.filter(command => command.verb === effect.command?.toUpperCase()).flatMap(command => command.zones);
                    if (!sites.some(zone => (effect.sourceZones ?? []).includes(zone))) return false;
                }
                if (effect.on === 'objective-complete' && effect.objectiveType?.includes('Uplink'))
                    return motion.acts.some(
                        act => act.operations?.includes(nativeEffectIdentity(effect)) || (act.kind === 'objective' && act.objective === effect.objectiveType)
                    );
                if (effect.on === 'objective-complete' && effect.objectiveType === 'GatherSmallItems') {
                    const need = model.layout.objectiveNeeds?.find(need => need.target === effect.source);
                    if (need?.requiredCount === null || need?.requiredCount === undefined) return false;
                    const relevant = new Set(model.layout.items.flatMap((item, index) => (item.target === effect.source ? [index] : [])));
                    const counts = new Map(Object.entries(motion.before.gathered).map(([item, count]) => [Number(item), count]));
                    const before = [...counts].reduce((sum, [item, count]) => sum + (relevant.has(item) ? count : 0), 0);
                    for (const act of motion.acts) for (const item of act.gathered) counts.set(item.item, item.total);
                    const after = [...counts].reduce((sum, [item, count]) => sum + (relevant.has(item) ? count : 0), 0);
                    return before < need.requiredCount && after >= need.requiredCount;
                }
                if (effect.on === 'world-trigger') return !!entry.triggers?.includes(nativeEffectIdentity(effect));
                if (scans.length && effect.on === 'world-scan-start' && effect.effect.kind === 'scan' && effect.target.objectFilter)
                    return scans.includes(effect.target.objectFilter);
                return true;
            })
            .map(effect => ({
                ...effect,
                entry: JSON.parse(
                    JSON.stringify(effect.entry, (_key, value) =>
                        typeof value === 'number' && !Number.isInteger(value) ? Number(value.toPrecision(8)) : value
                    )
                ) as StepEffect['entry']
            }));
        return step;
    });
}

/** A later optional-task step includes its own branch prerequisites, then returns to the main fork. */
function combineBranch(segments: GuideScene[]): GuideScene {
    const first = segments[0]!,
        last = segments.at(-1)!,
        offsets = new Map(first.tracks.map(track => [track.player, 0]));
    // 返程队形不覆盖已声明的分工；一名队员在合并段里有不同职责时不生成单一标签。
    const groups = last.groups.flatMap(group => {
        const divided = new Map<PartyGroup['role'], number[]>();
        for (const player of group.players) {
            const declared = new Set(
                segments.flatMap(segment =>
                    segment.groups
                        .filter(group => group.players.includes(player))
                        .flatMap(group => (group.role ? [group.role] : group.carry ? ['carry' as const] : []))
                )
            );
            const role = declared.size === 1 ? [...declared][0] : undefined;
            divided.set(role, [...(divided.get(role) ?? []), player]);
        }
        return [...divided].map(([role, players]) => ({...group, role, players}));
    });
    const tracks = new Map(first.tracks.map(track => [track.player, {player: track.player, points: [] as {x: number; y: number}[], lengths: [0]}]));
    const acts: GuideScene['acts'] = [],
        pulses: GuideScene['pulses'] = [],
        doorChanges: GuideScene['doorChanges'] = [],
        carries = new Map<string, GuideScene['carries'][number]>();
    for (const segment of segments) {
        for (const act of segment.acts) {
            const groups = new Map<number, number[]>();
            for (const player of act.players) {
                const offset = offsets.get(player) ?? 0;
                groups.set(offset, [...(groups.get(offset) ?? []), player]);
            }
            for (const [offset, players] of groups) acts.push({...act, players, at: act.at + offset});
        }
        for (const pulse of segment.pulses) pulses.push({...pulse, at: pulse.at + (offsets.get(pulse.player) ?? 0)});
        for (const change of segment.doorChanges) doorChanges.push({...change, at: change.at + (offsets.get(change.player) ?? 0)});
        for (const carry of segment.carries) {
            const offset = offsets.get(carry.carrier) ?? 0,
                previous = carries.get(carry.id);
            carries.set(carry.id, {
                ...carry,
                start: previous?.start ?? (carry.start === null ? null : carry.start + offset),
                end: carry.end === null ? (previous?.end ?? null) : carry.end + offset
            });
        }
        for (const track of segment.tracks) {
            const merged = tracks.get(track.player)!;
            merged.points.push(...track.points.slice(merged.points.length ? 1 : 0));
            offsets.set(track.player, (offsets.get(track.player) ?? 0) + track.lengths.at(-1)!);
        }
    }
    for (const track of tracks.values())
        for (let at = 1; at < track.points.length; at++)
            track.lengths.push(
                track.lengths[at - 1]! + Math.hypot(track.points[at]!.x - track.points[at - 1]!.x, track.points[at]!.y - track.points[at - 1]!.y)
            );
    return {
        ...last,
        groups,
        origins: first.origins,
        before: first.before,
        tracks: [...tracks.values()],
        acts: acts.sort((a, b) => a.at - b.at),
        pulses,
        doorChanges,
        carries: [...carries.values()],
        pairs: segments.flatMap(segment => segment.pairs),
        zones: [...new Set(segments.flatMap(segment => segment.zones))],
        blocked: segments.flatMap(segment => segment.blocked),
        missing: segments.flatMap(segment => segment.missing),
        insertions: segments.flatMap(segment => segment.insertions),
        revisits: segments.reduce((sum, segment) => sum + segment.revisits, 0),
        unreached: segments.flatMap(segment => segment.unreached ?? []),
        length: Math.max(0, ...[...tracks.values()].map(track => track.lengths.at(-1)!)),
        gaps: [...new Map(segments.flatMap(segment => segment.gaps).map(gap => [gap.door, gap])).values()]
    };
}

/** 同一检查点在后续步骤使用同一个目的地；不把动画的试查位置写成玩家已经确认的答案。 */
type Resolver = {
    index: Map<string, PublicCheckpoint>;
    progress: GuideProgress;
    origin: string;
    chosen: Map<string, PublicCheckpoint['candidates'][number]>;
    visited: Set<string>;
};
function destinationObject(model: MapModel, object: PublicObject, resolver: Resolver): PublicObject | undefined {
    if (object.kind !== 'checkpoint') return object;
    const checkpoint = resolver.index.get(object.checkpoint);
    if (!checkpoint) return undefined;
    const checked = resolver.progress.ruledOut[checkpoint.id] ?? [];
    const origin = [...checked].reverse().find(zone => checkpoint.candidates.some(candidate => candidate.zone.address === zone)) ?? resolver.origin;
    const candidate =
        resolver.chosen.get(checkpoint.id) ??
        checkpointDestination(checkpoint, resolver.progress, zone => {
            const path = zoneWalk(model, origin, zone);
            return path.length ? path.length - 1 : Infinity;
        });
    if (!candidate) return undefined;
    resolver.chosen.set(checkpoint.id, candidate);
    return object.door && candidate.door ? candidate.door : candidate.zone;
}
function resolveTargets(model: MapModel, objects: PublicObject[], resolver: Resolver): {targets: PublicObject[]; searched: PublicObject[]; items: number[]} {
    const targets: PublicObject[] = [],
        searched: PublicObject[] = [],
        items: number[] = [],
        starts = new Map<string, number>();
    for (const object of objects) {
        if (object.kind === 'checkpoint') {
            if (!starts.has(object.checkpoint)) starts.set(object.checkpoint, targets.length);
            const checkpoint = resolver.index.get(object.checkpoint),
                subject = checkpoint?.subject;
            const item = subject?.kind === 'item' ? model.layout.items.findIndex(entry => layoutItemKey(entry) === subject.item) : -1;
            if (item >= 0 && !items.includes(item)) items.push(item);
            if (checkpoint && !object.door && !resolver.visited.has(checkpoint.id)) {
                const checked = (resolver.progress.ruledOut[checkpoint.id] ?? []).flatMap(zone => {
                    const candidate = checkpoint.candidates.find(candidate => candidate.zone.address === zone);
                    return candidate ? [candidate.zone] : [];
                });
                if (checked.length) {
                    const count = starts.get(checkpoint.id)!;
                    searched.push(...targets.splice(0, count), ...checked);
                    for (const [id, start] of starts) starts.set(id, Math.max(0, start - count));
                }
                resolver.visited.add(checkpoint.id);
            }
        }
        const target = destinationObject(model, object, resolver);
        if (!target) continue;
        targets.push(target);
        const spot = spotOf(model, target);
        if (spot) resolver.origin = spot.zone;
    }
    return {targets, searched, items};
}

/** 排除过的位置仍能路过、清怪和开门，但不能在那里找到已被排除的随机物品。只收窄本次推演，不改地图或正式关卡数据。 */
function checkpointModel(model: MapModel, resolver: Resolver): MapModel {
    const items = new Map<string, Set<string>>(),
        keys = new Map<number, Set<string>>();
    for (const checkpoint of resolver.index.values()) {
        const allowed = resolveObject(
            {kind: 'checkpoint', address: 'checkpoint/' + checkpoint.id, checkpoint: checkpoint.id, door: false},
            resolver.index,
            resolver.progress
        ).objects;
        const zones = new Set(allowed.map(object => object.address)),
            subject = checkpoint.subject;
        const item =
            subject.kind === 'item'
                ? subject.item
                : subject.kind === 'item-by'
                  ? subject.items[resolver.chosen.get(subject.by)?.zone.address ?? '']
                  : undefined;
        if (item) items.set(item, zones);
        if (subject.kind === 'bulkhead-key') keys.set(subject.key, zones);
    }
    const layout = {
        ...model.layout,
        items: model.layout.items.map(item => {
            const allowed = items.get(layoutItemKey(item));
            return allowed ? {...item, zones: item.zones.filter(zone => allowed.has(zone))} : item;
        }),
        bulkheads: {
            ...model.layout.bulkheads,
            keys: model.layout.bulkheads.keys.map((key, index) => {
                const allowed = keys.get(index);
                return allowed ? {...key, zones: key.zones.filter(zone => allowed.has(zone))} : key;
            })
        }
    };
    return {
        ...model,
        layout,
        chips: model.chips.filter(chip => chip.itemIndex === undefined || layout.items[chip.itemIndex]!.zones.includes(chip.zone)),
        cellAssignments: model.cellAssignments.map(entry => ({...entry, zones: entry.zones.filter(zone => layout.items[entry.item]!.zones.includes(zone))})),
        bulkheadMarkers: model.bulkheadMarkers.filter(marker => marker.kind !== 'key' || layout.bulkheads.keys[marker.index]!.zones.includes(marker.zone))
    };
}
const fillText = (text: PublicText, resolver: Resolver): PublicText => ({
    zh: fillCheckpoints(text.zh, resolver.index, resolver.progress, objectLabel),
    en: fillCheckpoints(text.en, resolver.index, resolver.progress, objectLabel)
});
/** 分队仍按攻略的职责；随机位置由同一队一起查本次目的地。
 *  carries 是这一步各队声明的补给搬运（动画投影，按分队下标）。 */
function resolveParty(
    model: MapModel,
    groups: {players: number[]; to: PublicObject; task?: PublicText; role?: 'carry' | 'guard' | 'code'}[],
    resolver: Resolver,
    carries: ReadonlyMap<number, ResourceCarry> = new Map()
): PartyGroup[] {
    return groups.flatMap((group, groupIndex) => {
        const target = destinationObject(model, group.to, resolver);
        const task = group.task ? fillText(group.task, resolver) : null,
            carry = carries.get(groupIndex) ?? null;
        return target?.kind === 'zone' ? [{players: group.players, to: target.address, task, carry, role: group.role}] : [];
    });
}

/** 这一关的通关流程（攻略的「通关流程」段），检查点按玩家的进度换成答案或候选。 */
export function walkthroughSteps(
    model: MapModel,
    guide: PublicLevelGuide | undefined,
    progress: GuideProgress = emptyProgress(),
    filter: StepFilter = {}
): MapStep[] {
    const route = guide?.sections.route;
    if (route?.status !== 'ready') return [];
    const resolver: Resolver = {index: checkpointIndex(route.steps), progress, origin: model.layout.start, chosen: new Map(), visited: new Set()};
    const map = guide?.sections.map.status === 'ready' ? guide.sections.map : null;
    // 补给搬运按流程步骤序号（从 1 起）与分队下标投影。
    const carries = (index: number) =>
        new Map((filter.animation?.carries ?? []).filter(entry => entry.step === index + 1).map(entry => [entry.group, entry.carry] as const));
    return withPaths(
        model,
        route.steps.map((step, index) => ({
            targets: step.zones,
            text: step.text,
            optional: step.optional,
            branch: step.branch,
            party: step.party,
            actions: step.actions,
            carries: carries(index),
            checkpoints: step.checkpoints,
            commands: step.commands,
            sequence: step.sequence,
            deferObjectives: step.deferObjectives,
            triggers: step.triggers
        })),
        // 流程步骤里写明的防守工具（哨戒炮、C-foam、埋雷）和攻略图上的布防一样挂到动画动作上；站位与守点仍只按攻略图。
        'walk-',
        journeyOptions(
            model,
            guide,
            filter,
            [
                ...(map?.tactics ?? []),
                ...route.steps.flatMap(step => step.tactics.filter(tactic => tactic.kind === 'sentry' || tactic.kind === 'foam' || tactic.kind === 'mine'))
            ],
            map?.zoneTactics ?? [],
            'walk'
        ),
        resolver,
        selectedGuideBranches(route.branchGroups, filter.branches)
    );
}

/** 一种过法的路线点。路线引用到的检查点（随机位置）挂在第一次用到它的那一步上，和通关流程一样在步骤里选答案。 */
export function planSteps(
    model: MapModel,
    plan: PublicPlan,
    guide?: PublicLevelGuide,
    progress: GuideProgress = emptyProgress(),
    filter: StepFilter = {}
): MapStep[] {
    const route = guide?.sections.route;
    const resolver: Resolver = {
        index: checkpointIndex(route?.status === 'ready' ? route.steps : []),
        progress,
        origin: model.layout.start,
        chosen: new Map(),
        visited: new Set()
    };
    const stages: RawStep[] = [],
        attached = new Set<string>();
    const operated = new Set<string>(),
        branches = selectedGuideBranches(route?.status === 'ready' ? route.branchGroups : [], filter.branches);
    const operationSources =
        route?.status === 'ready'
            ? route.steps
                  .filter(step => !step.branch || step.branch.options.some(option => branches.includes(option)))
                  .flatMap(step => {
                      const commands = [...step.commands, ...step.checkpoints.flatMap(checkpoint => checkpoint.commands)];
                      const inferred = stepCommands(model, commands, step.zones, resolver, step.text).filter(
                          input => !input.problem && !commands.some(command => command.text === input.text)
                      );
                      return [
                          ...commands,
                          ...inferred.flatMap(input =>
                              input.zones.flatMap(address => {
                                  const zone = model.byAddress.get(address)?.zone.zone;
                                  return zone === undefined
                                      ? []
                                      : [
                                            {
                                                text: input.text,
                                                purpose: {
                                                    zh: `在 ZONE ${zone} 的终端输入 ${input.text}。`,
                                                    en: `At the terminal in ZONE ${zone}, enter ${input.text}.`
                                                }
                                            }
                                        ];
                              })
                          )
                      ];
                  })
            : [];
    let details: (StepDetail & {commands: PublicCommand[]; checkpoints: string[]; actions: readonly GuideStepAction[]; index: number})[] = [],
        pendingDoor = false,
        lastCellZone: string | null = null;
    const layer = (target: PublicObject) =>
        target.kind === 'objective' ? target.layer : layersOf(model, {targets: [target], text: null, optional: false}, resolver)[0];
    const flush = (sequence?: RawStep['sequence']) => {
        if (!details.length) return;
        const checkpoints = [...new Set(details.flatMap(entry => entry.checkpoints))]
            .filter(id => !attached.has(id))
            .flatMap(id => {
                attached.add(id);
                const checkpoint = resolver.index.get(id);
                return checkpoint ? [checkpoint] : [];
            });
        const targets = details.flatMap(entry => entry.targets),
            commands = details.flatMap(entry => entry.commands);
        const texts = details.flatMap(entry => (entry.text ? [entry.text] : []));
        const ending = guideObjectiveCompletionZone(model.layout, targets);
        const nativeFinal =
            ending && route?.status === 'ready'
                ? route.steps.filter(step => step.sequence?.operations?.length && step.zones.some(target => target.address === ending))
                : [];
        const nativeCells =
            route?.status === 'ready'
                ? route.steps.filter(
                      step =>
                          step.sequence?.operations?.some(identity =>
                              (model.layout.effects ?? []).some(effect => effect.on === 'generator-cell' && nativeEffectIdentity(effect) === identity)
                          ) &&
                          lastCellZone &&
                          step.zones.some(source => source.address === lastCellZone) &&
                          route.steps[route.steps.indexOf(step) + 1]?.zones.some(target => {
                              const zone = model.layout.zones.find(zone => zone.door?.address === target.address);
                              return (
                                  target.kind === 'door' &&
                                  zone?.door?.lock.kind === 'generator' &&
                                  plan.route.some(point => point.at.address === target.address || objectZone(model, point.at) === zone.address)
                              );
                          })
                  )
                : [];
        const cell = nativeCells.length === 1 ? nativeCells[0] : undefined;
        const atReceiver = cell && objectZone(model, cell.zones.at(-1)!) === objectZone(model, targets.at(-1)!);
        const declared = nativeFinal.length === 1 ? nativeFinal[0] : atReceiver ? cell : undefined;
        stages.push({
            actions: details.flatMap(entry => entry.actions),
            span: [Math.min(...details.map(entry => entry.index)), Math.max(...details.map(entry => entry.index))],
            text: texts.length ? {zh: texts.map(text => text.zh).join('\n'), en: texts.map(text => text.en).join('\n')} : null,
            targets,
            optional: false,
            details,
            commands,
            checkpoints,
            ...(sequence
                ? {sequence, sequenceZone: objectZone(model, targets.at(-1)!) ?? ''}
                : declared
                  ? {sequence: declared.sequence}
                  : cell
                    ? {deferObjectives: [cell.sequence!.objective]}
                    : {})
        });
        details = [];
        pendingDoor = false;
    };
    for (const [index, point] of plan.route.entries()) {
        const previous = plan.route[index - 1],
            at = point.at;
        if (point.sequence) flush();
        if (previous && layer(previous.at) !== layer(at)) flush();
        const zone = objectZone(model, at);
        if (zone && model.layout.items.some(item => item.kind === 'power-cell' && item.zones.includes(zone))) lastCellZone = zone;
        // A tactical route uses the same terminal operation as the main procedure.
        // Bind it to this native terminal's controls, once; matching the verb alone
        // must never grant access to controls on a different terminal.
        const verbs = new Set(
            (model.layout.terminals ?? [])
                .filter(terminal => terminal.zone === zone)
                .flatMap(terminal => terminal.controls.map(control => control.command.toUpperCase()))
        );
        const shared = operationSources.filter(
            command => verbs.has(command.text.split(' ')[0]!.toUpperCase()) && commandSites(model, [command], resolver).zones.includes(zone ?? '')
        );
        const inherited = shared.filter(command => {
            const key = zone + '|' + command.text;
            if (operated.has(key)) return false;
            operated.add(key);
            return true;
        });
        const commands = [...point.commands, ...inherited].filter((command, index, list) => list.findIndex(other => other.text === command.text) === index);
        details.push({
            text: point.how ?? null,
            targets: [at],
            commands,
            checkpoints: at.kind === 'checkpoint' ? [at.checkpoint] : [],
            actions: point.actions,
            index
        });
        if (point.sequence) {
            flush(point.sequence);
            continue;
        }
        const door = at.kind === 'door' ? model.layout.zones.find(zone => zone.door?.address === at.address)?.door : undefined;
        const atObject = at.kind === 'zone' && model.layout.items.some(item => item.zones.includes(at.address) && item.target !== 'power-cell-pool');
        const meaningful = !!point.how && !/^Follow the route to the door into ZONE \d+ and complete its scan before crossing\.$/.test(point.how.en ?? '');
        const next = plan.route[index + 1]?.at,
            sameCheckpoint = at.kind === 'checkpoint' && next?.kind === 'checkpoint' && at.checkpoint === next.checkpoint;
        if (
            !sameCheckpoint &&
            (at.kind === 'terminal' || at.kind === 'objective' || at.kind === 'checkpoint' || atObject || meaningful || (pendingDoor && at.kind === 'zone'))
        )
            flush();
        else if (door && (door.scan?.alarm || door.lock.kind !== 'none')) pendingDoor = true;
        if (zone && details.length > 1 && plan.route.slice(0, index).some(prior => prior.at.address === point.at.address) && point.how) flush();
    }
    flush();
    return withPaths(model, stages, plan.strategy + '-', journeyOptions(model, guide, filter, plan.tactics, plan.zoneTactics, plan.strategy), resolver);
}

const empty = () => ({
    zones: new Set<string>(),
    doors: new Set<string>(),
    chips: new Set<string>(),
    relations: new Set<string>(),
    objectives: new Set<string>(),
    bulkheads: new Set<string>(),
    bulkheadLinks: new Set<string>(),
    pairs: new Set<string>(),
    paths: null as MapPath[] | null
});

/** 一个地图对象属于哪些配对：钥匙与它的门、电池与它的发电机和门。 */
export function pairsOf(model: MapModel, address: string): string[] {
    const chip = model.chips.find(entry => entry.address === address);
    const key = (identity: {number: number} | undefined) => (identity ? [pairId({kind: 'keycard', number: identity.number})] : []);
    const cells = (numbers: number[] | undefined) => (numbers ?? []).map(number => pairId({kind: 'power-cell', number}));
    if (chip) return [...key(chip.keyIdentity), ...cells(chip.cellNumbers)];
    const marker = model.bulkheadMarkers.find(entry => entry.address === address);
    if (marker) {
        const controller = marker.kind === 'dc' ? marker.index : model.layout.bulkheads.keys[marker.index]?.controller;
        const identity = controller === null || controller === undefined ? undefined : model.bulkheadIdentities.get(controller);
        return identity ? [pairId({kind: 'bulkhead-key', number: identity.number})] : [];
    }
    if (model.doors.has(address))
        return [...key(model.keyIdentities.get(address)), ...cells(model.cellAssignments.filter(entry => entry.door === address).map(entry => entry.number))];
    return [];
}

/** 悬停或选中一个对象时要突出的全部内容：它本身、它里面的东西、与它有关的关系线。 */
export function emphasisFor(model: MapModel, address: string): MapEmphasis {
    const result = empty();
    const bulkheadConnections = (starts: string[]) => {
        const add = (address: string) => {
            const marker = model.bulkheadMarkers.find(entry => entry.address === address);
            if (marker) {
                result.bulkheads.add(address);
                result.zones.add(marker.zone);
            }
            const door = model.doors.get(address);
            if (door) {
                result.doors.add(address);
                result.zones.add(door.zone);
            }
        };
        // 只显示这次选择的直接相邻关系；钥匙不会穿过控制器继续高亮下游门或其他钥匙。
        for (const address of starts) {
            add(address);
            for (const link of model.bulkheadLinks.filter(entry => entry.source === address || entry.target === address)) {
                result.bulkheadLinks.add(link.id);
                add(link.source);
                add(link.target);
            }
        }
    };
    const addChip = (chipAddress: string) => {
        const chip = model.chips.find(entry => entry.address === chipAddress) ?? model.mechanisms.find(entry => entry.address === chipAddress);
        if (!chip) return;
        result.chips.add(chip.address);
        result.zones.add(chip.zone);
    };
    const addRelation = (relation: MapModel['relations'][number]) => {
        result.relations.add(relation.id);
        addChip(relation.source);
        if (model.doors.has(relation.target)) result.doors.add(relation.target);
        if (relation.target.startsWith('objective/')) result.objectives.add(relation.target);
        addChip(relation.target);
    };
    const zone = model.byAddress.get(address);
    if (zone) {
        result.zones.add(address);
        bulkheadConnections(model.bulkheadMarkers.filter(entry => entry.zone === address).map(entry => entry.address));
        if (zone.zone.door) result.doors.add(zone.zone.door.address);
        for (const child of model.zones) if (child.zone.parent === address && child.zone.door) result.doors.add(child.zone.door.address);
        const contained = new Set([...model.chips, ...model.mechanisms].filter(entry => entry.zone === address).map(entry => entry.address));
        for (const chip of [...model.chips, ...model.mechanisms].filter(entry => contained.has(entry.address))) {
            addChip(chip.address);
            for (const relation of model.relations.filter(entry => entry.source === chip.address)) addRelation(relation);
        }
        // 指向本区门或本区发电机的物品也连过来：知道这扇门的钥匙在哪。
        for (const relation of model.relations.filter(
            entry => (result.doors.has(entry.target) && model.doors.get(entry.target)?.zone === address) || contained.has(entry.target)
        ))
            addRelation(relation);
        return result;
    }
    const chip = model.chips.find(entry => entry.address === address);
    if (chip) {
        const group =
            chip.itemIndex === undefined || chip.generatorIndex !== undefined ? [chip] : model.chips.filter(entry => entry.itemIndex === chip.itemIndex);
        for (const member of group) {
            addChip(member.address);
            for (const relation of model.relations.filter(entry => entry.source === member.address)) addRelation(relation);
        }
        if (chip.kind === 'generator') {
            for (const relation of model.relations.filter(entry => entry.target === chip.address)) addRelation(relation);
            for (const cell of cellChipsFor(model, chip.doorAddress!)) addChip(cell);
        }
        if (chip.objectiveKind === 'generator' || chip.objectiveKind === 'generator-cluster') {
            // 簇里的每台发电机共用同一批电池关系（关系只连到簇的第一台）。
            const siblings = new Set(model.chips.filter(entry => entry.itemIndex === chip.itemIndex && entry.zone === chip.zone).map(entry => entry.address));
            for (const relation of model.relations.filter(entry => siblings.has(entry.target))) addRelation(relation);
        }
        for (const id of pairsOf(model, address)) result.pairs.add(id);
        return result;
    }
    const mechanism = model.mechanisms.find(entry => entry.address === address);
    if (mechanism) {
        const members =
            mechanism.kind === 'password'
                ? model.mechanisms.filter(
                      entry => entry.kind === 'password' && entry.terminal.address === mechanism.terminal.address && entry.groupIndex === mechanism.groupIndex
                  )
                : [mechanism];
        for (const member of members) {
            addChip(member.address);
            // 密码只指向受保护终端；不会继续沿终端指令把后面的门/路线也带亮。
            for (const relation of model.relations.filter(entry => entry.source === member.address || entry.target === member.address)) addRelation(relation);
        }
        return result;
    }
    const bulkhead = model.bulkheadMarkers.find(entry => entry.address === address);
    if (bulkhead) {
        const candidates = bulkhead.kind === 'key' ? model.bulkheadMarkers.filter(entry => entry.kind === 'key' && entry.index === bulkhead.index) : [bulkhead];
        bulkheadConnections(candidates.map(entry => entry.address));
        for (const id of pairsOf(model, address)) result.pairs.add(id);
        return result;
    }
    const door = model.doors.get(address);
    if (door) {
        result.doors.add(address);
        result.zones.add(door.zone);
        if (door.parent) result.zones.add(door.parent);
        bulkheadConnections([address]);
        for (const relation of model.relations.filter(entry => entry.target === address || entry.target === generatorAddress(address))) addRelation(relation);
        for (const cell of cellChipsFor(model, address)) addChip(cell);
        for (const id of pairsOf(model, address)) result.pairs.add(id);
        return result;
    }
    if (address.startsWith('objective/')) {
        // Main / Secondary / Overload 是任务分组；突出本组有证据的对象，不创造地图终点。
        for (const member of model.chips.filter(entry => entry.itemIndex !== undefined && model.layout.items[entry.itemIndex]!.target === address))
            addChip(member.address);
        return result;
    }
    return null;
}

/** 悬停或点住一步：只画这一步队员走的路线（不叠加物品关系线），突出它涉及的区域、门、物品与目标。 */
export function emphasisForStep(model: MapModel, step: MapStep): MapEmphasis {
    const result = empty();
    result.paths = step.paths;
    for (const zone of step.zones) result.zones.add(zone);
    // 这一步拿起或用掉的东西：钥匙与它的门，电池与分到的发电机和门；不画连线，路线本身就是搬运的路。
    for (const {pair} of step.pairs) {
        result.pairs.add(pairId(pair));
        if (pair.kind === 'bulkhead-key') {
            result.bulkheads.add(pair.door);
            for (const marker of model.bulkheadMarkers.filter(entry => entry.kind === 'key' && pair.keys.includes(entry.index)))
                result.bulkheads.add(marker.address);
            continue;
        }
        result.doors.add(pair.door);
        for (const chip of model.chips.filter(
            entry => entry.itemIndex !== undefined && pair.items.includes(entry.itemIndex) && pair.zones.includes(entry.zone)
        ))
            result.chips.add(chip.address);
        if (pair.kind === 'power-cell') result.chips.add(generatorAddress(pair.door));
    }
    for (const target of step.targets) {
        if (target.kind === 'door') {
            result.doors.add(target.address);
            const door = model.doors.get(target.address);
            if (door) {
                result.zones.add(door.zone);
                if (door.parent) result.zones.add(door.parent);
            }
        } else if (target.kind === 'objective') {
            for (const chip of model.chips.filter(entry => entry.itemIndex !== undefined && model.layout.items[entry.itemIndex]!.target === target.address)) {
                result.chips.add(chip.address);
                result.zones.add(chip.zone);
            }
        } else {
            const zone = objectZone(model, target);
            if (zone) result.zones.add(zone);
            if (model.mechanisms.some(marker => marker.address === target.address)) result.chips.add(target.address);
        }
    }
    // 二选一的物品：每个候选位置都高亮。
    for (const chip of model.chips.filter(entry => entry.itemIndex !== undefined && step.items.includes(entry.itemIndex))) result.chips.add(chip.address);
    return result;
}

const terminalCatalog = defineDataResource(
    'data/level-guides/reference/terminal-commands.json',
    value => value as {commands: {level: string; zone: string; command: string; intent: string; source: {block: string; id: number; field: string}}[]}
);
