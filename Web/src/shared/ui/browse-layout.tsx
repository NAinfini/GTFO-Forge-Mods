// 浏览页的那一套两栏：左边一列分类或目录，右边标题 + 过滤条 + 结果 + 翻页。
// /models、/audio、/community 共用这一个壳：同一条视图栏、同一种目录抬头与分组标题、
// 同一块带含义色微光的结果抬头，各页只给内容。
//
// 它放在 review 下，audio、community 直接 import。分类项一律是 `ListRow`（选中态是琥珀左条），
// 目录分组一律是 `BrowseGroupHead`，多视图页的页签一律放在 `BrowseViewBar`。
import * as React from 'react';
import {cn} from '../lib/utils.ts';
import {ListRow} from './list-row.tsx';
import {ScrollArea} from './scroll-area.tsx';
import {SelectField} from './select.tsx';
import {toneInk, toneSoft, type Tone} from '../visual/tone.ts';
import {Backdrop} from '../visual/pieces.tsx';

/** 把路由的滚动恢复 id 贴到真正滚动的那个元素上——ScrollArea 的视口在组件里面，外面够不着。 */
function useScrollId(scrollId: string | undefined, forwarded: React.Ref<HTMLDivElement> | undefined) {
    return React.useCallback(
        (node: HTMLDivElement | null) => {
            if (node && scrollId) node.setAttribute('data-scroll-restoration-id', scrollId);
            if (typeof forwarded === 'function') forwarded(node);
            else if (forwarded) (forwarded as React.RefObject<HTMLDivElement | null>).current = node;
        },
        [scrollId, forwarded]
    );
}

/** 一个分类：值、名字，以及右端的数量（已经按语言格式化好）。 */
interface BrowseCategoryItem {
    value: string;
    label: string;
    /** 右端的计数或徽标；给了就显示。 */
    count?: React.ReactNode;
    /** 移动端下拉里的分组名。 */
    group?: string;
    /** 行首的含义色图标（shared/visual/kinds.ts 里的那一个）。 */
    icon?: React.ReactNode;
}

/** 两栏外壳。`aside` 省略时只剩一栏——/community 就是这样。 */
function BrowseLayout({name, aside, children, className, ...props}: React.ComponentProps<'div'> & {name: string; aside?: React.ReactNode}) {
    return (
        <div
            data-slot="browse-layout"
            data-browse={name}
            className={cn(
                'grid h-full min-h-0 w-full min-w-0',
                aside ? 'grid-cols-[var(--ui-left-w)_minmax(0,1fr)] max-[760px]:grid-cols-1' : 'grid-cols-1',
                className
            )}
            {...props}
        >
            {aside}
            {children}
        </div>
    );
}

/** 左栏：标题行（外加它自己的按钮）、可选过滤条、滚动的分类或目录、底部的翻页。窄屏默认收起。
 *  宽屏不给折叠：目录本来就窄，右边的详情才是挤的那一侧，折起来省不出可用宽度。 */
function BrowseAside({
    label,
    title,
    actions,
    toolbar,
    footer,
    scrollId,
    viewportRef,
    viewportClassName,
    bodyClassName,
    children,
    className,
    ...props
}: Omit<React.ComponentProps<'aside'>, 'title'> & {
    label: string;
    title?: React.ReactNode;
    /** 标题行右端：只属于这一栏的控件。 */
    actions?: React.ReactNode;
    toolbar?: React.ReactNode;
    footer?: React.ReactNode;
    /** 路由滚动恢复用的名字；换一个名字就是换一段列表，滚动位置跟着换。 */
    scrollId?: string;
    viewportRef?: React.Ref<HTMLDivElement>;
    viewportClassName?: string;
    bodyClassName?: string;
}) {
    const viewport = useScrollId(scrollId, viewportRef);
    return (
        <aside
            data-slot="browse-aside"
            aria-label={label}
            className={cn('flex min-h-0 min-w-0 flex-col border-r border-line bg-panel max-[760px]:hidden', className)}
            {...props}
        >
            {(title != null || actions != null) && (
                <div data-slot="browse-aside-head" className="flex min-h-12 shrink-0 items-center gap-2 border-b border-line px-4 py-2">
                    {/* 目录栏的抬头是一个分组标题（DESIGN「分组与可扫性」）：13px / 600 / --ink 加 2px 琥珀前导条，不用等宽大写小字。 */}
                    {title != null && (
                        <h2 className="m-0 flex min-w-0 flex-1 items-center gap-2 text-ui font-semibold text-fg-1 before:h-3.5 before:w-0.5 before:shrink-0 before:rounded-key before:bg-accent">
                            <span className="min-w-0 truncate">{title}</span>
                        </h2>
                    )}
                    {actions}
                </div>
            )}
            {toolbar != null && (
                <div data-slot="browse-aside-toolbar" className="shrink-0 px-3 pt-3 pb-2">
                    {toolbar}
                </div>
            )}
            <ScrollArea
                key={scrollId}
                className={cn('min-h-0 flex-1', bodyClassName)}
                viewportRef={viewport}
                viewportClassName={cn('px-3 pb-4', viewportClassName)}
            >
                {children}
            </ScrollArea>
            {footer != null && (
                <div data-slot="browse-aside-foot" className="shrink-0 border-t border-line px-2 py-2">
                    {footer}
                </div>
            )}
        </aside>
    );
}

/** 分类列表本身。每项是一行 `ListRow`，选中的那一行带 §7 的左条；数量为 0 的分类变淡但仍可点。 */
function BrowseCategories({
    label,
    items,
    value,
    onChange,
    className,
    ...props
}: Omit<React.ComponentProps<'nav'>, 'onChange'> & {
    label: string;
    items: readonly BrowseCategoryItem[];
    value: string;
    onChange: (value: string) => void;
}) {
    return (
        <nav data-slot="browse-categories" aria-label={label} className={cn('flex min-w-0 flex-col gap-px', className)} {...props}>
            {items.map(item => (
                <ListRow
                    key={item.value}
                    data-category={item.value}
                    selected={item.value === value}
                    title={item.label}
                    icon={item.icon}
                    data-empty={item.count === '0' || item.count === 0 || undefined}
                    className="data-empty:text-fg-3"
                    trailing={
                        item.count != null ? (
                            <span className="font-mono text-label text-fg-3 tabular-nums group-aria-selected/list-row:text-accent-soft-ink">{item.count}</span>
                        ) : undefined
                    }
                    onClick={() => onChange(item.value)}
                />
            ))}
        </nav>
    );
}

/** 目录里的一组的标题：含义色图标、组名（13px / 600）和数量。长目录滚动时贴在顶上，读者总知道自己在哪一组。 */
function BrowseGroupHead({
    icon,
    label,
    count,
    sticky = false,
    className,
    ...props
}: Omit<React.ComponentProps<'h3'>, 'children'> & {icon?: React.ReactNode; label: React.ReactNode; count?: React.ReactNode; sticky?: boolean}) {
    return (
        <h3
            data-slot="browse-group-head"
            className={cn(
                'm-0 flex min-h-9 min-w-0 items-center gap-2 text-ui font-semibold text-fg-1',
                sticky && 'sticky top-0 z-(--ui-z-sticky) border-b border-line bg-panel',
                className
            )}
            {...props}
        >
            {icon}
            <span className="min-w-0 flex-1 truncate">{label}</span>
            {count != null && <span className="shrink-0 font-mono text-label font-normal text-fg-3 tabular-nums">{count}</span>}
        </h3>
    );
}

/** 窄屏上顶替左栏的下拉。分组来自每项的 `group`。 */
function BrowseCategorySelect({
    id,
    label,
    items,
    value,
    onChange,
    className
}: {
    id: string;
    label: string;
    items: readonly BrowseCategoryItem[];
    value: string;
    onChange: (value: string) => void;
    className?: string;
}) {
    return (
        <SelectField
            searchable
            id={id}
            label={label}
            value={value}
            onValueChange={onChange}
            className={cn('w-full', className)}
            items={items.map(item => ({
                value: item.value,
                label: item.label,
                icon: item.icon,
                group: item.group,
                hint: item.count != null ? <span className="text-ui-sm text-fg-3 tabular-nums">{item.count}</span> : undefined
            }))}
        />
    );
}

/** 右栏：标题行（标题 + 计数 + 说明）、过滤条、滚动的结果区、底部翻页。 */
function BrowseMain({
    icon,
    tone,
    eyebrow,
    stats,
    title,
    titleId,
    count,
    hint,
    toolbar,
    footer,
    bodyRef,
    bodyLabel,
    bodyClassName,
    scrollId,
    children,
    className,
    ...props
}: Omit<React.ComponentProps<'section'>, 'title'> & {
    /** 标题前的含义色图标方块（通常是 lg 的 IconTile）。 */
    icon?: React.ReactNode;
    /** 这一页内容的含义色：数量徽章用它的微染底，抬头底下垫一层同色微光。 */
    tone?: Tone;
    /** 标题上面一行小字或徽章，例如分类所属的组。 */
    eyebrow?: React.ReactNode;
    /** 标题下一排关键数（真实数量）。 */
    stats?: React.ReactNode;
    title?: React.ReactNode;
    titleId?: string;
    /** 结果数量之类的即时状态，放在标题右边。 */
    count?: React.ReactNode;
    hint?: React.ReactNode;
    toolbar?: React.ReactNode;
    footer?: React.ReactNode;
    /** 滚动容器本身——虚拟列表和滚动恢复要拿到它。 */
    bodyRef?: React.Ref<HTMLDivElement>;
    /** 给了就让结果区自己可聚焦：键盘读者要能用方向键滚这一块。 */
    bodyLabel?: string;
    /** 路由滚动恢复用的名字，贴在结果区上。 */
    scrollId?: string;
    bodyClassName?: string;
}) {
    return (
        <section data-slot="browse-main" className={cn('flex min-h-0 min-w-0 flex-col', className)} {...props}>
            {/* 抬头和过滤条是同一块面板，底下压一条线：线以下是结果，线以上是「你在看什么」。 */}
            {(title != null || count != null || hint != null || toolbar != null) && (
                <div
                    data-slot="browse-main-head"
                    className={cn(
                        'relative isolate shrink-0 overflow-hidden border-b border-line px-6 pb-3 max-[1050px]:px-4 max-[760px]:px-3 max-[760px]:pt-3',
                        title != null ? 'pt-5' : 'pt-4'
                    )}
                >
                    {tone && title != null && <Backdrop tone={tone} className="-z-10" />}
                    {(title != null || count != null) && (
                        <div className="flex min-w-0 items-center gap-x-3 gap-y-1">
                            {title != null && icon}
                            <div className="grid min-w-0 flex-1 gap-1">
                                {title != null && eyebrow != null && <div className="flex min-w-0 flex-wrap items-center gap-1.5">{eyebrow}</div>}
                                <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                                    {title != null && (
                                        <h2 id={titleId} className="text-title tracking-[-.02em] [overflow-wrap:anywhere]">
                                            {title}
                                        </h2>
                                    )}
                                    {count != null && (
                                        <span
                                            role="status"
                                            className={cn(
                                                'rounded-key px-1.5 py-0.5 font-mono text-eyebrow tabular-nums',
                                                tone ? cn(toneSoft[tone], toneInk[tone]) : 'border border-line text-fg-3'
                                            )}
                                        >
                                            {count}
                                        </span>
                                    )}
                                </div>
                            </div>
                        </div>
                    )}
                    {hint != null && <p className="mt-1.5 max-w-[68ch] text-ui-sm text-fg-3 max-[760px]:hidden">{hint}</p>}
                    {stats != null && (
                        <div data-slot="browse-main-stats" className={cn(title != null && 'mt-3')}>
                            {stats}
                        </div>
                    )}
                    {toolbar != null && (
                        <div data-slot="browse-main-toolbar" className="mt-3 flex flex-wrap items-center gap-2">
                            {toolbar}
                        </div>
                    )}
                </div>
            )}
            <div
                key={scrollId}
                ref={bodyRef}
                data-scroll-restoration-id={scrollId}
                data-slot="browse-results"
                role={bodyLabel ? 'region' : undefined}
                tabIndex={bodyLabel ? 0 : undefined}
                aria-label={bodyLabel}
                className={cn(
                    'min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-gutter:stable] outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-accent',
                    bodyClassName
                )}
            >
                {children}
            </div>
            {footer != null && (
                <div data-slot="browse-main-foot" className="shrink-0 px-6 max-[1050px]:px-4 max-[760px]:px-3">
                    {footer}
                </div>
            )}
        </section>
    );
}

export {BrowseLayout, BrowseAside, BrowseCategories, BrowseCategorySelect, BrowseGroupHead, BrowseMain};
export type {BrowseCategoryItem};
