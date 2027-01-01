import {canonicalProjectionJson, jsonEqual, deepCopyForgeJson} from '../json.ts';
import type {AudioSource} from '../resource-contracts.ts';
import {t as authoringText} from '../../shared/i18n/i18n.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {createSceneScan, sceneScanStartFilter, sceneScans, type CreateSceneScanOptions} from './map-native-scene-scan.ts';
import {createTerminalPlacement} from './map-native-terminal.ts';
import {blockFor} from './map-native-lookup.ts';
import {editNativeBlock} from './map-native-document.ts';
import {isNativeBlock, nativeNumber, nativeObject, nativeObjects, nativeString} from './map-native-values.ts';
import type {NativeDataBlock, NativeEditingDocument, NativeGameData, NativeGameDocument} from './map-native-types.ts';
import {terminalCommandLimit} from './map-terminal-layout.ts';
import {eventWaveGroups} from './map-wave-data.ts';
import {requireWave, waveForSettingsId, waveNativeRows} from './map-waves.ts';
import {createAudioEvent, doorTriggers, zoneTriggers} from './map-native-audio.ts';
import type {MapProject, NativeBlock, NativeMapProject} from './map-types.ts';
import type {CustomSound} from '../custom-sound.ts';
import {nextWaveBlockId} from './map-native-ids.ts';
import {nativeAchievementKeys} from './map-native-achievements.ts';
import {finiteSingle} from './map-room-point.ts';
import {isTextResource, lowerTextResource, singleTextResource} from '../text-resource.ts';
import type {JsonValue} from '../contracts.ts';
import {copyNativeText} from './map-native-text.ts';
import {nativeSingleMax} from '../native-single.ts';
import {zoneLandingFilter} from './map-native-codec.ts';

export const terminalActions: [string, string, number][] = [
    ['lights-off', 'mapNativeCommands.lightsOff', 3],
    ['lights-on', 'mapNativeCommands.lightsOn', 4],
    ['lights-cycle', 'mapNativeCommands.temporaryBlackout', 3],
    ['fog', 'mapNativeCommands.changeFog', 6],
    ['reinforcements', 'mapShell.reinforcements', 9],
    ['wave', 'mapNativeCommands.spawnWave', 9],
    ['enemy-wave', 'mapNativeCommands.specificEnemyFiniteWave', 9],
    ['stop-wave', 'mapNativeCommands.stopWaves', 10],
    ['open-door', 'mapNativeAudio.openSecurityDoor', 1],
    ['unlock-door', 'mapNativeAudio.unlockSecurityDoor', 2],
    ['lock-door', 'mapNativeCommands.lockSecurityDoor', 20],
    ['scan', 'mapNativeCommands.startScan', 22],
    ['sound', 'mapNativeCommands.playGameSound', 5],
    ['dialogue', 'mapNativeCommands.playCharacterDialogue', 28],
    // 下面几种都按原版关卡里的真实用法写：提示文字走 `WardenIntel`（原版 68 条 Type 0 纯提示），
    // 子目标走 `CustomSubObjectiveHeader/CustomSubObjective`，加时走 `Duration`（原版 12 条，180–540 秒）。
    ['message', 'mapNativeCommands.wardenMessage', 0],
    ['sub-objective', 'mapNativeCommands.updateSubObjective', 11],
    ['timer-add', 'mapNativeCommands.addToTimer', 24],
    ['complete-objective', 'mapNativeCommands.forceCompleteObjective', 12],
    ['win', 'mapNativeCommands.forceInstantWin', 27],
    ['win-on-death', 'mapNativeCommands.winOnDeath', 26],
    // 其余原版事件类型（catalog/native/native-event-types.json），字段按原版样本的用法写。
    ['spawn-on-point', 'mapNativeCommands.spawnOnPoint', 16],
    ['lights-zone', 'mapNativeCommands.zoneLights', 13],
    ['lights-zone-toggle', 'mapNativeCommands.zoneLightsToggle', 14],
    ['fog-cycle', 'mapNativeCommands.fogCycle', 31],
    ['stop-cycle', 'mapNativeCommands.stopCycle', 32],
    ['animation', 'mapNativeCommands.objectAnimation', 15],
    ['nav-marker', 'mapNativeCommands.navMarker', 17],
    ['light-object', 'mapNativeCommands.objectLight', 23],
    ['terminal-command', 'mapNativeCommands.terminalCommandShown', 21],
    ['dimension-flash', 'mapNativeCommands.dimensionFlash', 7],
    ['dimension-warp', 'mapNativeCommands.dimensionWarp', 8],
    ['clear-dimension', 'mapNativeCommands.clearDimension', 30],
    ['step-objective', 'mapNativeCommands.stepObjective', 18],
    ['reset-timer', 'mapNativeCommands.resetTimer', 25],
    ['achievement', 'mapNativeCommands.unlockAchievement', 29],
    ['set-switch', 'mapNativeCommands.setSwitch', 19],
    ['event-break', 'mapNativeCommands.eventBreak', 999],
    // 原版事件类型里没有的效果：只在翻译成行为图的区域事件时机里用（`map-zone-events.ts`），原版事件表的效果菜单不列。
    ['noise', 'mapNativeCommands.alertNearbyEnemies', -1],
    ['start-wave', 'mapNativeCommands.spawnWave', -1]
];
/** 只有翻译成行为图的时机才能用的效果。 */
export const behaviorOnlyActions = new Set(['noise', 'start-wave']);
/** 效果选单的分组：同一组的效果在选单里挨着放。 */
export const effectActionGroups: readonly (readonly [string, readonly string[]])[] = [
    ['mapNativeCommands.groupEnemies', ['reinforcements', 'stop-wave', 'spawn-on-point', 'noise', 'start-wave']],
    ['mapNativeCommands.groupDoors', ['open-door', 'unlock-door', 'lock-door', 'scan']],
    ['mapNativeCommands.groupEnvironment', ['lights-off', 'lights-on', 'lights-cycle', 'lights-zone', 'lights-zone-toggle', 'fog', 'fog-cycle', 'stop-cycle']],
    ['mapNativeCommands.groupSceneObjects', ['animation', 'nav-marker', 'light-object', 'terminal-command']],
    ['mapNativeCommands.groupDimensions', ['dimension-flash', 'dimension-warp', 'clear-dimension']],
    ['mapNativeCommands.groupSoundText', ['sound', 'dialogue', 'message', 'sub-objective']],
    ['mapNativeCommands.groupObjective', ['step-objective', 'timer-add', 'reset-timer', 'complete-objective', 'win', 'win-on-death', 'achievement']],
    ['mapNativeCommands.groupFlow', ['set-switch', 'event-break']]
];
/** 要指名场景物体（原版 `WorldEventObjectFilter`）的效果；维度的两种只在要指定落点时才填。 */
const objectActions = new Set(['spawn-on-point', 'animation', 'nav-marker', 'light-object', 'terminal-command']);
/** 事件的 `Layer` 写的是目标所在的层，不是宿主的层：门效果和强制完成目标。 */
const layerActions = (action: string) => action.endsWith('-door') || action === 'complete-objective';
export const dimensionActions = new Set(['dimension-flash', 'dimension-warp', 'clear-dimension']);
/** 关卡开关（原版 `WorldEventConditionPair`）的槽数，和循环效果（`SustainedEvent*`）的槽数。 */
const switchCount = 16;
const cycleSlotCount = 4;
/** 一个关卡开关的读写：`index` 是槽位，`on` 是要写入或要求的状态。 */
export interface SwitchState {
    index: number;
    on: boolean;
}
/** 循环效果：占哪个槽、切几次（-1 一直循环到被停止）、每段多久、开始前等多久。 */
export interface CycleOptions {
    slot: number;
    states: number;
    seconds: number;
    startDelay: number;
}
export interface ControlEventOptions {
    /** Transient editor-only enemy dependencies; resolved before ordinary wave-list submission. */
    waveEnemies?: number[];
    effectId?: string;
    fog?: NativeBlock;
    /** 刷波次效果的开始时机，随表单的一次保存写进工程（不进原生事件）。 */
    waveStarts?: import('./map-types.ts').MapWaveStart[];
    /** Existing library wave IDs in author order; duplicates are intentional. */
    project?: MapProject;
    waveIds?: string[];
    waveResource?: {host: string; ordinal: number};
    /** Native request options belong to the host, independently of the named wave's composition. */
    waveData?: {AreaDistance?: number; SpawnDelay?: number; TriggerAlarm?: boolean; IntelMessage?: JsonValue; WorldEventObjectFilterSpawnPoint?: string};
    /** 触发时屏幕上显示的一行提示（原版 `WardenIntel`）；`header`/`subObjective` 是子目标的标题和正文；`seconds` 是加时秒数。 */
    message?: JsonValue;
    /** 只给「全队闪入维度」：闪入到时回来那一刻屏幕上显示的一行提示。原版闪入回来时没有事件表，所以同一条效果里
     *  再写一条纯提示事件，延迟 = 本效果的延迟 + 闪入秒数，秒数仍只在 `seconds` 一处。 */
    returnMessage?: JsonValue;
    header?: JsonValue;
    subObjective?: JsonValue;
    seconds?: number;
    /** 原版事件的实际坐标和已核实成就键；与原生字段同源，不另存位置表。 */
    position?: [number, number, number];
    achievementKey?: string;
    /** `object` 是场景物体名；`enabled` 是原版同名开关（开 / 关、播放 / 复位、显示 / 隐藏）；`count` 是刷怪只数或目标推进步数；
     *  `dimension`、`clearDimension` 给维度效果；`terminalCommand`、`terminalRule` 给终端命令显隐；`switchState` 是
     *  「设置关卡开关」写入的开关，`when` 是其他效果执行前要求的开关状态；`cycle` 给循环雾和停止循环。 */
    object?: string;
    enabled?: boolean;
    count?: number;
    dimension?: number;
    clearDimension?: boolean;
    /** 维度效果送到的区域号（原版 `LocalIndex`，在目标维度、事件所在层里数）；缺省 0，即原版默认。 */
    landingZone?: number;
    terminalCommand?: number;
    terminalRule?: number;
    switchState?: SwitchState;
    when?: SwitchState;
    cycle?: CycleOptions;
    /** 惊动附近敌人：噪音的外圈与内圈半径（米）。 */
    noiseRadius?: number;
    noiseRadiusMin?: number;
    /** 触发源：只用于「区域里的物体被触发」，写进每条事件的 `WorldEventTriggerObjectFilter`。 */
    source?: string;
    /** 「播放声音」选的事件来自作者的音频包：事件编号写进 `soundId`，这个包随编码写进 `project.audio`，导出时按事件编号带上。 */
    audioClip?: CustomSound;
    audioSource?: AudioSource;
    /** 「启动扫描」：`newSceneScan` 在保存时先在所选宿主上装一个新扫描（先引用所选原版扫描）再启动它，
     *  取代 `sceneScanId`；`staticPoints` 是原版事件的 `UseStaticBioscanPoints`，让扫描用区域里预先摆好的扫描点（未实测）。 */
    newSceneScan?: CreateSceneScanOptions;
    staticPoints?: boolean;
    /** 门效果（打开 / 解锁 / 锁上安全门）的门所在层：门在别层时写，缺省是宿主的 `layer`。次要 / 附加层的隔离门是那一层
     *  根区域（区域 0）的入口门，所以 `doorLayer` 为 1、2 时 `targetZone` 可以是 0；原版 R8C1 主要层终端开附加层就是这样写的。
     *  「强制完成目标」要完成的是哪一层的目标也写在这里：`layer` 始终是宿主所在的层。 */
    doorLayer?: number;
    zoneIndex: number;
    action: string;
    fogId?: number;
    waveSettings?: number;
    wavePopulation?: number;
    enemyId?: number;
    sceneScanId?: string;
    targetZone?: number;
    layer?: number;
    soundId?: number;
    subtitleId?: number;
    dialogueId?: number;
    delay?: number;
    blackoutDuration?: number;
    fogTransition?: number;
    spawnDelay?: number;
}
interface TerminalCommandOptions extends ControlEventOptions {
    terminalIndex?: number;
    command: string;
    appendTo?: string;
    commandRule?: number;
    /** 指令说明（原生 `CommandDesc`，玩家在终端 COMMANDS 列表里读到的那一句）；不填用 `terminalCommandDescription` 的默认句。 */
    description?: JsonValue;
}
/** 终端指令名的唯一规则（编辑器、导出检查、各入口都用它）：原生 `Command` 是一段字符串，玩家在终端里按空格分隔输入，
 *  所以只拒绝空的和带空白的；大小写、符号、长度都是作者的选择。返回给作者看的问题，没问题为 null。 */
export function terminalCommandProblem(command: string): string | null {
    if (!command.trim()) return t('mapShell.terminalCommand.empty');
    if (/\s/.test(command.trim())) return t('mapShell.terminalCommand.space');
    return null;
}
/** 同一台终端上的两个指令名是不是同一条：游戏注册指令和查询玩家输入时都先把指令名转成小写（artifacts/work/termcase
 *  的反汇编），所以 `OpenGate` 与 `opengate` 是同一条。只用来比较，作者写的大小写原样保存。添加、改名与导出检查都用它。 */
export function sameTerminalCommand(a: string, b: string): boolean {
    return a.trim().toLowerCase() === b.trim().toLowerCase();
}
/** 重名只按一台终端判断：同一台终端上两条同名指令玩家只能执行到一条；不同终端各有自己的指令表，可以同名。 */
export function commandTaken(terminal: NativeBlock | undefined, command: string): boolean {
    return nativeObjects(terminal?.UniqueCommands).some(row => sameTerminalCommand(nativeString(row.Command) ?? '', command));
}
/** 新指令的默认说明：按它做的事写一句作者当前语言的话，作者可以在指令上改写。 */
export function terminalCommandDescription(
    game: NativeGameDocument,
    data: NativeGameData,
    options: Pick<ControlEventOptions, 'action' | 'enemyId' | 'waveIds' | 'project'>
): string {
    const definition = terminalActions.find(row => row[0] === options.action);
    if (options.action === 'enemy-wave') {
        const enemy = blockFor(game, data, 'Enemy', options.enemyId ?? 0);
        return t('mapShell.terminalCommand.descEnemy', {enemy: nativeString(enemy?.name) ?? String(options.enemyId ?? '')});
    }
    if (options.action === 'reinforcements' && options.project) {
        const names = (options.waveIds ?? []).flatMap(id => {
            const wave = options.project?.waves?.find(row => row.id === id);
            return wave ? [wave.name] : [];
        });
        if (names.length) return t('mapShell.terminalCommand.descWaves', {waves: names.join(' · ')});
    }
    return definition ? t(definition[1]) : t('mapShell.terminalCommand.descDefault');
}
const nativeBlockArray = (value: NativeBlock[string] | undefined, label: string): NativeBlock[] => {
    if (!Array.isArray(value) || !value.every(isNativeBlock)) throw Error('Invalid ' + label);
    return value;
};
const layoutZones = (layout: NativeBlock): NativeBlock[] => nativeBlockArray(layout.Zones, 'LevelLayout zones');
/** 原版文字字段既可以是文本块编号也可以是直接写的字；简单表单只接管直接写的字，编号留给详细编辑器。 */
const textField = (value: NativeBlock[string] | undefined): string | undefined => (typeof value === 'string' && value ? value : undefined);
export function addTerminalCommand(
    game: NativeGameDocument,
    data: NativeGameData,
    layoutId: number,
    {
        zoneIndex,
        terminalIndex = 0,
        command: written,
        appendTo = '',
        action,
        commandRule = 0,
        description,
        fogId = 0,
        waveSettings = 0,
        wavePopulation = 0,
        enemyId = 0,
        sceneScanId = '',
        targetZone = zoneIndex,
        layer = 0,
        soundId = 0,
        subtitleId = 0,
        dialogueId = 0,
        delay = 0,
        blackoutDuration = 5,
        fogTransition = 3,
        spawnDelay = 0,
        ...custom
    }: TerminalCommandOptions
): void {
    const definition = terminalActions.find(row => row[0] === action);
    if (!definition) throw Error(authoringText('authoringMessages.mapNativeCommands.choose_a_terminal_action_a347c0', {}));
    const command = written.trim(),
        problem = appendTo ? null : terminalCommandProblem(command);
    if (problem) throw Error(problem);
    if (![0, 1, 2].includes(commandRule)) throw Error(authoringText('authoringMessages.mapNativeCommands.choose_a_valid_command_usage_753910', {}));
    const layout = blockFor(game, data, 'LevelLayout', layoutId);
    if (!layout) throw Error(authoringText('authoringMessages.mapNativeCommands.the_terminal_layout_does_not_2ffa7a', {}));
    const zones = layoutZones(layout),
        zone = zones.find(candidate => nativeNumber(candidate.LocalIndex) === zoneIndex);
    if (!zone) throw Error(authoringText('authoringMessages.mapNativeCommands.the_terminal_zone_does_not_1dfac0', {}));
    const terminals = zone.TerminalPlacements === undefined ? [] : nativeBlockArray(zone.TerminalPlacements, 'terminal placements');
    if (!Number.isInteger(terminalIndex) || terminalIndex < 0 || terminalIndex > terminals.length)
        throw Error(t('authoringMessages.mapNativeCommands.choose_a_terminal_in_this_6be1dd'));
    const selected = terminals[terminalIndex],
        commands = selected?.UniqueCommands === undefined ? [] : nativeBlockArray(selected.UniqueCommands, 'terminal commands');
    if (appendTo && !commands.some(candidate => nativeString(candidate.Command) === appendTo))
        throw Error(t('authoringMessages.mapNativeCommands.this_terminal_command_no_longer_3b3b0a'));
    if (!appendTo && commands.length >= terminalCommandLimit) throw Error(t('authoringMessages.mapNativeCommands.this_terminal_is_full_five_019ddc'));
    if (!appendTo && commandTaken(selected, command)) throw Error(t('mapShell.terminalCommand.taken', {command}));
    const newTerminal = terminalIndex === terminals.length ? createTerminalPlacement(data) : null;
    const events = controlEvents(game, data, layoutId, {
        zoneIndex,
        action,
        fogId,
        waveSettings,
        wavePopulation,
        enemyId,
        sceneScanId,
        targetZone,
        layer,
        soundId,
        subtitleId,
        dialogueId,
        delay,
        blackoutDuration,
        fogTransition,
        spawnDelay,
        ...custom
    });
    editNativeBlock(game, data, 'LevelLayout', layoutId, root => {
        const rootZones = layoutZones(root),
            target = rootZones.find(candidate => nativeNumber(candidate.LocalIndex) === zoneIndex);
        if (!target) throw Error(authoringText('authoringMessages.mapNativeCommands.the_terminal_zone_does_not_1dfac0', {}));
        target.ForbidTerminalsInZone = false;
        const targetTerminals = target.TerminalPlacements === undefined ? [] : nativeBlockArray(target.TerminalPlacements, 'terminal placements');
        target.TerminalPlacements = targetTerminals;
        if (terminalIndex === targetTerminals.length) {
            if (!newTerminal) throw Error('Missing new terminal');
            targetTerminals.push(newTerminal);
        }
        const text =
            copyNativeText(game, data, description) ??
            singleTextResource(terminalCommandDescription(game, data, {action, enemyId, waveIds: custom.waveIds, project: custom.project}));
        const terminal = targetTerminals[terminalIndex];
        if (!terminal) throw Error(authoringText('authoringMessages.mapNativeCommands.the_selected_terminal_does_not_c30b2a', {}));
        const terminalCommands = terminal.UniqueCommands === undefined ? [] : nativeBlockArray(terminal.UniqueCommands, 'terminal commands');
        terminal.UniqueCommands = terminalCommands;
        if (appendTo) {
            const existing = terminalCommands.find(candidate => nativeString(candidate.Command) === appendTo);
            if (!existing) throw Error(authoringText('authoringMessages.mapNativeCommands.the_selected_terminal_command_does_c94bc6', {}));
            const commandEvents = existing.CommandEvents === undefined ? [] : nativeBlockArray(existing.CommandEvents, 'command events');
            existing.CommandEvents = commandEvents;
            commandEvents.push(...events);
            return;
        }
        terminalCommands.push({
            Command: command,
            CommandDesc: text,
            PostCommandOutputs: [{LineType: 0, Output: text, Time: 0}],
            CommandEvents: events,
            SpecialCommandRule: commandRule
        });
    });
}

const zoneControlTriggers = [...doorTriggers, ...zoneTriggers].map(([key]) => key);
/** The block an authored request needs: the existing identical one, or a new one under the next free
 *  UInt16 ID. Both wave tables are addressed by 16 bits at the wave object, so neither may start at a
 *  constant above 65535 the way a 32-bit table may. */
function authoredWaveBlock(
    game: NativeGameDocument,
    data: NativeGameData,
    type: 'SurvivalWaveSettings' | 'SurvivalWavePopulation',
    fields: NativeBlock,
    name: string
): number {
    const existing = game.blocks[type]?.find(row => Object.entries(fields).every(([key, value]) => key === 'name' || jsonEqual(row[key], value)));
    const id = existing?.persistentID ?? nextWaveBlockId(game, data, type);
    if (!existing) (game.blocks[type] ??= []).push({...fields, persistentID: id, name});
    return id;
}
/** Reinforcements reference the existing ordered library waves. */
function reinforcementEvents(game: NativeGameDocument, data: NativeGameData, layoutId: number, options: ControlEventOptions): NativeBlock[] {
    const project = options.project;
    if (!project) throw Error(t('mapProject.wave_project_required'));
    const ids = options.waveIds;
    if (!ids?.length) throw Error(t('mapProject.wave_missing', {wave: ''}));
    const id = options.effectId ?? crypto.randomUUID();
    return ids.flatMap((waveId, ordinal) => {
        const wave = requireWave(project, waveId);
        return waveNativeRows(game, data, wave).map((row, index) => {
            const [event] = controlEvents(game, data, layoutId, {
                ...options,
                waveIds: undefined,
                action: 'wave',
                waveSettings: row.settings,
                wavePopulation: row.population,
                delay: (options.delay ?? 0) + row.delay,
                spawnDelay: options.waveData?.SpawnDelay ?? 0,
                effectId: undefined,
                message: index === 0 && ordinal === 0 ? options.message : undefined
            });
            return {...event, Type: 9, authorId: `fx/${id}/reinforcements/${ordinal}/${index}`};
        });
    });
}
export interface ControlEffectGroup {
    id: string;
    indices: number[];
    options: ControlEventOptions | null;
}
/** 事件是否属于这条效果。作者写的效果按 `fx/<id>/` 身份认：改增援波次列表会就地重写同一波次的所有事件组，
 *  事先记下的下标到写入时已经不对；导入的原版事件没有身份，只能按下标认，它们也不会被重写。 */
export type EffectMember = (event: NativeBlock, index: number) => boolean;
export function effectMember(group: ControlEffectGroup): EffectMember {
    if (group.id.startsWith('imported:')) return (_, index) => group.indices.includes(index);
    return event => nativeString(event.authorId)?.split('/')[1] === group.id;
}
/** Grouping IDs carry identity only. All editable values are read from the native events themselves.
 *  `project` 是往返必需的（合同 §4.2.10）：增援组用组内事件的 `WaveSettings` 经 bindings 反查库波次，
 *  重新编码时带着同一串 `waveIds`，既不新建波次也不改动作者工程。 */
export function controlEffectGroups(events: readonly NativeBlock[], game: NativeGameDocument, data: NativeGameData, project: MapProject): ControlEffectGroup[] {
    const groups = new Map<string, number[]>();
    events.forEach((event, index) => {
        const match = nativeString(event.authorId)?.match(/^fx\/([^/]+)\/([^/]+)\/\d+\/\d+$/),
            id = match?.[1] ?? 'imported:' + index;
        groups.set(id, [...(groups.get(id) ?? []), index]);
    });
    return [...groups].map(([id, indices]) => {
        const first = events[indices[0]],
            action = nativeString(first.authorId)?.split('/')[2],
            delay = Math.min(...indices.map(index => nativeNumber(events[index].Delay) ?? 0));
        const soundId = nativeNumber(first.SoundID);
        if (id.startsWith('imported:') || !action) return {id, indices, options: null};
        const options: ControlEventOptions = {
            effectId: id,
            zoneIndex: nativeNumber(first.LocalIndex) ?? 0,
            targetZone: nativeNumber(first.LocalIndex) ?? 0,
            layer: nativeNumber(first.Layer) ?? 0,
            action,
            delay,
            fogId: nativeNumber(first.FogSetting),
            fogTransition: nativeNumber(first.FogTransitionDuration),
            soundId,
            subtitleId: nativeNumber(first.SoundSubtitle),
            dialogueId: nativeNumber(first.DialogueID),
            project,
            message: indices.map(index => copyNativeText(game, data, events[index].WardenIntel)).find(Boolean),
            header: copyNativeText(game, data, first.CustomSubObjectiveHeader),
            subObjective: copyNativeText(game, data, first.CustomSubObjective),
            seconds: nativeNumber(first.Duration),
            object: first.WorldEventObjectFilter === zoneLandingFilter ? undefined : textField(first.WorldEventObjectFilter),
            enabled: first.Enabled === true,
            count: nativeNumber(first.Count),
            enemyId: nativeNumber(first.EnemyID),
            position: [
                nativeNumber(nativeObject(first.Position)?.x) ?? 0,
                nativeNumber(nativeObject(first.Position)?.y) ?? 0,
                nativeNumber(nativeObject(first.Position)?.z) ?? 0
            ],
            achievementKey: nativeString(first.AchievementKey),
            dimension: nativeNumber(first.DimensionIndex),
            clearDimension: first.ClearDimension === true,
            // 只有写了区域落点物体的才是作者选的落点区域（原版传送不读区域号）。
            ...(dimensionActions.has(action) && first.WorldEventObjectFilter === zoneLandingFilter ? {landingZone: nativeNumber(first.LocalIndex) ?? 0} : {}),
            terminalCommand: nativeNumber(first.TerminalCommand),
            terminalRule: nativeNumber(first.TerminalCommandRule),
            source: textField(first.WorldEventTriggerObjectFilter),
            // 门效果记住门所在的层：宿主保存时会把 `layer` 换回宿主自己的层，门在别层（例如附加层的隔离门）时靠它保留。
            ...(layerActions(action) ? {doorLayer: nativeNumber(first.Layer) ?? 0} : {})
        };
        const condition = nativeObject(first.Condition),
            state = {index: nativeNumber(condition?.ConditionIndex) ?? -1, on: condition?.IsTrue === true};
        if (action === 'set-switch') options.switchState = state;
        else if (state.index >= 0) options.when = state;
        if (action === 'fog-cycle' || action === 'stop-cycle')
            options.cycle = {
                slot: nativeNumber(first.SustainedEventSlotIndex) ?? 0,
                states: nativeNumber(first.SustainedEventStateCount) ?? -1,
                seconds: nativeNumber(first.SustainedEventStateDuration) ?? 0,
                startDelay: nativeNumber(first.SustainedEventDelay) ?? 0
            };
        if (action === 'lights-cycle') options.blackoutDuration = (nativeNumber(events[indices.at(-1)!].Delay) ?? delay) - delay;
        // 闪入的第二条事件是回来时的提示：进入提示只读第一条。
        if (action === 'dimension-flash') {
            options.message = copyNativeText(game, data, first.WardenIntel);
            options.returnMessage = indices[1] === undefined ? undefined : copyNativeText(game, data, events[indices[1]].WardenIntel);
        }
        if (action === 'scan') {
            options.sceneScanId = sceneScans(game, data).find(row => row.placement.WorldEventObjectFilter === first.WorldEventObjectFilter)?.placement.authorId;
            options.staticPoints = first.UseStaticBioscanPoints === true;
        }
        if (action === 'reinforcements') {
            const nativeWave = nativeObject(first.EnemyWaveData);
            options.waveData = {
                AreaDistance: nativeNumber(nativeWave?.AreaDistance) ?? 1,
                SpawnDelay: nativeNumber(nativeWave?.SpawnDelay) ?? 0,
                TriggerAlarm: nativeWave?.TriggerAlarm === true,
                IntelMessage: copyNativeText(game, data, nativeWave?.IntelMessage) ?? 0,
                ...(typeof nativeWave?.WorldEventObjectFilterSpawnPoint === 'string'
                    ? {WorldEventObjectFilterSpawnPoint: nativeWave.WorldEventObjectFilterSpawnPoint}
                    : {})
            };
            // 有序列表按事件顺序读回：精确名单的每种敌人各占一行，同一条波次的几行算一条。settings 不在库里的增援
            // 没有可复用的波次身份，交详细事件编辑器，简单表单不因为一次读取就往工程里建波次。
            const waveIds: string[] = [];
            for (const rows of eventWaveGroups(indices.map(index => events[index]))) {
                const settingsId = nativeNumber(nativeObject(rows[0].EnemyWaveData)?.WaveSettings),
                    wave = settingsId === undefined ? undefined : waveForSettingsId(game, project, settingsId);
                if (!wave) return {id, indices, options: null};
                waveIds.push(wave.id);
            }
            options.waveIds = waveIds;
        }
        // Advanced edits may no longer fit the simple form. Only offer it when a round trip
        // preserves every native field; otherwise the detailed event editor owns the record.
        const binding = Object.values(game.bindings?.layouts ?? {}).find(
            row => row.layer === (first.Layer ?? 0) && row.dimension === (first.DimensionIndex ?? 0)
        );
        try {
            const draft = {...game, blocks: Object.fromEntries(Object.entries(game.blocks).map(([type, rows]) => [type, [...rows]]))};
            const layoutId = binding?.id ?? nativeNumber(game.level.LevelLayoutData) ?? 0,
                encoded = controlEvents(draft, data, layoutId, options);
            const withoutLabels = (value: unknown): unknown =>
                isTextResource(value)
                    ? lowerTextResource(value)
                    : Array.isArray(value)
                      ? value.map(withoutLabels)
                      : value && typeof value === 'object'
                        ? Object.fromEntries(
                              Object.entries(value)
                                  .filter(([key]) => !['authorId', 'name'].includes(key))
                                  .map(([key, child]) => [key, withoutLabels(child)])
                          )
                        : value;
            // The host owns the native timing stamp; the effect form cannot edit it. Only
            // one uniform stamp can round-trip through the same host's writer.
            if (indices.some(index => events[index].Trigger !== first.Trigger)) return {id, indices, options: null};
            const stamped = encoded.map(event => ({...event, Trigger: first.Trigger ?? event.Trigger}));
            if (canonicalProjectionJson(withoutLabels(stamped)) !== canonicalProjectionJson(withoutLabels(indices.map(index => events[index]))))
                return {id, indices, options: null};
        } catch {
            return {id, indices, options: null};
        }
        return {id, indices, options};
    });
}
export function controlEvents(game: NativeGameDocument, data: NativeGameData, layoutId: number, {source = '', ...options}: ControlEventOptions): NativeBlock[] {
    const filter = source.trim(),
        events = encodeEvents(game, data, layoutId, options);
    return filter ? events.map(event => ({...event, WorldEventTriggerObjectFilter: filter})) : events;
}
/** 门效果的目标门在不在：门与宿主同层时在宿主布局里找，换层时在那一层现实世界的主布局里找。区域 0 只有次要 / 附加层
 *  主布局的根区域有入口门（这一层的隔离门），主要层与维度的区域 0 没有门。 */
function doorTargetExists(
    game: NativeGameDocument,
    data: NativeGameData,
    hostLayout: NativeBlock,
    hostLayer: number,
    doorLayer: number,
    zone: number
): boolean {
    const layout = doorLayer === hostLayer ? hostLayout : primaryLayout(game, data, doorLayer);
    if (!layout || !layoutZones(layout).some(row => nativeNumber(row.LocalIndex) === zone)) return false;
    return zone !== 0 || hasBulkheadRoot(game, data, doorLayer, nativeNumber(layout.persistentID) ?? -1);
}
/** 一层现实世界的主布局（那一层没启用时没有）。 */
function primaryLayout(game: NativeGameDocument, data: NativeGameData, layer: number): NativeDataBlock | undefined {
    const enabled = layer === 0 || game.level[layer === 1 ? 'SecondaryLayerEnabled' : 'ThirdLayerEnabled'] === true,
        id = nativeNumber(game.level[['LevelLayoutData', 'SecondaryLayout', 'ThirdLayout'][layer] ?? '']);
    return enabled && id !== undefined ? blockFor(game, data, 'LevelLayout', id) : undefined;
}
/** 区域 0 有入口门只在次要 / 附加层主布局：那扇门是这一层的隔离门。 */
export const hasBulkheadRoot = (game: NativeGameDocument, data: NativeGameData, layer: number, layoutId: number): boolean =>
    (layer === 1 || layer === 2) && primaryLayout(game, data, layer)?.persistentID === layoutId;
function encodeEvents(
    game: NativeGameDocument,
    data: NativeGameData,
    layoutId: number,
    {
        zoneIndex,
        action,
        fogId = 0,
        waveSettings = 0,
        wavePopulation = 0,
        enemyId = 0,
        sceneScanId = '',
        targetZone = zoneIndex,
        layer = 0,
        soundId = 0,
        subtitleId = 0,
        dialogueId = 0,
        delay = 0,
        blackoutDuration = 5,
        fogTransition = 3,
        spawnDelay = 0,
        effectId,
        fog,
        project,
        waveIds,
        message = '',
        returnMessage = '',
        header = '',
        subObjective = '',
        seconds = 0,
        object = '',
        enabled = false,
        count = 0,
        dimension = 0,
        clearDimension = false,
        landingZone,
        terminalCommand = 0,
        terminalRule = 0,
        switchState,
        when,
        cycle,
        audioClip,
        newSceneScan,
        staticPoints = false,
        waveData,
        position = [0, 0, 0],
        achievementKey,
        doorLayer
    }: ControlEventOptions
): NativeBlock[] {
    if (action === 'reinforcements')
        return reinforcementEvents(game, data, layoutId, {zoneIndex, layer, targetZone, delay, effectId, action, project, waveIds, message, when, waveData});
    const definition = terminalActions.find(row => row[0] === action);
    if (!definition) throw Error(authoringText('authoringMessages.mapNativeCommands.choose_a_valid_action_c41f9e', {}));
    const layout = blockFor(game, data, 'LevelLayout', layoutId);
    if (!layout || !layoutZones(layout).some(zone => nativeNumber(zone.LocalIndex) === zoneIndex))
        throw Error(authoringText('authoringMessages.mapNativeCommands.the_trigger_zone_does_not_86053e', {}));
    const intel = copyNativeText(game, data, message),
        backIntel = action === 'dimension-flash' ? copyNativeText(game, data, returnMessage) : undefined,
        subHeader = copyNativeText(game, data, header),
        subText = copyNativeText(game, data, subObjective);
    const filled = (text: typeof intel) => text && Object.values(text.texts).some(copy => copy?.trim());
    if (action === 'message' && !filled(intel)) throw Error(t('mapNativeCommands.messageRequired'));
    if (action === 'sub-objective' && !filled(subHeader) && !filled(subText)) throw Error(t('mapNativeCommands.subObjectiveRequired'));
    if (action === 'timer-add' && !(seconds > 0)) throw Error(t('mapNativeCommands.timerSecondsRequired'));
    if (position.length !== 3 || !position.every(finiteSingle)) throw Error(t('mapNativeCommandUi.eventPositionInvalid'));
    if (action === 'achievement' && (!achievementKey || !nativeAchievementKeys(data).includes(achievementKey)))
        throw Error(t('mapNativeCommandUi.achievementRequired'));
    const filter = object.trim();
    // The engine puts the object a spawn event needs at its position, so a position alone is enough.
    if (objectActions.has(action) && !filter && !(action === 'spawn-on-point' && position.some(axis => axis !== 0)))
        throw Error(t(action === 'spawn-on-point' ? 'mapNativeCommands.spawnPlaceRequired' : 'mapNativeCommands.sceneObjectRequired'));
    if (dimensionActions.has(action) && !(Number.isInteger(dimension) && dimension >= 0 && dimension <= 20))
        throw Error(t('mapNativeCommands.dimensionRequired'));
    if ((action === 'spawn-on-point' || action === 'step-objective') && !(Number.isInteger(count) && count >= 1 && count <= 2147483647))
        throw Error(t('mapNativeCommands.countRequired'));
    if (
        action === 'terminal-command' &&
        !(Number.isInteger(terminalCommand) && terminalCommand > 0 && terminalCommand < 44 && [0, 1, 2].includes(terminalRule))
    )
        throw Error(t('mapNativeCommands.terminalCommandRequired'));
    const gate = action === 'set-switch' ? switchState : when;
    if ((action === 'set-switch' || gate) && !(gate && Number.isInteger(gate.index) && gate.index >= 0 && gate.index < switchCount))
        throw Error(t('mapNativeCommands.switchRequired'));
    const sustained = action === 'fog-cycle' || action === 'stop-cycle';
    if (
        sustained &&
        !(
            cycle &&
            Number.isInteger(cycle.slot) &&
            cycle.slot >= 0 &&
            cycle.slot < cycleSlotCount &&
            (action === 'stop-cycle' ||
                (Number.isInteger(cycle.states) && cycle.states >= -1 && cycle.states !== 0 && cycle.seconds > 0 && cycle.startDelay >= 0))
        )
    )
        throw Error(t('mapNativeCommands.cycleRequired'));
    for (const value of [delay, blackoutDuration, fogTransition, spawnDelay, seconds, delay + blackoutDuration, cycle?.seconds ?? 0, cycle?.startDelay ?? 0])
        if (!Number.isFinite(value) || value < 0 || value > nativeSingleMax)
            throw Error(authoringText('authoringMessages.mapNativeCommands.event_times_must_be_finite_fd3753', {}));
    const requireRef = (type: string, id: number): NativeBlock => {
        const block = id ? blockFor(game, data, type, id) : undefined;
        if (!block) throw Error(authoringText('authoringMessages.mapNativeCommands.choose_f982c5', {}) + type);
        return block;
    };
    const fogAction = action === 'fog' || action === 'fog-cycle';
    if (fogAction && fog) {
        const fields = deepCopyForgeJson(fog);
        delete fields.persistentID;
        delete fields.authorId;
        const existing = game.blocks.FogSettings?.find(row => Object.entries(fields).every(([key, value]) => key === 'name' || jsonEqual(row[key], value)));
        fogId = existing?.persistentID ?? 3000000;
        while (!existing && blockFor(game, data, 'FogSettings', fogId)) fogId++;
        if (!existing) (game.blocks.FogSettings ??= []).push({...fields, persistentID: fogId, name: 'Authored fog transition'});
    }
    if (fogAction) requireRef('FogSettings', fogId);
    if (action === 'spawn-on-point') requireRef('Enemy', enemyId);
    if (action === 'wave') {
        requireRef('SurvivalWaveSettings', waveSettings);
        requireRef('SurvivalWavePopulation', wavePopulation);
    }
    let enemy: NativeBlock | undefined;
    if (action === 'enemy-wave') {
        enemy = requireRef('Enemy', enemyId);
        requireRef('SurvivalWaveSettings', 329);
        waveSettings = 329;
        if (!enemy.BalancingDataId || !enemy.MovementDataId)
            throw Error(
                t('authoringMessages.mapNativeCommands.references_no_balancing_or_movement_84555f', {
                    value1: String(enemy.name),
                    value2: enemyId,
                    value3: String(enemy.name),
                    value4: enemyId
                })
            );
    }
    if (action === 'scan' && newSceneScan) {
        if (!project?.native || !('bindings' in game)) throw Error('A new scan needs the map project');
        sceneScanId = createSceneScan(project as NativeMapProject, game as NativeEditingDocument, data, newSceneScan);
    }
    const scanFilter = action === 'scan' ? sceneScanStartFilter(game, data, sceneScanId) : '';
    if (action === 'sound' && audioClip) throw Error(t('mapNativeAudio.customSoundZoneOnly'));
    const audioAction = action === 'sound' || action === 'dialogue' ? action : null;
    const audio = audioAction ? createAudioEvent(game, data, {action: audioAction, soundId, subtitleId, dialogueId, delay, zoneIndex, layer}) : null;
    const doorAction = action.endsWith('-door'),
        eventLayer = layerActions(action) && doorLayer !== undefined ? doorLayer : layer,
        // 完成别层的目标：目标不属于任何区域，写那一层现实布局的起始区域。
        objectiveElsewhere = action === 'complete-objective' && eventLayer !== layer;
    if (doorAction && !doorTargetExists(game, data, layout, layer, eventLayer, targetZone))
        throw Error(authoringText('authoringMessages.mapNativeCommands.choose_a_target_zone_with_1314cb', {}));
    // 维度效果的落点区域是作者选的区域号，不沿用宿主区域号。原版传送不读区域号，只认落点物体：作者选了区域且没指名物体时，
    // 写区域落点物体（导出成该区的物体名，引擎在传送前放好）；都没选就交给原版（维度起点，回现实是离开时站的位置）。
    const dimensional = dimensionActions.has(action),
        timed = action === 'timer-add' || action === 'dimension-flash' || action === 'lights-zone';
    const event: NativeBlock = {
        Type: definition[2],
        Condition: gate ? {ConditionIndex: gate.index, IsTrue: gate.on} : {ConditionIndex: -1, IsTrue: false},
        Trigger: 0,
        ChainPuzzle: 0,
        WorldEventObjectFilter:
            action === 'scan'
                ? scanFilter
                : objectActions.has(action) || dimensional
                  ? filter || (landingZone !== undefined && action !== 'clear-dimension' ? zoneLandingFilter : '')
                  : '',
        UseStaticBioscanPoints: action === 'scan' && staticPoints,
        Layer: eventLayer,
        DimensionIndex: 0,
        LocalIndex: dimensional ? (landingZone ?? 0) : objectiveElsewhere ? 0 : targetZone,
        Delay: delay,
        Duration: timed ? seconds : 0,
        ClearDimension: (action === 'dimension-flash' || action === 'dimension-warp') && clearDimension,
        WardenIntel: 0,
        CustomSubObjectiveHeader: action === 'sub-objective' && subHeader ? subHeader : 0,
        CustomSubObjective: action === 'sub-objective' && subText ? subText : 0,
        SoundID: 0,
        SoundSubtitle: 0,
        DialogueID: 0,
        FogSetting: fogId,
        FogTransitionDuration: fogAction ? fogTransition : 0,
        EnemyWaveData: {
            WaveSettings: waveSettings,
            WavePopulation: wavePopulation,
            AreaDistance: 1,
            SpawnDelay: spawnDelay,
            TriggerAlarm: false,
            IntelMessage: 0,
            ...waveData
        },
        EnemyID: action === 'spawn-on-point' ? enemyId : 0,
        Position: {x: position[0], y: position[1], z: position[2]},
        Count: action === 'spawn-on-point' || action === 'step-objective' ? count : 0,
        ...(achievementKey !== undefined ? {AchievementKey: achievementKey} : {}),
        Enabled: ['lights-zone', 'animation', 'nav-marker', 'light-object', 'terminal-command'].includes(action) && enabled,
        TerminalCommand: action === 'terminal-command' ? terminalCommand : 0,
        TerminalCommandRule: action === 'terminal-command' ? terminalRule : 0,
        SustainedEventSlotIndex: sustained ? cycle!.slot : 0,
        SustainedEventStateCount: action === 'fog-cycle' ? cycle!.states : 0,
        SustainedEventStateDuration: action === 'fog-cycle' ? cycle!.seconds : 0,
        SustainedEventDelay: action === 'fog-cycle' ? cycle!.startDelay : 0
    };
    const events: NativeBlock[] = audio
        ? [audio]
        : action === 'lights-cycle'
          ? [event, {...deepCopyForgeJson(event), Type: 4, Delay: delay + blackoutDuration}]
          : filled(backIntel)
            ? [
                  event,
                  {...deepCopyForgeJson(event), Type: 0, Delay: delay + seconds, Duration: 0, ClearDimension: false, LocalIndex: 0, WardenIntel: backIntel!}
              ]
            : [event];
    if (action === 'enemy-wave') {
        if (!enemy) throw Error(authoringText('authoringMessages.mapNativeCommands.choose_an_enemy_89df8f', {}));
        const id = authoredWaveBlock(
            game,
            data,
            'SurvivalWavePopulation',
            {
                internalEnabled: true,
                WaveRoleWeakling: enemyId,
                WaveRoleStandard: enemyId,
                WaveRoleSpecial: enemyId,
                WaveRoleMiniBoss: enemyId,
                WaveRoleBoss: enemyId
            },
            `Wave · ${String(enemy.name)}`
        );
        const enemyWave = nativeObject(event.EnemyWaveData);
        if (!enemyWave) throw Error('Invalid enemy wave event');
        enemyWave.WavePopulation = id;
    }
    const binding = Object.values(game.bindings?.layouts ?? {}).find(row => row.id === layoutId);
    return events.map((event, index) => ({
        ...event,
        Layer: layerActions(action) ? eventLayer : (binding?.layer ?? layer),
        DimensionIndex: dimensional ? dimension : objectiveElsewhere ? 0 : (binding?.dimension ?? 0),
        ...(gate ? {Condition: {ConditionIndex: gate.index, IsTrue: gate.on}} : {}),
        ...(index === 0 && intel ? {WardenIntel: intel} : {}),
        ...(effectId ? {authorId: `fx/${effectId}/${action}/0/${index}`} : {})
    }));
}
export function addZoneControl(
    game: NativeGameDocument,
    data: NativeGameData,
    layoutId: number,
    {trigger, source = '', ...options}: ControlEventOptions & {trigger: string}
): void {
    if (!zoneControlTriggers.some(candidate => candidate === trigger))
        throw Error(authoringText('authoringMessages.mapNativeCommands.this_device_trigger_is_not_e057b3', {}));
    const hostLayer = Object.values(game.bindings?.layouts ?? {}).find(row => row.id === layoutId)?.layer ?? 0;
    if (doorTriggers.some(([key]) => key === trigger) && options.zoneIndex === 0 && !hasBulkheadRoot(game, data, hostLayer, layoutId))
        throw Error(authoringText('authoringMessages.mapNativeCommands.the_starting_zone_has_no_d60159', {}));
    const sourced = trigger === 'EventsOnTrigger';
    if (sourced && !source.trim()) throw Error(t('mapNativeCommands.triggerSourceRequired'));
    const events = controlEvents(game, data, layoutId, {...options, source: sourced ? source : ''});
    editNativeBlock(game, data, 'LevelLayout', layoutId, root => {
        const zone = layoutZones(root).find(candidate => nativeNumber(candidate.LocalIndex) === options.zoneIndex);
        if (!zone) throw Error(authoringText('authoringMessages.mapNativeCommands.the_device_zone_does_not_d1058a', {}));
        const current = zone[trigger];
        if (current !== undefined && !Array.isArray(current)) throw Error('Invalid ' + trigger);
        const existing = Array.isArray(current) ? current : [];
        zone[trigger] = [...existing, ...events];
    });
}
/** 场景物体名的候选：原版关卡数据和当前文档里，指定类型的事件实际指名过的物体（`WorldEventObjectFilter`）。
 *  名字对应原版房间里自带的物体，同一个名字只在带它的房间里有效；原版数据按对象缓存，当前文档每次现读。 */
const vanillaObjectNames = new WeakMap<object, Map<number, Set<string>>>();
/** 触发源（`WorldEventTriggerObjectFilter`）不按事件类型分，和物体名放在同一张表里的一个保留键下。 */
const TRIGGER_SOURCES = -1;
function collectObjectNames(root: unknown, into: Map<number, Set<string>>): void {
    const walk = (node: unknown): void => {
        if (Array.isArray(node)) {
            for (const child of node) walk(child);
            return;
        }
        if (!node || typeof node !== 'object') return;
        const row = node as Record<string, unknown>;
        const add = (key: number, name: unknown) => {
            if (typeof name !== 'string' || !name.trim()) return;
            let names = into.get(key);
            if (!names) into.set(key, (names = new Set()));
            names.add(name.trim());
        };
        if (typeof row.Type === 'number' && 'Delay' in row) {
            add(row.Type, row.WorldEventObjectFilter);
            add(TRIGGER_SOURCES, row.WorldEventTriggerObjectFilter);
        }
        for (const child of Object.values(row)) walk(child);
    };
    walk(root);
}
export function sceneObjectNames(game: NativeGameDocument, data: NativeGameData, types: readonly number[]): string[] {
    let vanilla = vanillaObjectNames.get(data);
    if (!vanilla) {
        vanilla = new Map();
        collectObjectNames(data, vanilla);
        vanillaObjectNames.set(data, vanilla);
    }
    const current = new Map<number, Set<string>>();
    collectObjectNames(game.blocks, current);
    const names = new Set<string>();
    for (const source of [current, vanilla]) for (const type of types) for (const name of source.get(type) ?? []) names.add(name);
    return [...names].sort((a, b) => a.localeCompare(b));
}
/** 「区域里的物体被触发」的触发源候选：原版与当前文档里触发源字段写过的名字。 */
export const triggerSourceNames = (game: NativeGameDocument, data: NativeGameData): string[] => sceneObjectNames(game, data, [TRIGGER_SOURCES]);
