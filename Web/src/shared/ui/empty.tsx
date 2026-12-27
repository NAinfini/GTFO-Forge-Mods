import * as React from 'react';
import {cva, type VariantProps} from 'class-variance-authority';
import {cn} from '../lib/utils.ts';

// 全站唯一的空状态（FORGE-FRAMEWORK §3.6）：一句话、一个按钮、一个可选的插图位。每段读者看到的字都由调用方给。
// 插图位放一枚 lucide 图标，或 shared/visual/empty-state 的 EmptyArt 线稿（data-art，按自己的尺寸画）。
// `description` 只留给为什么不能继续这类原因；「下一步怎么做」写成按钮，不写成第二段说明。
// 读取失败不是空状态：整块读不出来用 StatusPage（size="area"），一节里的失败用 InlineNotice。
// 三种尺寸，跟着空掉的那块走：
//   stage   — 整块画布上什么都没有；最大，在视口里居中。
//   default — 一块面板或页面的一节是空的；一张有底、带轻阴影的卡片保住这一块的形状，放在画布或网格上也读得清。
//   inline  — 面板里的一个列表是空的；安静的一行，不把行挤开。

const emptyVariants = cva('flex w-full min-w-0 flex-col items-center justify-center text-center', {
    variants: {
        variant: {
            stage: 'h-full gap-3 p-8',
            default:
                'gap-2 rounded-overlay border border-line bg-[color-mix(in_oklab,var(--ui-bg-raised)_86%,transparent)] px-6 py-10 shadow-e1 backdrop-blur-sm',
            inline: 'gap-1 px-3 py-6'
        }
    },
    defaultVariants: {variant: 'default'}
});

type EmptyProps = VariantProps<typeof emptyVariants> & {
    /** 插图位：一枚 lucide 图标，或一幅 EmptyArt 线稿。 */
    icon?: React.ReactNode;
    /** 那一句话：这里现在是什么样子。 */
    title: React.ReactNode;
    /** 只用于原因（读取失败的错误、为什么不能继续）。 */
    description?: React.ReactNode;
    /** 下一步的那个按钮。 */
    actions?: React.ReactNode;
    className?: string;
};

function Empty({icon, title, description, actions, variant = 'default', className}: EmptyProps) {
    const stage = variant === 'stage';
    return (
        <div data-slot="empty" data-variant={variant} className={cn(emptyVariants({variant}), className)}>
            {icon && (
                <div
                    data-slot="empty-icon"
                    className={cn(
                        'mb-1 flex items-center justify-center text-fg-4',
                        stage ? "[&>svg:not([data-art]):not([class*='size-'])]:size-8" : "[&>svg:not([data-art]):not([class*='size-'])]:size-5",
                        'has-[>svg:not([data-art])]:size-8',
                        stage && 'has-[>svg:not([data-art])]:size-12'
                    )}
                >
                    {icon}
                </div>
            )}
            <div data-slot="empty-title" className={cn(stage ? 'text-title text-fg-2' : variant === 'inline' ? 'text-ui text-fg-3' : 'text-section text-fg-2')}>
                {title}
            </div>
            {description && (
                <p data-slot="empty-description" className={cn('m-0 max-w-sm text-fg-3', stage ? 'text-doc' : 'text-ui-sm')}>
                    {description}
                </p>
            )}
            {actions && (
                <div data-slot="empty-actions" className="mt-2 flex flex-wrap items-center justify-center gap-2">
                    {actions}
                </div>
            )}
        </div>
    );
}

export {Empty};
