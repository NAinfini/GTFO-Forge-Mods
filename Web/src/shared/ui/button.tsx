import * as React from 'react';
import {Button as ButtonPrimitive} from '@base-ui/react/button';
import {cva, type VariantProps} from 'class-variance-authority';
import {LoaderCircle} from 'lucide-react';
import {cn} from '../lib/utils.ts';
import {Tooltip, TooltipTrigger, TooltipContent, type TooltipContentProps} from './tooltip.tsx';
import {useReadOnlyReason} from './read-only.tsx';

// 全站唯一的按钮（C01）。每个区最多一个琥珀实底主按钮（S1）；其余用描边、次要、幽灵或图标按钮。
//
// 按钮的三种形式（DESIGN.md「按钮形式」，全站照用）：
// - 图标 + 文字：区里的主操作与顶栏动作（导出、检查、导入、新建、已改 N、用在哪 N）、空状态的那一个按钮。
//   字数 ≤4（S2）。图标说「哪一类事」，文字说「这一个」。
// - 纯文字：弹窗页脚（取消、选用、删除）、确认框、通知里的动作、分段按钮的选项、行内链接。
//   这些地方位置已经说明了它是什么，图标只会挤字。
// - 纯图标：一眼认得、在一行里反复出现的工具动作——✕ 关闭、撤销 / 重做、⋯ 更多、＋ 添加（节标题）、
//   删除（行尾）、显示 / 隐藏、锁定、播放、聚焦、收起面板。纯图标按钮一律是 IconButton：必须给 label，
//   它同时是无障碍名与站内提示（可带快捷键）。不在这张清单里的动作不做成纯图标。
//
// 禁用的按钮仍能用 Tab 聚焦，悬停或聚焦时用 disabledReason 说原因。载入时图标换成转圈，按钮宽度不变。
const buttonVariants = cva(
    'group/button relative inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-control border border-transparent font-sans text-ui font-medium no-underline select-none outline-none ' +
        'transition-[background-color,border-color,color,box-shadow] duration-(--ui-dur-fast) ease-standard ' +
        'focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-focus ' +
        "aria-invalid:border-danger [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 " +
        'data-disabled:cursor-not-allowed',
    {
        variants: {
            variant: {
                // 主操作：琥珀实底。深色下字是近黑，浅色下更亮的琥珀 + 深字 + 1px 深边。只在聚焦或按下时发光。
                default:
                    'border-primary-edge bg-primary text-primary-ink hover:bg-primary-hover active:shadow-glow-sm focus-visible:shadow-glow-md ' +
                    'data-disabled:border-line-strong data-disabled:bg-transparent data-disabled:text-fg-4 data-disabled:shadow-none',
                secondary:
                    'border-line-strong bg-raised text-fg-1 shadow-[inset_0_1px_0_var(--ui-edge-hair)] hover:border-fg-4 hover:bg-hover aria-expanded:bg-hover aria-pressed:bg-active ' +
                    'data-disabled:border-line data-disabled:bg-transparent data-disabled:text-fg-4 data-disabled:shadow-none',
                outline:
                    'border-line-strong bg-transparent text-fg-1 hover:border-fg-4 hover:bg-hover aria-expanded:bg-hover aria-pressed:border-accent-line aria-pressed:bg-accent-soft aria-pressed:text-accent-soft-ink ' +
                    'data-disabled:border-line data-disabled:text-fg-4',
                ghost: 'bg-transparent text-fg-2 hover:bg-hover hover:text-fg-1 aria-expanded:bg-hover aria-expanded:text-fg-1 aria-pressed:bg-active aria-pressed:text-fg-1 data-disabled:text-fg-4 data-disabled:hover:bg-transparent',
                // 危险：静止时就是红描边 + 红字，悬停才填红。
                destructive:
                    'border-danger/70 bg-transparent text-danger-ink hover:border-danger hover:bg-danger hover:text-danger-contrast aria-expanded:bg-danger aria-expanded:text-danger-contrast ' +
                    'data-disabled:border-line data-disabled:text-fg-4 data-disabled:hover:bg-transparent',
                'destructive-ghost': 'bg-transparent text-danger-ink hover:bg-danger/10 aria-expanded:bg-danger/10 data-disabled:text-fg-4',
                link: 'h-auto! border-0 bg-transparent p-0! text-accent-ink underline-offset-4 hover:underline data-disabled:text-fg-4'
            },
            size: {
                default: 'h-control px-3 pointer-coarse:min-h-touch',
                xs: "h-control-xs gap-1 px-2 text-ui-sm [&_svg:not([class*='size-'])]:size-3.5",
                sm: "h-control-sm gap-1 px-2.5 text-ui-sm pointer-coarse:min-h-touch [&_svg:not([class*='size-'])]:size-3.5",
                lg: 'h-10 gap-2 px-4 pointer-coarse:min-h-touch',
                icon: 'size-control pointer-coarse:size-touch',
                'icon-xs': "size-control-xs [&_svg:not([class*='size-'])]:size-3.5",
                'icon-sm': "size-control-sm pointer-coarse:size-touch [&_svg:not([class*='size-'])]:size-3.5",
                'icon-lg': 'size-10 pointer-coarse:size-touch'
            }
        },
        defaultVariants: {variant: 'default', size: 'default'}
    }
);

type ButtonProps = ButtonPrimitive.Props &
    VariantProps<typeof buttonVariants> & {
        /** 禁用时说为什么（≤10 字）：按钮仍可聚焦，悬停或聚焦时显示。 */
        disabledReason?: string;
        /** 进行中：第一个图标换成转圈，宽度不变，按钮不可再按。 */
        loading?: boolean;
    };

function Button({className, variant = 'default', size = 'default', disabled, disabledReason: ownReason, loading = false, children, ...props}: ButtonProps) {
    // 在只读块里（手机上的工坊）：按钮本来就点不动，画成停用并说明原因。
    const readOnly = useReadOnlyReason(),
        disabledReason = readOnly ?? ownReason;
    const blocked = !!disabled || loading || !!readOnly;
    const content = loading ? <ButtonLoading>{children}</ButtonLoading> : children;
    // 渲染成带 href 的链接时就是链接：保留按钮外观，角色仍是 link（跳转不是按钮动作）。
    const {render, nativeButton: _native, ...rest} = props;
    if (!blocked && React.isValidElement<React.AnchorHTMLAttributes<HTMLAnchorElement>>(render) && render.type === 'a' && render.props.href)
        return React.cloneElement(
            render,
            {
                ...(rest as React.AnchorHTMLAttributes<HTMLAnchorElement>),
                'data-slot': 'button',
                'data-variant': variant,
                'data-size': size,
                className: cn(buttonVariants({variant, size, className}), render.props.className)
            } as React.AnchorHTMLAttributes<HTMLAnchorElement>,
            content
        );
    const button = (
        <ButtonPrimitive
            data-slot="button"
            data-variant={variant}
            data-size={size}
            data-loading={loading || undefined}
            disabled={blocked}
            focusableWhenDisabled={blocked && (!!disabledReason || loading)}
            aria-busy={loading || undefined}
            className={cn(buttonVariants({variant, size, className}))}
            {...props}
        >
            {content}
        </ButtonPrimitive>
    );
    if (!blocked || !disabledReason) return button;
    return (
        <Tooltip>
            <TooltipTrigger render={button} />
            <TooltipContent>{disabledReason}</TooltipContent>
        </Tooltip>
    );
}

/** 载入中：把第一个图标换成转圈；没有图标的按钮在文字上叠一个转圈，宽度不变。 */
function ButtonLoading({children}: {children: React.ReactNode}) {
    const items = React.Children.toArray(children);
    const iconAt = items.findIndex(item => React.isValidElement(item) && typeof item.type !== 'string');
    if (iconAt >= 0) return <>{items.map((item, index) => (index === iconAt ? <LoaderCircle key="loading" className="animate-spin" /> : item))}</>;
    return (
        <>
            <span className="invisible contents">{children}</span>
            <LoaderCircle className="absolute animate-spin" />
        </>
    );
}

type IconButtonProps = Omit<ButtonProps, 'size' | 'aria-label' | 'children'> & {
    /** 必填：无障碍名，也是站内提示的文字（≤12 字）。 */
    label: string;
    icon: React.ReactNode;
    /** 跟在提示文字后面，例如 <Kbd>F</Kbd>。 */
    shortcut?: React.ReactNode;
    size?: 'icon' | 'icon-xs' | 'icon-sm' | 'icon-lg';
    tooltipSide?: 'top' | 'bottom' | 'left' | 'right';
    /** 提示要多于一行时（标题、几行事实）。按钮自己带提示，不要再在外面包第二个。 */
    tooltip?: Omit<TooltipContentProps, 'children' | 'side'>;
};
/** 纯图标按钮：总带无障碍名和同字的站内提示。 */
function IconButton({
    label,
    icon,
    shortcut,
    size = 'icon',
    variant = 'ghost',
    tooltipSide,
    tooltip,
    disabled,
    disabledReason: ownReason,
    loading,
    className,
    ...props
}: IconButtonProps) {
    const readOnly = useReadOnlyReason(),
        disabledReason = readOnly ?? ownReason;
    const blocked = !!disabled || !!loading || !!readOnly;
    return (
        <Tooltip>
            <TooltipTrigger
                render={
                    <ButtonPrimitive
                        data-slot="button"
                        data-variant={variant}
                        data-size={size}
                        aria-label={label}
                        disabled={blocked}
                        focusableWhenDisabled={blocked}
                        className={cn(buttonVariants({variant, size}), className)}
                        {...props}
                    />
                }
            >
                {loading ? <LoaderCircle className="animate-spin" /> : icon}
            </TooltipTrigger>
            <TooltipContent side={tooltipSide} {...tooltip}>
                {tooltip ? null : (
                    <>
                        {blocked && disabledReason ? disabledReason : label}
                        {shortcut}
                    </>
                )}
            </TooltipContent>
        </Tooltip>
    );
}

export {Button, IconButton, buttonVariants};
export type {ButtonProps, IconButtonProps};
