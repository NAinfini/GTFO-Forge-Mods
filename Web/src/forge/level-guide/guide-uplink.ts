/** 同一生成的原生发送端引用 → 接收端；不把区域、位置或枚举次序当作对象身份。 */
import {z} from 'zod';
import type {PublicLevelLayout} from './guide-layout.ts';

const vector = z.tuple([z.number(), z.number(), z.number()]);
const text = z.string().min(1);
const location = z.strictObject({
    nativePath: text,
    serial: z.int(),
    name: z.string().nullable(),
    zone: text,
    room: text.nullable(),
    position: vector,
    /** 每台终端的已注册命令，不等于当前可用命令或执行成功回执。 */
    commands: z.array(z.strictObject({command: z.string(), text: z.string().nullable()})),
    logs: z.array(z.strictObject({name: z.string(), visible: z.boolean().nullable()})).optional()
});
export const guideUplinkBindings = z
    .strictObject({
        gameRevision: z.int().positive(),
        gameBuild: text,
        generationId: text,
        sourceSha256: z.string().regex(/^[a-f0-9]{64}$/),
        pairs: z.array(
            z.strictObject({
                source: text,
                target: z.enum(['objective/main', 'objective/secondary', 'objective/third']),
                objective: z.int().positive(),
                rounds: z.int().positive(),
                sender: location,
                receiver: location
            })
        ),
        gaps: z.array(
            z.strictObject({
                source: z.string().nullable(),
                reason: z.enum([
                    'missing-terminals',
                    'duplicate-native-path',
                    'missing-layer',
                    'unknown-objective',
                    'objective-mismatch',
                    'unresolved-chain',
                    'missing-receiver',
                    'unresolved-receiver',
                    'receiver-type-mismatch',
                    'receiver-link-mismatch',
                    'self-link',
                    'location-mismatch',
                    'unlocated-terminal'
                ])
            })
        )
    })
    .superRefine((value, context) => {
        const seen = new Set<string>();
        value.pairs.forEach((pair, index) => {
            if (pair.source !== pair.sender.nativePath || pair.sender.nativePath === pair.receiver.nativePath || seen.has(pair.source))
                context.addIssue({code: 'custom', path: ['pairs', index], message: '上行实例引用重复或发送端身份不一致'});
            seen.add(pair.source);
        });
    });
type GuideUplinkBindings = z.infer<typeof guideUplinkBindings>;
type GuideUplinkPair = GuideUplinkBindings['pairs'][number];

/** 运行时选择只引用当前导入上下文；生成号不进入作者的 catalog 路线。 */
export type GuideUplinkSelection = {generationId: string; sourceSha256: string; source: string};
export type GuideUplinkChoices = {generationId: string; sourceSha256: string; byConnection: Readonly<Record<string, string>>};
export const guideUplinkPointId = (generationId: string, nativePath: string) => 'uplink-terminal/' + JSON.stringify([generationId, nativePath]);

export function resolveGuideUplinkPair(
    bindings: GuideUplinkBindings | undefined,
    selection: GuideUplinkSelection | undefined,
    layout: PublicLevelLayout,
    target: string
): GuideUplinkPair | undefined {
    if (
        !bindings ||
        !selection ||
        bindings.generationId !== selection.generationId ||
        bindings.sourceSha256 !== selection.sourceSha256 ||
        bindings.gameRevision !== layout.gameRevision
    )
        return undefined;
    const candidates = bindings.pairs.filter(pair => pair.source === selection.source && pair.target === target);
    if (candidates.length !== 1) return undefined;
    const pair = candidates[0]!,
        need = layout.objectiveNeeds?.find(need => need.target === target),
        rounds = layout.objectiveRounds?.find(entry => entry.target === target);
    return pair.source === pair.sender.nativePath &&
        pair.sender.nativePath !== pair.receiver.nativePath &&
        [pair.sender.zone, pair.receiver.zone].every(address => layout.zones.some(zone => zone.address === address)) &&
        need?.type === 'CorruptedTerminalUplink' &&
        pair.objective === need.objective &&
        rounds?.type === need.type &&
        pair.rounds === rounds.rounds.length
        ? pair
        : undefined;
}

/** 注册是本端命令角色证据，不等于命令当前可见或实际执行成功。 */
export function guideUplinkCommandRegistered(endpoint: GuideUplinkPair['sender'], verb: string): boolean {
    const roles: Record<string, readonly string[]> = {
        UPLINK_CONNECT: ['TerminalUplinkConnect', 'TerminalCorruptedUplinkConnect'],
        UPLINK_VERIFY: ['TerminalUplinkVerify', 'TerminalCorruptedUplinkVerify'],
        UPLINK_CONFIRM: ['TerminalUplinkConfirm'],
        LOGS: ['ListLogs'],
        READ: ['ReadLog']
    };
    return endpoint.commands.some(command => roles[verb]?.includes(command.command) && command.text?.trim().toUpperCase() === verb);
}
