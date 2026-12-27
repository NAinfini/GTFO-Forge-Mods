import * as React from 'react';
import {ChevronRight, CircleAlert, type LucideIcon} from 'lucide-react';
import {t} from '../i18n/i18n.ts';
import {cn} from '../lib/utils.ts';
import {DialogShell, type DialogAction} from '../editor/dialog-shell.tsx';
import {IconTile} from '../visual/pieces.tsx';
import {toneInk, type Tone} from '../visual/tone.ts';
import {Tooltip, TooltipContent, TooltipTrigger} from './tooltip.tsx';

// 摘要行 + 聚焦弹窗（§2.3）：检查器里一项只占一行——图标、类别色、（可选的）序号、名字和当前值；
// 点这一行打开一个只编辑这一项的弹窗（站里唯一的 DialogShell）。改过的值左边一条琥珀竖线、下面灰字写原版值；
// 有问题时值变红并带一个圆点。关上弹窗焦点回到这一行。

export interface SummaryRowProps {
    icon: LucideIcon;
    tone: Tone;
    label: string;
    compact?: boolean;
    /** 一行的当前值：「2 轮 · 警报」「钥匙卡 · 区域 1」。 */
    value: React.ReactNode;
    /** 按契约顺序编号（门：1 门型 … 5 门后遭遇）。 */
    index?: number;
    /** 改过时给原版值的显示文字（「无」「安全门」）。 */
    vanilla?: string;
    /** 这一项挡导出的问题，一句话；有它时值变红。 */
    problem?: string;
    /** 弹窗标题，写「对象 · 内容」。 */
    dialogTitle: string;
    dialogSize?: 'md' | 'lg' | 'xl';
    /** 弹窗标题旁 ⓘ 里的说明。 */
    dialogHelp?: string;
    /** 弹窗正文。 */
    children: React.ReactNode;
    /** 选择类的弹窗才有主按钮；即改即存的不给。 */
    primary?: DialogAction;
    /** 现在不能改的原因：行变灰，原因只在悬停提示里。 */
    disabledReason?: string;
    /** 弹窗正文自己安排边距和滚动（列表–详情、表格）。 */
    flush?: boolean;
    /** 受控的弹窗开关：界面状态要能打开这一项时给（例如「定位到问题」）；不给时行自己记。 */
    open?: boolean;
    /** 读者点行或关弹窗时调用；受控时由调用方改 `open`。 */
    onOpenChange?: (open: boolean) => void;
}

/** 检查器里的一项。 */
export function SummaryRow({
    icon,
    tone,
    label,
    compact = false,
    value,
    index,
    vanilla,
    problem,
    dialogTitle,
    dialogSize = 'md',
    dialogHelp,
    children,
    primary,
    disabledReason,
    flush,
    open: openProp,
    onOpenChange
}: SummaryRowProps) {
    const [ownOpen, setOwnOpen] = React.useState(false);
    const open = openProp ?? ownOpen;
    const setOpen = (next: boolean) => {
        if (openProp === undefined) setOwnOpen(next);
        onOpenChange?.(next);
    };
    const changed = vanilla != null;
    const single = compact && !changed && !problem && index == null;
    const row = (
        <button
            type="button"
            data-slot="summary-focus-row"
            title={single && typeof value === 'string' ? [label, value].filter(Boolean).join(' · ') : undefined}
            data-changed={changed || undefined}
            data-problem={problem ? '' : undefined}
            aria-haspopup="dialog"
            aria-disabled={disabledReason ? true : undefined}
            onClick={() => {
                if (!disabledReason) setOpen(true);
            }}
            className={cn(
                'relative grid min-h-12 w-full min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-control px-2 py-1.5 text-left outline-none',
                'transition-colors duration-(--ui-dur-fast) ease-standard hover:bg-hover focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-accent pointer-coarse:min-h-touch',
                compact && 'min-h-9 gap-1.5 px-1 py-1',
                changed && 'before:absolute before:inset-y-1.5 before:left-0 before:w-0.5 before:rounded-full before:bg-accent',
                disabledReason && 'cursor-default opacity-50 hover:bg-transparent'
            )}
        >
            <span className="relative">
                <IconTile icon={icon} tone={tone} size={compact ? 'sm' : 'md'} />
                {index != null && (
                    <span
                        aria-hidden="true"
                        className={cn(
                            'absolute -right-1.5 -bottom-1 flex size-4 items-center justify-center rounded-full border border-panel bg-raised font-mono text-[10px] font-semibold leading-none',
                            toneInk[tone]
                        )}
                    >
                        {index}
                    </span>
                )}
            </span>
            <span className={single ? 'flex min-w-0 flex-wrap items-center justify-between gap-x-1.5' : 'grid min-w-0 gap-0.5'}>
                <span className={single ? 'min-w-0 truncate text-ui font-medium text-fg-1' : 'truncate text-ui-sm text-fg-3'}>
                    {index != null && <span className="sr-only">{index}. </span>}
                    {label}
                </span>
                <span
                    className={cn(
                        'flex min-w-0 items-center gap-1.5 text-ui font-medium',
                        problem ? 'text-danger-ink' : 'text-fg-1',
                        single && 'text-ui-sm font-normal text-fg-3'
                    )}
                >
                    {problem && <CircleAlert aria-hidden="true" className="size-3.5 shrink-0" />}
                    <span className="min-w-0 truncate">{value}</span>
                </span>
                {changed && (
                    <span data-slot="summary-focus-row-vanilla" className="truncate text-ui-sm text-fg-4">
                        {t('sharedUi.vanilla', {value: vanilla})}
                    </span>
                )}
                {problem && <span className="sr-only">{problem}</span>}
            </span>
            <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-fg-3" />
        </button>
    );
    return (
        <>
            {disabledReason ? (
                <Tooltip>
                    <TooltipTrigger render={row} />
                    <TooltipContent>{disabledReason}</TooltipContent>
                </Tooltip>
            ) : problem ? (
                <Tooltip>
                    <TooltipTrigger render={row} />
                    <TooltipContent>{problem}</TooltipContent>
                </Tooltip>
            ) : (
                row
            )}
            <DialogShell open={open} onOpenChange={setOpen} title={dialogTitle} help={dialogHelp} size={dialogSize} primary={primary} flush={flush}>
                {children}
            </DialogShell>
        </>
    );
}

export interface SummaryGroupProps {
    /** 组标题；检查器里同一对象的几项放一组。 */
    title?: string;
    /** 标题右边的一个小动作（例如「?」）。 */
    trailing?: React.ReactNode;
    children: React.ReactNode;
    className?: string;
}

/** 一组摘要行：行之间一条细线，整组一块面板。 */
export function SummaryGroup({title, trailing, children, className}: SummaryGroupProps) {
    const id = React.useId();
    return (
        <section data-slot="summary-group" aria-labelledby={title ? id : undefined} className={cn('grid min-w-0 gap-1', className)}>
            {(title || trailing) && (
                <div className="flex min-h-7 items-center gap-1 px-1">
                    {title && (
                        <h3 id={id} className="m-0 min-w-0 truncate text-label text-fg-3">
                            {title}
                        </h3>
                    )}
                    {trailing}
                </div>
            )}
            <div className="grid min-w-0 divide-y divide-line rounded-overlay border border-line bg-raised p-1 [&>*]:rounded-control">{children}</div>
        </section>
    );
}
