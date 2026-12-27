// 全站共用的小件（DESIGN.md「含义色与图标」）：图标方块、含义徽章、带图标的分区标题、数值格、类别卡、选项卡。
// 颜色只从 tone.ts 取；文字永远在，颜色和图标只是帮人更快认出含义。
import type {ComponentProps, KeyboardEvent, ReactNode} from 'react';
import {LayoutGrid, type LucideIcon} from 'lucide-react';
import {cn} from '../lib/utils.ts';
import {SimpleTooltip} from '../ui/tooltip.tsx';
import {toneColor, toneInk, toneSoft, type Tone} from './tone.ts';

/** 背景点缀：一层很淡的点阵和角上一团含义色微光，放在抬头面板或空区底下。父元素需要 relative 与 overflow-hidden；
 *  点缀不接收指针，文字对比度按底色计算，不受它影响。 */
export function Backdrop({tone, className}: {tone: Tone; className?: string}) {
    return (
        <span
            aria-hidden="true"
            className={cn('pointer-events-none absolute inset-0', className)}
            style={{
                background:
                    `radial-gradient(circle at 100% 0, color-mix(in oklab, ${toneColor[tone]} 14%, transparent), transparent 55%),` +
                    'radial-gradient(var(--ui-grid-dot) 1px, transparent 1.5px) 0 0 / 16px 16px'
            }}
        />
    );
}

const tileSize = {sm: 'size-6 [&_svg]:size-3.5', md: 'size-8 [&_svg]:size-4', lg: 'size-10 [&_svg]:size-5', xl: 'size-14 [&_svg]:size-7'} as const;

/** 一个含义色方块里放一个图标：标明「这是什么」。装饰，不读出来。 */
export function IconTile({icon: Icon, tone, size = 'md', className}: {icon: LucideIcon; tone: Tone; size?: keyof typeof tileSize; className?: string}) {
    return (
        <span
            aria-hidden="true"
            className={cn('inline-flex shrink-0 items-center justify-center rounded-control', tileSize[size], toneSoft[tone], toneInk[tone], className)}
        >
            <Icon />
        </span>
    );
}

/** 含义徽章：图标 + 短字，用于种类、状态、栏位。 */
export function ToneBadge({
    tone,
    icon: Icon,
    children,
    className,
    ...props
}: {tone: Tone; icon?: LucideIcon; children: ReactNode} & Omit<ComponentProps<'span'>, 'children'>) {
    return (
        <span
            {...props}
            className={cn(
                'inline-flex h-5 w-fit shrink-0 items-center gap-1 rounded-control px-1.5 text-eyebrow font-medium whitespace-nowrap',
                toneSoft[tone],
                toneInk[tone],
                className
            )}
        >
            {Icon && <Icon aria-hidden="true" className="size-3.5 shrink-0" />}
            {children}
        </span>
    );
}

/** 分区标题：图标方块 + 标题 + 可选数量和右侧操作。 */
export function SectionHeader({
    icon,
    tone,
    title,
    count,
    help,
    actions,
    level = 2,
    id,
    className
}: {
    icon: LucideIcon;
    tone: Tone;
    title: ReactNode;
    count?: ReactNode;
    help?: ReactNode;
    actions?: ReactNode;
    level?: 2 | 3;
    id?: string;
    className?: string;
}) {
    const Heading = level === 2 ? 'h2' : 'h3';
    return (
        <header className={cn('flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2', className)}>
            <IconTile icon={icon} tone={tone} size={level === 2 ? 'md' : 'sm'} />
            <div className="grid min-w-0 flex-1 gap-0.5">
                <Heading id={id} className={cn('m-0 flex min-w-0 items-baseline gap-2 text-fg-1', level === 2 ? 'text-section' : 'text-ui font-semibold')}>
                    <span className="min-w-0 [overflow-wrap:anywhere]">{title}</span>
                    {count !== undefined && <span className="font-mono text-ui-sm font-normal text-fg-3 tabular-nums">{count}</span>}
                </Heading>
                {help && <p className="m-0 text-ui-sm text-fg-3">{help}</p>}
            </div>
            {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </header>
    );
}

/** 一个数：图标、标签、等宽数值。没有条——数自己就是信息。`compact` 用在窄栏里的事实格（检查器、详情侧栏）。 */
export function StatTile({
    icon,
    tone,
    label,
    value,
    detail,
    compact,
    className,
    ...props
}: {icon: LucideIcon; tone: Tone; label: ReactNode; value: ReactNode; detail?: ReactNode; compact?: boolean} & Omit<ComponentProps<'div'>, 'children'>) {
    return (
        <div
            {...props}
            className={cn(
                'flex min-w-0 items-center rounded-control border border-line bg-panel',
                compact ? 'gap-2 px-2 py-1.5' : 'gap-3 px-3 py-2.5',
                className
            )}
        >
            <IconTile icon={icon} tone={tone} size={compact ? 'sm' : 'md'} />
            <dl className="m-0 grid min-w-0">
                <dt className="truncate text-ui-sm text-fg-3">{label}</dt>
                <dd className={cn('m-0 font-mono text-fg-1 tabular-nums [overflow-wrap:anywhere]', compact ? 'text-ui font-semibold' : 'text-section')}>
                    {value}
                    {detail && <span className="ml-1.5 font-sans text-ui-sm font-normal text-fg-3">{detail}</span>}
                </dd>
            </dl>
        </div>
    );
}

export interface FilterChip<T extends string> {
    value: T;
    label: string;
    icon: LucideIcon;
    tone: Tone;
    count?: number;
}
/** 按种类筛选的一排胶囊：每颗带含义色图标和可选数量，按下只看这一种，再按一次回到全部。
 *  数量为 0 的种类不可按（除非正按着）；给了 `emptyReason` 时它仍能被指到，悬停与聚焦的提示说为什么不能按。
 *  给了 `all` 时最前面多一颗「全部」，没有按着任何一种时它亮着，按它回到全部。选中走「卡片选中」写法。 */
export function FilterChips<T extends string>({
    label,
    items,
    value,
    onChange,
    className,
    all,
    emptyReason
}: {
    label: string;
    items: readonly FilterChip<T>[];
    value: T | null;
    onChange: (value: T | null) => void;
    className?: string;
    /** 最前面的「全部」片：文字、可选数量（一般是总数）与图标（默认网格）。 */
    all?: {label: string; count?: number; icon?: LucideIcon};
    /** 数量为 0 的片不能按的原因，放进它的提示，例如「还没有这类作品」。 */
    emptyReason?: string;
}) {
    const chip = (key: string, Icon: LucideIcon, iconClass: string, text: string, count: number | undefined, pressed: boolean, choose: () => void) => {
        const empty = count === 0 && !pressed,
            explained = empty && emptyReason != null;
        const button = (
            <button
                key={key}
                type="button"
                aria-pressed={pressed}
                data-filter-chip={key}
                disabled={empty && !explained}
                aria-disabled={explained || undefined}
                onClick={() => {
                    if (!empty) choose();
                }}
                className={cn(
                    'inline-flex h-control-sm items-center gap-1.5 rounded-control border px-2 text-ui-sm whitespace-nowrap transition-colors duration-(--ui-dur-fast) ease-standard',
                    'outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50 aria-disabled:opacity-50 pointer-coarse:h-touch',
                    pressed
                        ? 'border-accent bg-accent-soft text-accent-soft-ink'
                        : empty
                          ? 'border-line bg-panel text-fg-2'
                          : 'border-line bg-panel text-fg-2 hover:border-line-strong hover:bg-hover hover:text-fg-1'
                )}
            >
                <Icon aria-hidden="true" className={cn('size-3.5 shrink-0', iconClass)} />
                {text}
                {count !== undefined && <span className="font-mono text-fg-3 tabular-nums">{count}</span>}
            </button>
        );
        return explained ? (
            <SimpleTooltip key={key} label={emptyReason}>
                {button}
            </SimpleTooltip>
        ) : (
            button
        );
    };
    return (
        <div role="group" aria-label={label} className={cn('flex flex-wrap gap-1.5', className)}>
            {all && chip('*', all.icon ?? LayoutGrid, 'text-fg-3', all.label, all.count, value === null, () => onChange(null))}
            {items.map(item => {
                const pressed = value === item.value;
                return chip(item.value, item.icon, toneInk[item.tone], item.label, item.count, pressed, () => onChange(pressed ? null : item.value));
            })}
        </div>
    );
}

export interface OptionCard<T extends string> {
    value: T;
    icon: LucideIcon;
    tone: Tone;
    title: string;
    description: string;
}
/** 二选一 / 多选一的大选项：每项一个图标、一行名字、一句说明，选中走「卡片选中」写法（微染底 + 琥珀边）。
 *  这是带说明的分段控件，键盘用方向键在选项之间移动。 */
export function OptionCards<T extends string>({
    label,
    value,
    options,
    onChange,
    className,
    columns
}: {
    label: string;
    value: T;
    options: readonly OptionCard<T>[];
    onChange: (value: T) => void;
    className?: string;
    columns?: string;
}) {
    const keys = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
        const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
        if (!step) return;
        event.preventDefault();
        const next = options[(index + step + options.length) % options.length]!;
        onChange(next.value);
        (event.currentTarget.parentElement?.children[(index + step + options.length) % options.length] as HTMLElement | undefined)?.focus();
    };
    return (
        <div
            role="radiogroup"
            aria-label={label}
            className={cn('grid gap-2', columns ?? 'grid-cols-[repeat(auto-fit,minmax(min(100%,240px),1fr))]', className)}
        >
            {options.map((option, index) => {
                const checked = option.value === value,
                    Icon = option.icon;
                return (
                    <button
                        key={option.value}
                        type="button"
                        role="radio"
                        aria-checked={checked}
                        tabIndex={checked ? 0 : -1}
                        onClick={() => onChange(option.value)}
                        onKeyDown={event => keys(event, index)}
                        className={cn(
                            'flex min-w-0 items-start gap-3 rounded-control border p-3 text-left transition-colors duration-(--ui-dur-fast) ease-standard',
                            'outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
                            checked ? 'border-accent bg-accent-soft' : 'border-line bg-panel hover:border-line-strong hover:bg-hover'
                        )}
                    >
                        <IconTile icon={Icon} tone={option.tone} />
                        <span className="grid min-w-0 gap-0.5">
                            <span className={cn('text-ui font-semibold', checked ? 'text-accent-soft-ink' : 'text-fg-1')}>{option.title}</span>
                            <span className="text-ui-sm leading-[1.5] text-fg-2">{option.description}</span>
                        </span>
                        <span
                            aria-hidden="true"
                            className={cn(
                                'ml-auto mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border-2',
                                checked ? 'border-accent' : 'border-line-strong'
                            )}
                        >
                            {checked && <span className="size-2 rounded-full bg-accent" />}
                        </span>
                    </button>
                );
            })}
        </div>
    );
}
