import type {ComponentProps, ReactNode} from 'react';
import {ChevronRight, type LucideIcon} from 'lucide-react';
import {cn} from '../../../../shared/lib/utils.ts';
import {IconTile} from '../../../../shared/visual/pieces.tsx';
import {toneEdge, type Tone} from '../../../../shared/visual/tone.ts';
import {SummaryRow, type SummaryRowProps} from '../../../../shared/ui/summary-row.tsx';
import {t} from '../../../../shared/i18n/i18n.ts';
import {levelDialogs} from '../../map-summary-dialog.ts';
import type {MapLevelRow} from '../../state/map-view.ts';

export function PanelCard({
    icon,
    tone,
    title,
    meta,
    actions,
    edge,
    children,
    className,
    bodyClassName,
    folded,
    ...props
}: {
    icon: LucideIcon;
    tone: Tone;
    title: ReactNode;
    /** 标题后面的一句小字：完成度、条数、「改了马上在右边看到」。 */
    meta?: ReactNode;
    /** 标题栏右端：开关、⋯ 菜单、一两个图标按钮。 */
    actions?: ReactNode;
    edge?: Tone;
    children?: ReactNode;
    bodyClassName?: string;
    folded?: boolean;
} & Omit<ComponentProps<'section'>, 'title' | 'ref'>) {
    const Head = folded ? 'summary' : 'header';
    const Group = folded ? 'details' : 'section';
    return (
        <Group
            {...props}
            className={cn('group/panel grid min-w-0 gap-1 border-b border-line pb-2 last:border-0', edge && ['border-l-2 pl-2', toneEdge[edge]], className)}
        >
            <Head className={cn('flex min-h-row min-w-0 items-center gap-2 px-1', folded && 'cursor-pointer list-none rounded-control hover:bg-hover')}>
                <IconTile icon={icon} tone={tone} size="sm" />
                <h3 className="m-0 min-w-0 shrink truncate text-ui font-semibold text-fg-1">{title}</h3>
                {meta != null ? <span className="min-w-0 flex-1 truncate text-ui-sm text-fg-3">{meta}</span> : <span className="flex-1" />}
                {actions != null ? <span className="flex shrink-0 items-center gap-1">{actions}</span> : null}
                {folded && <ChevronRight aria-hidden="true" className="size-3.5 text-fg-3 group-open/panel:rotate-90" />}
            </Head>
            {children != null ? <div className={cn('grid min-w-0 gap-1', bodyClassName)}>{children}</div> : null}
        </Group>
    );
}

/** 卡里一行只读的事实：名字 · 当前值 · 行尾一个去改的链接。值不在这里改，改的地方只有一个。 */
export function FactLine({
    label,
    value,
    action,
    onAction,
    problem,
    ...props
}: {label: ReactNode; value: ReactNode; action?: string; onAction?: () => void; problem?: boolean} & Omit<ComponentProps<'div'>, 'children'>) {
    return (
        <div {...props} className="grid min-h-row min-w-0 grid-cols-[fit-content(45%)_minmax(0,1fr)_auto] items-center gap-2 px-1 text-ui">
            <span className="truncate text-fg-3" title={typeof label === 'string' ? label : undefined}>
                {label}
            </span>
            <span
                title={typeof value === 'string' ? value : undefined}
                className={cn('min-w-0 text-right', problem ? 'text-danger-ink' : 'truncate text-fg-1')}
            >
                {value}
            </span>
            {action && onAction ? (
                <button
                    type="button"
                    onClick={onAction}
                    className="shrink-0 cursor-pointer rounded-control border-0 bg-transparent px-1 py-0.5 text-ui-sm text-accent-ink outline-none [font:inherit] hover:underline focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-accent"
                >
                    {action}
                </button>
            ) : (
                <span />
            )}
        </div>
    );
}

/** 卡里一行可点的跳转：图标、名字、小字、›。点了去别处（画布上的对象、别的面板、抽屉）。 */
export function JumpLine({
    icon,
    label,
    detail,
    trailing,
    onClick,
    ...props
}: {icon?: ReactNode; label: ReactNode; detail?: ReactNode; trailing?: ReactNode; onClick: () => void} & Omit<
    ComponentProps<'button'>,
    'children' | 'onClick'
>) {
    return (
        <button
            type="button"
            {...props}
            onClick={onClick}
            className="group/jump flex min-h-row w-full min-w-0 cursor-pointer items-center gap-2 rounded-control border-0 bg-transparent px-1 py-1 text-left text-ui text-fg-1 outline-none [font:inherit] hover:bg-hover focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-accent [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4"
        >
            {icon != null ? (
                <span aria-hidden="true" className="flex size-4 items-center justify-center text-fg-3">
                    {icon}
                </span>
            ) : null}
            <span className="min-w-0 flex-1 truncate" title={typeof label === 'string' ? label : undefined}>
                {label}
            </span>
            {detail != null ? (
                <span title={typeof detail === 'string' ? detail : undefined} className="max-w-[55%] truncate text-ui-sm text-fg-3">
                    {detail}
                </span>
            ) : null}
            {trailing ?? <ChevronRight aria-hidden="true" className="size-3.5 text-fg-4 group-hover/jump:text-fg-2" />}
        </button>
    );
}

/** 字段多的一项在面板上只是一行摘要，点开是弹窗。外层带整关这一项的名字（`levelDialogs`）：问题定位、地址与
 *  `openLevelRow` 按名字打开同一个弹窗。弹窗车道把正文换成宽弹窗时只换 `children`，这一行和名字不变。 */
export function LevelDialogRow({
    row,
    dialogTitle,
    size = 'md',
    children,
    ...props
}: Omit<SummaryRowProps, 'dialogTitle' | 'dialogSize' | 'children'> & {
    row: MapLevelRow;
    dialogTitle?: string;
    size?: SummaryRowProps['dialogSize'];
    children: ReactNode;
}) {
    return (
        <div {...levelDialogs.row(row)} className="min-w-0">
            <SummaryRow compact {...props} dialogTitle={dialogTitle ?? t('mapShell.panels.dialogTitle', {item: props.label})} dialogSize={size}>
                <div {...levelDialogs.dialog(row)} className={props.flush ? 'flex min-h-0 min-w-0 flex-1 flex-col' : 'grid min-w-0 gap-3'}>
                    {children}
                </div>
            </SummaryRow>
        </div>
    );
}

/** 一个面板的正文：一列卡，间距一致。 */
export function PanelStack({children, className, ...props}: ComponentProps<'div'>) {
    return (
        <div {...props} className={cn('grid min-w-0 content-start gap-2 px-2.5 py-2', className)}>
            {children}
        </div>
    );
}
