import {
    findGuideTerminalItem,
    findGuideTerminalLog,
    type GuideTerminalFile,
    type GuideTerminalSession,
    type GuideTerminalTextKey
} from '../../../forge/level-guide/guide-terminal.ts';
import {textLanguageOf} from '../../../forge/text-resource.ts';

const terminalCommands = ['HELP', 'COMMANDS', 'LIST', 'QUERY', 'PING', 'LOGS', 'READ'] as const;
const floorItemTypes = ['AirQuality', 'HSU', 'Identification', 'Passage', 'Resources', 'Security', 'Storage', 'Terminal', 'Unknown'] as const;
const floorItemStatuses = ['Deactivated', 'Malfunctioning', 'Normal', 'Powered', 'UnPowered'] as const;
const helpKeys: Record<(typeof terminalCommands)[number], GuideTerminalTextKey> = {
    HELP: 'HelpCommandHelp',
    COMMANDS: 'CommandsCommandHelp',
    LIST: 'ListCommandHelp',
    QUERY: 'QueryCommandHelp',
    PING: 'PingCommandHelp',
    LOGS: 'LogsCommandHelp',
    READ: 'ReadCommandHelp'
};

// GameAssembly c6a5c3…: EvaluateInput 0x1285740 / TryGetCommand 0x1292CB0.
// String.Split(char[]{' '}) keeps empty tokens; only the first two parameters are read.
function parseTerminalInput(input: string) {
    const [command = '', param1 = '', param2 = ''] = input.split(' ');
    return {command: terminalCommands.find(name => name.toLowerCase() === command.toLowerCase()) ?? command, param1, param2};
}

// ShowList 0x128E4B0, especially 0x128EC2E–0x128ED03: uppercase Contains, AND.
// -A is recognized in param1; param2 remains a filter. It is not a glob/regexp.
function listFilters(input: ReturnType<typeof parseTerminalInput>): string[] {
    return [input.param1.toUpperCase() === '-A' ? '' : input.param1, input.param2].filter(Boolean);
}
function matchesListFilters(row: string, filters: readonly string[]): boolean {
    const upper = row.toUpperCase();
    return filters.every(filter => upper.includes(filter.toUpperCase()));
}

type TerminalFact = {name: string; zoneId: string | null; zoneNumber: number | null};
export type TerminalResult = {
    output: string[];
    notice?:
        | 'commandsPartial'
        | 'commandExecutionMissing'
        | 'continuousPingMissing'
        | 'factLanguageMismatch'
        | 'listEffectsMissing'
        | 'pingEffectsMissing'
        | 'sessionMissing'
        | 'itemsMissing'
        | 'queryMissing'
        | 'logsMissing'
        | 'logVisibilityMissing'
        | 'logBodyMissing'
        | 'logTranslationMissing'
        | 'pingMissing'
        | 'terminalLocked'
        | 'terminalAccessUnknown';
    facts?: TerminalFact[];
    factsKind?: 'items' | 'logs';
};
export type TerminalContext = {level: string; session: GuideTerminalSession | null; terminalKey: string | null; generationId?: string; language: 'zh' | 'en'};

/** Practice input assistance uses recorded names only; it never executes a command. */
export function terminalCompletions(input: string, context: TerminalContext): string[] {
    const tokens = input.split(' '),
        prefix = tokens.at(-1) ?? '';
    if (tokens.length === 1) return terminalCommands.filter(name => name.toLowerCase().startsWith(prefix.toLowerCase()));
    const {command} = parseTerminalInput(input);
    const session = context.session;
    if (!session || session.level !== context.level || (context.generationId !== undefined && context.generationId !== session.generationId)) return [];
    const terminal = session.terminals.find(row => row.key === context.terminalKey);
    if (!terminal || terminal.passwordProtected !== false) return [];
    const items = terminal.facts.items;
    let names: string[] = [];
    if (tokens.length === 2) {
        if (command === 'QUERY' || command === 'PING') names = items.map(item => item.key);
        else if (command === 'READ') names = terminal.logs.filter(log => log.visible === true).map(log => log.name);
        else if (command === 'LIST') names = ['-A', ...items.filter(item => item.showInFloorInventory === true).map(item => item.key)];
    } else if (tokens.length === 3 && command === 'LIST') {
        names = items.flatMap(item => (item.zoneNumber === null ? [] : [`ZONE_${item.zoneNumber}`]));
    }
    const head = tokens.slice(0, -1).join(' ') + ' ';
    return [...new Set(names)].filter(name => name.toLowerCase().startsWith(prefix.toLowerCase())).map(name => head + name);
}

type SessionTerminal = GuideTerminalSession['terminals'][number];
type SessionItem = SessionTerminal['facts']['items'][number];
const itemFact = (item: SessionItem): TerminalFact => ({name: item.key, zoneId: item.zoneId, zoneNumber: item.zoneNumber});
const cleanLines = (value: string) =>
    value
        .replaceAll('\\n', '\n')
        .replace(/<pos=[^>]*>/g, '\t')
        .replace(/<\/?(?:b|color[^>]*|pos)>/g, '')
        .split('\n');
const logSize = (bytes: number) => String(bytes);

/** Only proven native text goes into output. Missing facts stay in a separate guide notice. */
export function runTerminal(input: string, file: GuideTerminalFile, context: TerminalContext): TerminalResult {
    const {command, param1, param2} = parseTerminalInput(input);
    // ReadLog 0x128C5E7 uses LocalizedText.op_Implicit -> Text.Get, not forced English.
    const language = context.language;
    const text = (key: GuideTerminalTextKey, ...values: string[]) =>
        file.text[key][language].replace(/\{(\d+)\}/g, (match, index: string) => values[Number(index)] ?? match).split('\n');
    const commandOutput = (commands: readonly {name: string; help: string | null}[]) => {
        // AddOutputWithPrefixAndTabbedIndentation 0x12844B0: next multiple of four.
        const indent = Math.floor(Math.max(0, ...commands.map(entry => entry.name.length)) / 4) * 4 + 4;
        return [
            ...text('AvailableCommands'),
            ...commands.flatMap(entry => {
                const lines = entry.help === null ? [''] : cleanLines(entry.help);
                return [...lines.map((line, index) => (index ? ' '.repeat(indent) : entry.name.padEnd(indent)) + line), ''];
            })
        ];
    };
    const baseCommands = terminalCommands.map(name => ({name, help: file.text[helpKeys[name]][language]}));
    if (command === 'HELP') return {output: text('HelpCommandOutput')};
    const session = context.session;
    const validSession =
        !!session &&
        session.level === context.level &&
        session.gameRevision === file.gameRevision &&
        (context.generationId === undefined || context.generationId === session.generationId);
    const terminal = validSession ? session.terminals.find(row => row.key.toUpperCase() === context.terminalKey?.toUpperCase()) : undefined;
    if (command === 'COMMANDS') {
        if (!terminal || terminal.passwordProtected !== false) return {notice: 'commandsPartial', output: commandOutput(baseCommands)};
        const expectedLanguage = textLanguageOf(language);
        const visible = terminal.facts.commands
            .filter(entry => entry.visible === true)
            .map(entry => ({name: entry.name, help: entry.helpByLanguage?.[language] ?? entry.help}));
        const partial =
            !terminal.facts.commandsComplete || terminal.facts.commands.some(entry => entry.visible === null) || visible.some(entry => entry.help === null);
        const languageFallback =
            terminal.facts.commands.some(entry => entry.visible === true && entry.helpByLanguage?.[language] == null && entry.help !== null) &&
            terminal.facts.language !== expectedLanguage;
        return {
            output: commandOutput(visible),
            ...(partial ? {notice: 'commandsPartial' as const} : languageFallback ? {notice: 'factLanguageMismatch' as const} : {})
        };
    }
    if (!terminalCommands.some(name => name === command)) {
        const recorded = terminal?.facts.commands.find(entry => entry.name.toLowerCase() === command.toLowerCase());
        if (!recorded || recorded.visible === false) return {output: input ? text('X_InvalidCommand', input) : []};
        if (terminal?.passwordProtected !== false) return {output: [], notice: terminal?.passwordProtected ? 'terminalLocked' : 'terminalAccessUnknown'};
        return {output: [], notice: 'commandExecutionMissing'};
    }
    if (command === 'LIST' && !param1 && !param2) return {output: text('NoFilterWarning')};
    if (command === 'QUERY' && !param1) return {output: text('ErrorNoQueryParameter')};
    if (!terminal) return {output: [], notice: 'sessionMissing'};
    if (terminal.passwordProtected !== false) return {output: [], notice: terminal.passwordProtected ? 'terminalLocked' : 'terminalAccessUnknown'};
    const floorItems = terminal.facts.items;
    const item = findGuideTerminalItem(session!, terminal.key, param1);
    switch (command) {
        case 'LIST': {
            const filters = listFilters({command, param1, param2});
            const corpus = (item: SessionItem) => [item.key, item.itemType, item.status, item.location].filter(value => value !== null).join(' ');
            const known = floorItems.filter(item => item.showInFloorInventory !== false && matchesListFilters(corpus(item), filters));
            const complete =
                terminal.facts.inventoryComplete &&
                floorItems.every(
                    item =>
                        item.showInFloorInventory !== null &&
                        (item.showInFloorInventory === false ||
                            (item.itemType !== null &&
                                item.status !== null &&
                                item.location !== null &&
                                floorItemTypes.includes(item.itemType as (typeof floorItemTypes)[number]) &&
                                floorItemStatuses.includes(item.status as (typeof floorItemStatuses)[number])))
                );
            if (!complete) return {output: [], notice: 'itemsMissing', factsKind: 'items', facts: known.map(itemFact)};
            const listed = known.filter(item => item.showInFloorInventory === true);
            const local = (prefix: 'FloorItemType_' | 'FloorItemStatus_', value: string) => {
                const key = (prefix + value) as GuideTerminalTextKey;
                return file.text[key][language];
            };
            const progress = filters.length ? text('Listing_items_using_filter_X', filters.join(' ')) : text('Listing_all_items_progress');
            return {
                output: [
                    ...progress,
                    '',
                    ...text('ListCommandOutputHeader'),
                    ...listed.map(row => `${row.key}\t${local('FloorItemType_', row.itemType!)}\t${local('FloorItemStatus_', row.status!)}`),
                    '',
                    ...text('EndOfList')
                ],
                ...(listed.some(item => item.gaps.some(row => row.kind === 'list-callback')) ? {notice: 'listEffectsMissing' as const} : {})
            };
        }
        case 'QUERY': {
            if (!item)
                return terminal.facts.inventoryComplete
                    ? {output: text('ErrorNoItemFoundWithId_X', param1.toUpperCase())}
                    : {output: [], notice: 'queryMissing', factsKind: 'items', facts: []};
            const prefix = text('Querying_X', param1.toUpperCase());
            if (item.detailedInfo === null) return {output: prefix, notice: 'queryMissing', factsKind: 'items', facts: [itemFact(item)]};
            const expectedLanguage = textLanguageOf(language);
            return {
                output: [...prefix, ...item.detailedInfo.flatMap(cleanLines), ''],
                ...(terminal.facts.language === expectedLanguage ? {} : {notice: 'factLanguageMismatch' as const})
            };
        }
        case 'PING': {
            if (!param1) return {output: text('PingErrorNoItemWithName_X', '', terminal.zoneNumber === null ? '' : `ZONE_${terminal.zoneNumber}`)};
            if (!item)
                return terminal.facts.inventoryComplete
                    ? {output: text('PingErrorNoItemWithName_X', param1.toUpperCase(), terminal.zoneNumber === null ? '' : `ZONE_${terminal.zoneNumber}`)}
                    : {output: [], notice: 'pingMissing', factsKind: 'items', facts: []};
            if (item.ping?.inRange === false)
                return {
                    output: text('PING_FAILURE_Out_of_range_X', item.key),
                    notice: param2.toUpperCase() === '-T' ? 'continuousPingMissing' : 'pingEffectsMissing'
                };
            if (item.ping?.inRange !== true || item.ping.zone === null || item.ping.area === null)
                return {output: [], notice: 'pingMissing', factsKind: 'items', facts: [itemFact(item)]};
            return {
                output: [...text('PING_SUCCESS_X_found_in_Y_Z', item.key, item.ping.zone, item.ping.area), ...text('END_OF_PING')],
                notice: param2.toUpperCase() === '-T' ? 'continuousPingMissing' : 'pingEffectsMissing'
            };
        }
        case 'LOGS': {
            const complete = terminal.logsComplete && terminal.logs.every(log => log.visible !== null && (log.visible === false || log.size !== null));
            const visible = terminal.logs.filter(log => log.visible === true);
            if (!complete)
                return {
                    output: text('Listing_all_local_logs'),
                    notice: 'logsMissing',
                    factsKind: 'logs',
                    facts: visible.map(log => ({name: log.name, zoneId: terminal.zone, zoneNumber: terminal.zoneNumber}))
                };
            return {
                output: [
                    ...text('Listing_all_local_logs'),
                    '',
                    ...text('ReadLogCommandOutputHeader'),
                    ...visible.map(log => `${log.name}\t${logSize(log.size!)}`)
                ]
            };
        }
        case 'READ': {
            const prefix = ['', ...text('ReadLogVersionNumber'), ''];
            const log = findGuideTerminalLog(session!, terminal.key, param1);
            if (!param1 || log?.visible === false || (!log && terminal.logsComplete))
                return {output: [...prefix, ...text('ReadLogError_X', param1.toUpperCase())]};
            if (!log) return {output: [], notice: 'logsMissing'};
            // null also covers unrecorded visibility: the current T1 schema cannot distinguish it from a missing map key.
            if (log.visible !== true) return {output: [], notice: 'logVisibilityMissing'};
            if (!log.body) return {output: [], notice: 'logBodyMissing'};
            const body = log.body[language];
            if (body === null) return {output: [], notice: language === 'zh' ? 'logTranslationMissing' : 'logBodyMissing'};
            // ReadLog 0x128C080: version, uppercase filename, blank, complete text, blank, end-of-file, blank.
            // Playback timing, attached audio and the native pLogRead callback are not executed by this practice screen.
            return {
                output: [
                    ...prefix,
                    ...text('Opening_logfile_X', log.name.toUpperCase()),
                    '',
                    ...body.split('\n'),
                    '',
                    ...text('End_of_file_Exiting_ReadLog'),
                    ''
                ]
            };
        }
        default:
            return {output: []};
    }
}
