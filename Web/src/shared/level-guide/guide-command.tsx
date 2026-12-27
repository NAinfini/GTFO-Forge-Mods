import {useEffect, useRef, useState, type ReactNode} from 'react';
import {Check, ChevronRight, Copy} from 'lucide-react';
import {t} from '../i18n/i18n.ts';
import {cn} from '../lib/utils.ts';
import {IconButton} from '../ui/button.tsx';

/*
 * 攻略步骤里的终端指令（官方关卡攻略，合同 §4.3.1 / G1）。只做展示与交互，不读攻略数据、不存进度。
 *
 * 数据（Web/src/forge/level-guide/guide-public.ts，格式与规则在 guide-source.ts）：
 *  - 流程步骤 sections.route.steps[i]：
 *      commands: PublicCommand[]   {text, purpose:{zh,en}}
 *          text 的固定字词是终端原文，待填项是英文 token，例如 `QUERY HSU_<number>`、`LIST CELL ZONE_17`、`PING KEY_<colour>_<number> -T`。
 *          尖括号部分是本局才知道的值（purpose 写了从哪里读到）。复制只取第一个尖括号之前的部分（`QUERY HSU_`），
 *          玩家粘贴后接着输入本局的值；没有尖括号的指令整行复制。
 *      party: PublicPartyGroup[]   {players:number[], to:PublicObject, task?:{zh,en}}
 *          玩家 1–4 与四人配装同号；只有一组 [1,2,3,4] 时全队同行、没有 task；分头时每组都有 task。
 *          to 是区域，或检查点答案 {kind:'checkpoint',checkpoint,door:false}。
 *      checkpoints: PublicCheckpoint[] 本步要查的随机位置：{id, subject, name, candidates:[{zone,door}], commands, read, steps}；
 *          commands 同样用本组件显示，read 说明怎么从结果读出区域。正文、how、task 里的 `{<id>}` 换成答案区域。
 *  - 攻略图路点 sections.map.plans[k].route[j]：同样有 commands（how 为空时 commands 也为空）。
 *
 * 组件：
 *  <GuideCommand text purpose?/>
 *      一条指令：终端样式的代码框，尖括号待填部分单独着色；框内右侧是复制图标按钮（提示与读屏名「复制」），
 *      把 commandCopyText(text) 写进剪贴板，成功后图标换成对勾并在旁边显示「已复制」约 2 秒，同时用 role=status 播报；
 *      剪贴板不可用时显示失败原因，指令文字仍可手动选中复制。purpose 显示在框下方。
 *  <GuideCommandList commands/>
 *      一组指令按输入顺序编号排列；commands 为 {text, purpose?}[]（purpose 已按语言取好的字符串）。空数组不渲染。
 *
 * 说明由调用方按语言取好；指令里的固定英文 token 由本组件按当前语言显示。
 */

/** 剪贴板里放的部分：到第一个 <待填> 为止，玩家粘贴后直接接着输入本局的值。 */
const commandCopyText = (text: string) => (text.includes('<') ? text.slice(0, text.indexOf('<')) : text);

/** 把指令拆成固定部分与 <待填> 部分。 */
function commandParts(text: string) {
    return text
        .split(/(<[^<>\s]+>)/)
        .filter(Boolean)
        .map(part => ({part, placeholder: /^<[^<>\s]+>$/.test(part)}));
}

export function GuideCommand({
    text,
    purpose,
    className,
    renderPurpose = text => text
}: {
    text: string;
    purpose?: string;
    className?: string;
    renderPurpose?: (text: string) => ReactNode;
}) {
    const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
    const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    useEffect(() => () => clearTimeout(timer.current), []);
    async function copy() {
        clearTimeout(timer.current);
        try {
            await navigator.clipboard.writeText(commandCopyText(text));
            setState('copied');
        } catch {
            setState('failed');
        }
        timer.current = setTimeout(() => setState('idle'), 2000);
    }
    const hasPlaceholder = text.includes('<');
    const copied = state === 'copied';
    return (
        <div data-guide-command="" className={cn('flex min-w-0 flex-col gap-1.5', className)}>
            <div className="flex min-h-control min-w-0 items-center gap-2 rounded-control border border-line bg-stage py-0.5 pr-0.5 pl-2.5 shadow-[inset_0_1px_0_var(--ui-edge-hair)]">
                <ChevronRight aria-hidden="true" className="size-3.5 shrink-0 text-fg-4" />
                <code className="min-w-0 flex-1 py-1 font-mono text-ui leading-[1.5] whitespace-pre-wrap [overflow-wrap:anywhere] text-fg-1 select-all">
                    {commandParts(text).map(({part, placeholder}, index) =>
                        placeholder ? (
                            <span key={index} className="rounded-key bg-accent-soft px-0.5 text-accent-soft-ink italic">
                                {'<' + t('guideHome.command.placeholder.' + part.slice(1, -1)) + '>'}
                            </span>
                        ) : (
                            <span key={index}>{part}</span>
                        )
                    )}
                </code>
                {copied && (
                    <span aria-hidden="true" className="shrink-0 text-ui-sm font-medium text-success-ink">
                        {t('levelGuide.command.copied')}
                    </span>
                )}
                <IconButton
                    size="icon-sm"
                    label={copied ? t('levelGuide.command.copied') : t('common.action.copy')}
                    onClick={() => void copy()}
                    icon={copied ? <Check /> : <Copy />}
                    className={cn('shrink-0', copied && 'text-success-ink hover:text-success-ink')}
                />
            </div>
            <span role="status" className="sr-only">
                {copied ? t('levelGuide.command.copied') : state === 'failed' ? t('levelGuide.command.copyFailed') : ''}
            </span>
            {state === 'failed' && (
                <span className="text-ui-sm text-danger-ink" aria-hidden>
                    {t('levelGuide.command.copyFailed')}
                </span>
            )}
            {(purpose || hasPlaceholder) && (
                <span className="text-ui-sm leading-[1.55] text-fg-2">
                    {purpose && renderPurpose(purpose)}
                    {hasPlaceholder && (
                        <span className="text-fg-3">
                            {purpose ? ' ' : ''}
                            {t('guideHome.command.hint')}
                        </span>
                    )}
                </span>
            )}
        </div>
    );
}

export function GuideCommandList({
    commands,
    className,
    renderPurpose
}: {
    commands: readonly {text: string; purpose?: string}[];
    className?: string;
    renderPurpose?: (text: string) => ReactNode;
}) {
    if (!commands.length) return null;
    return (
        <ol data-guide-commands="" className={cn('m-0 grid list-none gap-2.5 p-0', className)} aria-label={t('levelGuide.command.list')}>
            {commands.map((command, index) => (
                <li key={index + command.text} className="flex min-w-0 items-start gap-2">
                    {commands.length > 1 && (
                        <span className="mt-2 w-4 shrink-0 text-right font-mono text-ui-sm text-fg-3 tabular-nums" aria-hidden>
                            {index + 1}
                        </span>
                    )}
                    <GuideCommand text={command.text} purpose={command.purpose} renderPurpose={renderPurpose} className="flex-1" />
                </li>
            ))}
        </ol>
    );
}
