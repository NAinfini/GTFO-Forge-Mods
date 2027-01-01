import {z} from 'zod';
import {t} from '../../../shared/i18n/i18n.ts';
import {CommandFailure} from '../../lib/page-commands.ts';
import {deepCopyForgeJson} from '../../json.ts';
import {authorText, authorTextParam, type AuthorText} from '../../text-resource.ts';
import type {MapProject, NativeBlock} from '../map-types.ts';
import type {NativeGameData} from '../map-native-types.ts';
import {createNativeEditingView, submitNativeEdit} from '../map-native-authoring.ts';
import {editNativeBlock} from '../map-native-document.ts';
import {nativeObjects} from '../map-native-values.ts';
import {assignNativeAuthorIds} from '../map-native-codec.ts';
import {commandTaken, terminalCommandProblem} from '../map-native-commands.ts';
import {
    addCommandOutput,
    commandOutputRows,
    editTerminalStart,
    removeCommandOutput,
    SEED_BUILD,
    SEED_SESSION,
    SEED_STATIC,
    setFixedTerminalPassword,
    setPasswordPart,
    setPasswordPartCount,
    setTerminalPasswordMode,
    type TerminalPasswordMode,
    type TerminalStartPatch
} from '../map-terminal-password.ts';
import type {JsonValue} from '../../contracts.ts';
import {terminalCommandLimit} from '../map-terminal-layout.ts';
import {nativeSingleMax} from '../../native-single.ts';
import {mapAuthoringLanguage} from '../map-authoring-language.ts';
import {newTerminalLog} from '../map-terminal-logs.ts';
import {attempt, levelOf, levelParam, notFound, zoneOf, type MapCommand, type MapCommandDraft} from './map-command-context.ts';
import {blockFor} from '../map-native-lookup.ts';
import {editSpecificTerminal} from '../map-native-zone-lists.ts';
import {parseTerminalObjectTarget, terminalObjectTarget} from '../map-level-objects.ts';

/** 终端里的指令与日志：玩家在终端上输入的指令（名字、说明、用法、执行后打出的行）和列出、读取的日志文件。
 *  终端本身由 \`terminal.add\` / \`terminal.place\` / \`terminal.remove\` 管；指令执行后的效果在行为里挂。 */
const gameData = async (_args: unknown, env: {gameData(): Promise<NativeGameData>}) => env.gameData();
const zoneParam = z.string().describe('Zone id');
const terminalParams = {
    terminal: z.number().int().min(0).max(2147483647).describe('Terminal index in the zone (terminal.add returns it); or give specific').optional(),
    specific: z
        .string()
        .describe("A specific terminal's id in the zone (zoneList.add with list SpecificTerminalSpawnDatas returns it); or give terminal")
        .optional()
} as const;
type TerminalPick = {terminal?: number; specific?: string};
export function focusTerminal(draft: MapCommandDraft, args: TerminalPick & {zone: string; level?: string}, command?: number) {
    if (!draft.focus) return;
    if (args.terminal === undefined) return draft.focus(args.level, {type: 'zone', id: args.zone});
    const project = levelOf(draft, args.level);
    const placement = terminalObjectTarget(project, args.zone, args.terminal);
    const commands = (map: MapProject, zone: string, index: number) => {
        const terminal = nativeObjects(zoneOf(map, zone).nativeFields.TerminalPlacements)[index];
        return nativeObjects(terminal?.UniqueCommands);
    };
    const commandId = command === undefined ? undefined : commands(project, args.zone, args.terminal)[command]?.authorId;
    draft.focus(args.level, map => {
        const current = parseTerminalObjectTarget(map, placement);
        if (!current) return;
        const {zoneId, placementIndex} = current;
        if (!commandId) return {type: 'terminal', id: String(placementIndex), roomId: zoneId};
        const index = commands(map, zoneId, placementIndex).findIndex(row => row.authorId === commandId);
        if (index >= 0) return {type: 'terminal-command', id: JSON.stringify([placementIndex, index]), zoneId};
    });
}

/** 改某个区域里第 index 台终端，或区域里的一台特定终端（特定终端面板改的那一行）的原生行；整个改动经原生编辑视图提交。 */
export function editZoneTerminal(project: MapProject, data: NativeGameData, zoneId: string, pick: TerminalPick, edit: (terminal: NativeBlock) => void): void {
    if ((pick.terminal === undefined) === (pick.specific === undefined))
        throw new CommandFailure('BAD_ARGS', 'Give terminal or specific, not both', 'terminal');
    const before = createNativeEditingView(project, data),
        draft = deepCopyForgeJson(before);
    const binding = draft.bindings.zones[zoneId],
        layoutId = binding && draft.bindings.layouts[binding.layoutId]?.id;
    if (layoutId === undefined) throw notFound('Zone ' + zoneId, 'zone');
    attempt('specific', () => {
        if (pick.specific !== undefined) {
            const specific = pick.specific;
            if (
                !nativeObjects(
                    nativeObjects(blockFor(draft, data, 'LevelLayout', layoutId)?.Zones).find(row => row.authorId === zoneId)?.SpecificTerminalSpawnDatas
                ).some(row => row.authorId === specific)
            )
                throw notFound('Specific terminal ' + specific, 'specific');
            editSpecificTerminal(draft, data, layoutId, zoneId, specific, edit);
            return;
        }
        editNativeBlock(draft, data, 'LevelLayout', layoutId, root => {
            const zone = nativeObjects(root.Zones).find(row => row.authorId === zoneId),
                terminal = nativeObjects(zone?.TerminalPlacements)[pick.terminal!];
            if (!terminal) throw notFound('Terminal ' + pick.terminal, 'terminal');
            edit(terminal);
        });
    });
    Object.assign(project, submitNativeEdit(project, before, draft, data));
}

const usages = ['repeatable', 'once', 'onceThenRemoved'] as const;
const lineKinds = ['normal', 'fail', 'spinningDone', 'spinning', 'progress', 'warning'] as const;
const outputsParam = z
    .array(
        z
            .strictObject({
                text: authorTextParam('The text of the line'),
                kind: z.enum(lineKinds).describe('normal (default), fail, spinningDone, spinning, progress or warning').optional(),
                seconds: z.number().min(0).max(nativeSingleMax).describe('Seconds the line stays before the next one; omitted = 0').optional()
            })
            .describe('One printed line')
    )
    .describe('The lines the terminal prints after the command runs, in order; replaces the existing lines')
    .optional();

type Output = {text: AuthorText; kind?: (typeof lineKinds)[number]; seconds?: number};
function writeOutputs(command: NativeBlock, outputs: readonly Output[]): void {
    for (const row of commandOutputRows(command).reverse()) removeCommandOutput(command, row);
    for (const line of outputs)
        addCommandOutput(command, {
            lineType: Math.max(0, lineKinds.indexOf(line.kind ?? 'normal')),
            output: authorText(line.text, mapAuthoringLanguage()),
            seconds: line.seconds ?? 0
        });
}
const checkName = (terminal: NativeBlock, command: NativeBlock | null, name: string) => {
    const problem = terminalCommandProblem(name);
    if (problem) throw new CommandFailure('BAD_ARGS', problem, 'name');
    if (commandTaken({...terminal, UniqueCommands: nativeObjects(terminal.UniqueCommands).filter(row => row !== command)}, name))
        throw new CommandFailure('BAD_ARGS', t('mapShell.terminalCommand.taken', {command: name}), 'name');
};

const terminalCommandAdd: MapCommand = {
    id: 'terminalCommand.add',
    workshop: 'map',
    summary:
        'Add a command the player can type on a terminal (name without spaces, up to 5 per terminal), with an optional description, how often it can run and the lines printed after it runs; returns the command index. To give it an effect in the world (open a door, start a wave, change the fog), add it with event_add {when: "terminalCommand", zone, terminal, command}; anything the effects cannot do is a behavior mounted on the terminal.',
    params: z.strictObject({
        level: levelParam,
        zone: zoneParam,
        ...terminalParams,
        name: z.string().describe('The command as the player types it, one word'),
        description: authorTextParam('The text shown for the command in the terminal help').optional(),
        usage: z.enum(usages).describe('repeatable (default), once, or onceThenRemoved (runs once and disappears)').optional(),
        outputs: outputsParam
    }),
    example: {zone: '<zone id>', terminal: 0, name: 'OPENGATE', description: 'Open the gate'},
    prepare: gameData,
    run: (
        draft,
        args: {
            level?: string;
            zone: string;
            terminal?: number;
            specific?: string;
            name: string;
            description?: AuthorText;
            usage?: (typeof usages)[number];
            outputs?: Output[];
        },
        _env,
        data: NativeGameData
    ) => {
        const project = levelOf(draft, args.level);
        zoneOf(project, args.zone);
        let index = 0;
        editZoneTerminal(project, data, args.zone, args, terminal => {
            const current = nativeObjects(terminal.UniqueCommands);
            if (current.length >= terminalCommandLimit)
                throw new CommandFailure('FAILED', t('mapShell.terminal.commandLimit', {limit: terminalCommandLimit}), 'terminal');
            checkName(terminal, null, args.name);
            index = current.length;
            const command: NativeBlock = {
                Command: args.name.trim(),
                CommandDesc: authorText(args.description ?? '', mapAuthoringLanguage()),
                SpecialCommandRule: Math.max(0, usages.indexOf(args.usage ?? 'repeatable')),
                PostCommandOutputs: [],
                CommandEvents: []
            };
            terminal.UniqueCommands = [...current, command];
            assignNativeAuthorIds(terminal);
            if (args.outputs) writeOutputs(nativeObjects(terminal.UniqueCommands)[index]!, args.outputs);
        });
        focusTerminal(draft, args, index);
        return {index};
    }
};
const terminalCommandSet: MapCommand = {
    id: 'terminalCommand.set',
    workshop: 'map',
    summary:
        'Change a terminal command: rename it, change its description or how often it can run, or replace the lines printed after it runs. Only the given fields change.',
    params: z.strictObject({
        level: levelParam,
        zone: zoneParam,
        ...terminalParams,
        command: z.number().int().min(0).max(2147483647).describe('Command index in the terminal'),
        name: z.string().describe('New command word').optional(),
        description: authorTextParam('New help text').optional(),
        usage: z.enum(usages).describe('repeatable, once or onceThenRemoved').optional(),
        outputs: outputsParam
    }),
    example: {zone: '<zone id>', terminal: 0, command: 0, description: 'Open the gate'},
    prepare: gameData,
    run: (
        draft,
        args: {
            level?: string;
            zone: string;
            terminal?: number;
            specific?: string;
            command: number;
            name?: string;
            description?: AuthorText;
            usage?: (typeof usages)[number];
            outputs?: Output[];
        },
        _env,
        data: NativeGameData
    ) => {
        const project = levelOf(draft, args.level);
        zoneOf(project, args.zone);
        editZoneTerminal(project, data, args.zone, args, terminal => {
            const command = nativeObjects(terminal.UniqueCommands)[args.command];
            if (!command) throw notFound('Command ' + args.command, 'command');
            if (args.name !== undefined) {
                checkName(terminal, command, args.name);
                command.Command = args.name.trim();
            }
            if (args.description !== undefined) command.CommandDesc = authorText(args.description, mapAuthoringLanguage());
            if (args.usage !== undefined) command.SpecialCommandRule = Math.max(0, usages.indexOf(args.usage));
            if (args.outputs) writeOutputs(command, args.outputs);
        });
        focusTerminal(draft, args, args.command);
    }
};

const terminalCommandRemove: MapCommand = {
    id: 'terminalCommand.remove',
    workshop: 'map',
    summary: 'Delete a command from a terminal, with the lines it prints and its effects.',
    params: z.strictObject({
        level: levelParam,
        zone: zoneParam,
        ...terminalParams,
        command: z.number().int().min(0).max(2147483647).describe('Command index in the terminal')
    }),
    example: {zone: '<zone id>', terminal: 0, command: 0},
    prepare: gameData,
    run: (draft, args: {level?: string; zone: string; terminal?: number; specific?: string; command: number}, _env, data: NativeGameData) => {
        const project = levelOf(draft, args.level);
        zoneOf(project, args.zone);
        editZoneTerminal(project, data, args.zone, args, terminal => {
            const commands = nativeObjects(terminal.UniqueCommands);
            if (!commands[args.command]) throw notFound('Command ' + args.command, 'command');
            terminal.UniqueCommands = commands.filter((_row, index) => index !== args.command);
        });
        focusTerminal(draft, args);
    }
};

// ---- 开机状态与密码 ----
const terminalSetStart: MapCommand = {
    id: 'terminal.setStart',
    workshop: 'map',
    summary:
        "Set a terminal's start page: its starting state (state, a TERM_State value: 0 standby, 10 plays its audio log on a loop; others the game knows are accepted), a custom info text shown instead of the default (customInfo, customInfoText), whether the log count stays shown, and the sounds on entering and leaving it (sound ids from catalog/audio, 0 = none). Only the given fields change.",
    params: z.strictObject({
        level: levelParam,
        zone: zoneParam,
        ...terminalParams,
        state: z.number().int().min(-2147483648).max(2147483647).describe('Starting state (TERM_State, an Int32 enum)').optional(),
        customInfo: z.boolean().describe('Show customInfoText instead of the default info').optional(),
        customInfoText: authorTextParam('The custom info text').optional(),
        keepLogCount: z.boolean().describe('Keep showing the local log count').optional(),
        soundEnter: z.number().int().min(0).max(4294967295).describe('Sound id played on entering the terminal (UInt32), 0 = none').optional(),
        soundExit: z.number().int().min(0).max(4294967295).describe('Sound id played on leaving it (UInt32), 0 = none').optional()
    }),
    example: {zone: '<zone id>', terminal: 0, state: 10},
    prepare: gameData,
    run: (
        draft,
        args: {
            level?: string;
            zone: string;
            terminal?: number;
            specific?: string;
            state?: number;
            customInfo?: boolean;
            customInfoText?: AuthorText;
            keepLogCount?: boolean;
            soundEnter?: number;
            soundExit?: number;
        },
        _env,
        data: NativeGameData
    ) => {
        const project = levelOf(draft, args.level);
        zoneOf(project, args.zone);
        const patch: TerminalStartPatch = {
            ...(args.state !== undefined ? {StartingState: args.state} : {}),
            ...(args.customInfo !== undefined ? {UseCustomInfoText: args.customInfo} : {}),
            ...(args.customInfoText !== undefined ? {CustomInfoText: authorText(args.customInfoText, mapAuthoringLanguage()) as unknown as JsonValue} : {}),
            ...(args.keepLogCount !== undefined ? {KeepShowingLocalLogCount: args.keepLogCount} : {}),
            ...(args.soundEnter !== undefined ? {AudioEventEnter: args.soundEnter} : {}),
            ...(args.soundExit !== undefined ? {AudioEventExit: args.soundExit} : {})
        };
        let start: JsonValue = null;
        editZoneTerminal(project, data, args.zone, args, terminal => {
            editTerminalStart(terminal, patch);
            start = terminal.StartingStateData ?? null;
        });
        focusTerminal(draft, args);
        return {start};
    }
};
const holderPicks = ['build', 'session', 'static'] as const;
const candidateParam = z
    .strictObject({
        zone: z.string().describe('Zone id the password part is written in (same layer and dimension as the terminal)'),
        terminal: z.number().int().min(0).max(2147483647).describe('Terminal index in that zone; omitted = the game picks one by pick').optional(),
        pick: z
            .enum(holderPicks)
            .describe('How the game picks the terminal when none is given: build (level seed, default), session (each run), static (by seed)')
            .optional(),
        seed: z.number().int().min(-2147483648).max(2147483647).describe('The seed for pick static').optional()
    })
    .describe('One terminal that may hold the part');
type Candidate = {zone: string; terminal?: number; pick?: (typeof holderPicks)[number]; seed?: number};
const terminalSetPassword: MapCommand = {
    id: 'terminal.setLock',
    workshop: 'map',
    summary:
        "Set a terminal's password lock, as its password page does: mode none, fixed (password is one word) or generated (the game makes one and writes its parts on other terminals: parts lists, per part, the terminals that may hold it). showLength and showPartPositions show the length and where the parts are; hint is the text shown with the lock. Only the given fields change; parts replaces all parts.",
    params: z.strictObject({
        level: levelParam,
        zone: zoneParam,
        ...terminalParams,
        mode: z.enum(['none', 'fixed', 'generated']).describe('none, fixed or generated').optional(),
        password: z.string().describe('The fixed password: one word of letters, digits, _ and -').optional(),
        parts: z
            .array(z.array(candidateParam).describe('The terminals that may hold this part'))
            .min(1)
            .describe('Generated password parts, in order')
            .optional(),
        showLength: z.boolean().describe('Show the password length').optional(),
        showPartPositions: z.boolean().describe('Show where the parts are').optional(),
        hint: authorTextParam('The hint shown with the lock').optional()
    }),
    example: {zone: '<zone id>', terminal: 0, mode: 'fixed', password: 'ORCHID'},
    prepare: gameData,
    run: (
        draft,
        args: {
            level?: string;
            zone: string;
            terminal?: number;
            specific?: string;
            mode?: TerminalPasswordMode;
            password?: string;
            parts?: Candidate[][];
            showLength?: boolean;
            showPartPositions?: boolean;
            hint?: AuthorText;
        },
        _env,
        data: NativeGameData
    ) => {
        const project = levelOf(draft, args.level);
        zoneOf(project, args.zone);
        const view = createNativeEditingView(project, data),
            own = view.bindings.zones[args.zone];
        const zoneIndex = (zone: string, path: string) => {
            const binding = view.bindings.zones[zone];
            if (!binding) throw notFound('Zone ' + zone, path);
            if (!own || binding.layoutId !== own.layoutId)
                throw new CommandFailure('BAD_ARGS', 'A password part can only be in a zone of the same layer and dimension as the terminal', path);
            return binding.index;
        };
        const parts = args.parts?.map((part, p) =>
            part.map((candidate, c) => ({
                zoneIndex: zoneIndex(candidate.zone, 'parts[' + p + '][' + c + '].zone'),
                terminalIndex: candidate.terminal ?? null,
                ...(candidate.terminal === undefined
                    ? {seedType: candidate.pick === 'session' ? SEED_SESSION : candidate.pick === 'static' ? SEED_STATIC : SEED_BUILD}
                    : {}),
                ...(candidate.seed !== undefined ? {staticSeed: candidate.seed} : {})
            }))
        );
        let start: JsonValue = null;
        editZoneTerminal(project, data, args.zone, args, terminal => {
            if (args.mode !== undefined) setTerminalPasswordMode(terminal, args.mode);
            if (args.password !== undefined) attempt('password', () => setFixedTerminalPassword(terminal, args.password!));
            if (parts) {
                attempt('parts', () => setPasswordPartCount(terminal, parts.length));
                parts.forEach((candidates, part) => setPasswordPart(terminal, part, candidates));
            }
            editTerminalStart(terminal, {
                ...(args.showLength !== undefined ? {ShowPasswordLength: args.showLength} : {}),
                ...(args.showPartPositions !== undefined ? {ShowPasswordPartPositions: args.showPartPositions} : {}),
                ...(args.hint !== undefined ? {PasswordHintText: authorText(args.hint, mapAuthoringLanguage()) as unknown as JsonValue} : {})
            });
            start = terminal.StartingStateData ?? null;
        });
        focusTerminal(draft, args);
        return {start};
    }
};

// ---- 日志 ----
const logName = (value: string) => {
    const name = value.trim().toUpperCase();
    if (!name) throw new CommandFailure('BAD_ARGS', t('mapInspector.terminalLogNameRequired'), 'name');
    return name;
};
const terminalLogAdd: MapCommand = {
    id: 'terminalLog.add',
    workshop: 'map',
    summary:
        'Add a log file the player can list and read on a terminal; returns the log index. Without a name the game-style name (like 7GY-HYP-SDW) is generated.',
    params: z.strictObject({
        level: levelParam,
        zone: zoneParam,
        ...terminalParams,
        content: authorTextParam('The text of the log'),
        name: z.string().describe('File name; omitted = generated').optional()
    }),
    example: {zone: '<zone id>', terminal: 0, content: 'Day 3. The lights keep failing.'},
    prepare: gameData,
    run: (
        draft,
        args: {level?: string; zone: string; terminal?: number; specific?: string; content: AuthorText; name?: string},
        _env,
        data: NativeGameData
    ) => {
        const project = levelOf(draft, args.level);
        zoneOf(project, args.zone);
        let index = 0;
        editZoneTerminal(project, data, args.zone, args, terminal => {
            const logs = nativeObjects(terminal.LocalLogFiles);
            index = logs.length;
            terminal.LocalLogFiles = [...logs, newTerminalLog(args.content, args.name === undefined ? undefined : logName(args.name))];
        });
        focusTerminal(draft, args);
        return {index};
    }
};
const terminalLogSet: MapCommand = {
    id: 'terminalLog.set',
    workshop: 'map',
    summary: 'Rename a terminal log file and/or replace its text. Only the given fields change.',
    params: z.strictObject({
        level: levelParam,
        zone: zoneParam,
        ...terminalParams,
        index: z.number().int().min(0).max(2147483647).describe('Log index in the terminal'),
        name: z.string().describe('New file name').optional(),
        content: authorTextParam('New text').optional()
    }),
    example: {zone: '<zone id>', terminal: 0, index: 0, content: 'Day 4.'},
    prepare: gameData,
    run: (
        draft,
        args: {level?: string; zone: string; terminal?: number; specific?: string; index: number; name?: string; content?: AuthorText},
        _env,
        data: NativeGameData
    ) => {
        const project = levelOf(draft, args.level);
        zoneOf(project, args.zone);
        editZoneTerminal(project, data, args.zone, args, terminal => {
            const logs = nativeObjects(terminal.LocalLogFiles),
                log = logs[args.index];
            if (!log) throw notFound('Log ' + args.index, 'index');
            if (args.name !== undefined) log.FileName = logName(args.name);
            if (args.content !== undefined) log.FileContent = authorText(args.content, mapAuthoringLanguage());
            terminal.LocalLogFiles = logs;
        });
        focusTerminal(draft, args);
    }
};
const terminalLogRemove: MapCommand = {
    id: 'terminalLog.remove',
    workshop: 'map',
    summary: 'Delete a log file from a terminal.',
    params: z.strictObject({
        level: levelParam,
        zone: zoneParam,
        ...terminalParams,
        index: z.number().int().min(0).max(2147483647).describe('Log index in the terminal')
    }),
    example: {zone: '<zone id>', terminal: 0, index: 0},
    prepare: gameData,
    run: (draft, args: {level?: string; zone: string; terminal?: number; specific?: string; index: number}, _env, data: NativeGameData) => {
        const project = levelOf(draft, args.level);
        zoneOf(project, args.zone);
        editZoneTerminal(project, data, args.zone, args, terminal => {
            const logs = nativeObjects(terminal.LocalLogFiles);
            if (!logs[args.index]) throw notFound('Log ' + args.index, 'index');
            terminal.LocalLogFiles = logs.filter((_row, index) => index !== args.index);
        });
        focusTerminal(draft, args);
    }
};

export const terminalContentCommands: readonly MapCommand[] = [
    terminalCommandAdd,
    terminalCommandSet,
    terminalCommandRemove,
    terminalSetStart,
    terminalSetPassword,
    terminalLogAdd,
    terminalLogSet,
    terminalLogRemove
];
