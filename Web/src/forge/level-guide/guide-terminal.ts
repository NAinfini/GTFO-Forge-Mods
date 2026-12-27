// 终端模拟器的通用原版文字（Web/public/data/level-guides/terminal.json），由 TextDataBlock 的
// InGame.Terminal.* 生成英文与简体中文投影。本局库存、日志和每台终端的指令只来自同代 v2 capture session；
// 模拟器只执行能由只读事实回答的内置查询，任务指令与其他会改变本局的行为不模拟。
import {formatVersion} from '../forge-version.ts';
import {z} from 'zod';
import {levelGuideFormat} from './guide-public.ts';

/** 模拟器用到的原版终端文本键（InGame.Terminal.<键>）。 */
const guideTerminalTextKeys = [
    'WelcomeTo_X',
    'HelpCommandsAndESCIntro',
    'ThereIsOneAvailableLog',
    'ThereAre_X_AvailableLogs',
    'HelpCommandOutput',
    'AvailableCommands',
    'X_InvalidCommand',
    'ListCommandHelp',
    'QueryCommandHelp',
    'PingCommandHelp',
    'LogsCommandHelp',
    'ReadCommandHelp',
    'HelpCommandHelp',
    'CommandsCommandHelp',
    'Listing_items_using_filter_X',
    'Listing_all_items_progress',
    'NoFilterWarning',
    'ListCommandOutputHeader',
    'EndOfList',
    'Querying_X',
    'Executing_X',
    'ErrorNoItemFoundWithId_X',
    'ErrorNoQueryParameter',
    'DefaultItemDetails',
    'Ping_out_of_range_X',
    'In_range_for_ping_X',
    'PingErrorNoItemWithName_X',
    'PING_SUCCESS_X_found_in_Y_Z',
    'END_OF_PING',
    'PING_FAILURE_Out_of_range_X',
    'Listing_all_local_logs',
    'ReadLogCommandOutputHeader',
    'ReadLogVersionNumber',
    'Opening_logfile_X',
    'End_of_file_Exiting_ReadLog',
    'ReadLogError_X',
    'FloorItemType_AirQuality',
    'FloorItemType_HSU',
    'FloorItemType_Identification',
    'FloorItemType_Passage',
    'FloorItemType_Resources',
    'FloorItemType_Security',
    'FloorItemType_Storage',
    'FloorItemType_Terminal',
    'FloorItemType_Unknown',
    'FloorItemStatus_Deactivated',
    'FloorItemStatus_Malfunctioning',
    'FloorItemStatus_Normal',
    'FloorItemStatus_Powered',
    'FloorItemStatus_UnPowered'
] as const;
export type GuideTerminalTextKey = (typeof guideTerminalTextKeys)[number];

const text = z.strictObject({en: z.string(), zh: z.string()});
export const guideTerminalFile = z.strictObject({
    format: z.literal(levelGuideFormat),
    gameRevision: z.int(),
    text: z.strictObject(Object.fromEntries(guideTerminalTextKeys.map(key => [key, text])) as Record<GuideTerminalTextKey, typeof text>)
});
export type GuideTerminalFile = z.infer<typeof guideTerminalFile>;

const sha256 = z.string().regex(/^[a-f0-9]{64}$/);
const nonempty = z.string().min(1);
const zoneAddress = z.string().regex(/^zone\/(?:\d+\/[012]\/\d+|22\/[012]\/\d+\/arena\/\d+)\/zone$/);
const terminalGap = z.strictObject({kind: nonempty, source: nonempty.nullable(), reason: nonempty});
const factGap = z.strictObject({kind: nonempty, reason: nonempty});
const vector3 = z.tuple([z.number(), z.number(), z.number()]);
const sessionPing = z.strictObject({
    beaconStatus: z.string().nullable(),
    inRange: z.boolean().nullable(),
    zone: z.string().nullable(),
    area: z.string().nullable()
});
const sessionItem = z.strictObject({
    key: nonempty,
    terminalItemId: z.int().nonnegative().nullable(),
    showInFloorInventory: z.boolean().nullable(),
    itemType: z.string().nullable(),
    status: z.string().nullable(),
    location: z.string().nullable(),
    zoneId: zoneAddress.nullable(),
    zoneNumber: z.int().nonnegative().nullable(),
    areaName: z.string().nullable(),
    position: vector3.nullable(),
    locatorBeaconPosition: vector3.nullable(),
    detailedInfo: z.array(z.string()).nullable(),
    ping: sessionPing.nullable(),
    gaps: z.array(factGap)
});
const sessionCommand = z.strictObject({
    command: nonempty,
    name: nonempty,
    visible: z.boolean().nullable(),
    help: z.string().nullable(),
    helpTextId: z.int().nonnegative().nullable(),
    helpByLanguage: z.strictObject({en: z.string().nullable(), zh: z.string().nullable()}).nullable(),
    gaps: z.array(factGap)
});
const sessionFacts = z.strictObject({
    language: z.string().nullable(),
    inventoryComplete: z.boolean(),
    items: z.array(sessionItem),
    commandsComplete: z.boolean(),
    commands: z.array(sessionCommand),
    gaps: z.array(factGap)
});
const sessionLog = z.strictObject({
    name: nonempty,
    visible: z.boolean().nullable(),
    size: z.int().nonnegative().nullable(),
    textId: z.int().nonnegative().nullable(),
    body: z.strictObject({en: z.string().nullable(), zh: z.string().nullable()}).nullable(),
    bodySource: z.enum(['Text', 'landing']).nullable(),
    gaps: z.array(factGap)
});
const sessionTerminal = z.strictObject({
    key: nonempty,
    serial: z.int().nonnegative(),
    zone: zoneAddress.nullable(),
    zoneNumber: z.int().nonnegative().nullable(),
    passwordProtected: z.boolean().nullable(),
    logs: z.array(sessionLog),
    logsComplete: z.boolean(),
    facts: sessionFacts
});
const guideTerminalSessionFormat = 'gtfo-forge-guide-terminal-session' as const;
export const guideTerminalSessionsFormat = 'gtfo-forge-guide-terminal-sessions' as const;
export const guideTerminalSessionsIndexFormat = 'gtfo-forge-guide-terminal-session-index' as const;
const guideTerminalSession = z
    .strictObject({
        format: z.literal(guideTerminalSessionFormat),
        schemaVersion: z.literal(formatVersion),
        captureSchema: z.literal('forge.level-guide.landing.v2'),
        level: z.string().regex(/^R[1-8][A-E](?:\d+|X)$/),
        gameRevision: z.int().positive(),
        gameBuild: nonempty,
        sessionId: nonempty,
        generationId: nonempty,
        capturedAtUtc: z.string().datetime({offset: true}),
        seed: z.int().nonnegative(),
        sources: z.strictObject({terrainSha256: sha256, landingSha256: sha256}),
        terminals: z.array(sessionTerminal),
        gaps: z.array(terminalGap)
    })
    .superRefine((value, context) => {
        const keys = value.terminals.map(row => row.key.toUpperCase());
        if (new Set(keys).size !== keys.length) context.addIssue({code: 'custom', path: ['terminals'], message: '同代终端键重复'});
        for (const [index, terminal] of value.terminals.entries()) {
            const itemKeys = terminal.facts.items.map(item => item.key.toUpperCase());
            if (new Set(itemKeys).size !== itemKeys.length)
                context.addIssue({code: 'custom', path: ['terminals', index, 'facts', 'items'], message: '同台终端库存键重复'});
            const commandNames = terminal.facts.commands.map(command => command.name.toUpperCase());
            if (new Set(commandNames).size !== commandNames.length)
                context.addIssue({code: 'custom', path: ['terminals', index, 'facts', 'commands'], message: '同台终端指令名重复'});
            const names = terminal.logs.map(log => log.name.toUpperCase());
            if (new Set(names).size !== names.length) context.addIssue({code: 'custom', path: ['terminals', index, 'logs'], message: '同台终端日志重复'});
            for (const [logIndex, log] of terminal.logs.entries())
                if ((log.body === null) !== (log.bodySource === null))
                    context.addIssue({code: 'custom', path: ['terminals', index, 'logs', logIndex], message: '日志正文与来源不一致'});
        }
    });
export type GuideTerminalSession = z.infer<typeof guideTerminalSession>;
/** 生成器内存中的会话集；公开下载使用逐关分块索引。 */
export const guideTerminalSessionsFile = z
    .strictObject({
        format: z.literal(guideTerminalSessionsFormat),
        schemaVersion: z.literal(formatVersion),
        gameRevision: z.int().positive(),
        sources: z.strictObject({textSha256: sha256}),
        levels: z.record(
            z.string(),
            z.discriminatedUnion('status', [
                z.strictObject({status: z.literal('available'), session: guideTerminalSession}),
                z.strictObject({status: z.literal('missing'), reason: nonempty})
            ])
        )
    })
    .superRefine((value, context) => {
        for (const [level, entry] of Object.entries(value.levels))
            if (entry.status === 'available' && (entry.session.level !== level || entry.session.gameRevision !== value.gameRevision))
                context.addIssue({code: 'custom', path: ['levels', level], message: '会话关卡或构建不一致'});
    });
export type GuideTerminalSessionsFile = z.infer<typeof guideTerminalSessionsFile>;

export const guideTerminalSessionsIndex = z.strictObject({
    format: z.literal(guideTerminalSessionsIndexFormat),
    schemaVersion: z.literal(formatVersion),
    gameRevision: z.int().positive(),
    sources: z.strictObject({textSha256: sha256}),
    levels: z.record(
        z.string().regex(/^R[1-8][A-E](?:\d+|X)$/),
        z.discriminatedUnion('status', [
            z.strictObject({
                status: z.literal('available'),
                chunks: z
                    .array(
                        z.strictObject({
                            sha256,
                            bytes: z
                                .int()
                                .positive()
                                .max(200 * 1024)
                        })
                    )
                    .min(1)
            }),
            z.strictObject({status: z.literal('missing'), reason: nonempty})
        ])
    )
});

/** UI 取这一代的会话；指定了另一代时拒绝回退到当前或其他关。 */
export function selectGuideTerminalSession(file: GuideTerminalSessionsFile, level: string, generationId?: string): GuideTerminalSession | null {
    const entry = file.levels[level];
    return entry?.status === 'available' && (generationId === undefined || generationId === entry.session.generationId) ? entry.session : null;
}
export const findGuideTerminalItem = (session: GuideTerminalSession, terminalKey: string, key: string) =>
    session.terminals
        .find(terminal => terminal.key.toUpperCase() === terminalKey.toUpperCase())
        ?.facts.items.find(item => item.key.toUpperCase() === key.toUpperCase()) ?? null;
/** 必须给完整终端键，不能按 Zone 合并不同终端的本地日志。 */
export function findGuideTerminalLog(session: GuideTerminalSession, terminalKey: string, filename: string) {
    return (
        session.terminals
            .find(terminal => terminal.key.toUpperCase() === terminalKey.toUpperCase())
            ?.logs.find(log => log.name.toUpperCase() === filename.toUpperCase()) ?? null
    );
}
