import * as React from 'react';
import {cn} from '../lib/utils.ts';
import {ScrollArea} from './scroll-area.tsx';

// The site's navigation column (FORGE-FRAMEWORK §3.6): --ui-sidebar-w wide, --ui-sidebar-w-collapsed when it is folded away.
// Folded (the default, 56px), an item is its icon over a short name of at most three characters in 12px, 48px tall,
// the same way the editor's mode bar writes its modes: readable without hovering. The current page is `aria-current="page"` and gets the amber bar a
// selected row gets everywhere else (§7) — amber means "here", in this column and in the header.
//
// A group heading is a small 12px caption in the readable secondary ink (DESIGN「分组与可扫性」: no
// mono-uppercase captions, no --fg-4 text) with an etched rule running out to the column's edge. Whether the column is folded travels by context: the
// items are the caller's to arrange, and a tooltip leaves the column's DOM through a portal, so no
// CSS selector could reach it from there.

const SidebarCollapsed = React.createContext(false);

type SidebarProps = Omit<React.ComponentProps<'nav'>, 'title'> & {
    /** Accessible name of the navigation, e.g. "站点导航". */
    label: string;
    collapsed?: boolean;
    /** Above the groups: the site mark and the fold control. */
    header?: React.ReactNode;
    /** The header's height, so its bottom rule lines up with the bar beside it (the site header's by default). */
    headerClassName?: string;
    /** Below the groups: settings, documentation, the account. */
    footer?: React.ReactNode;
};

// Folding animates the column's width, but the content is laid out at the target width at once and the
// column only clips it: unfolding reveals rows already at full width instead of squeezing their words
// through every width in between, and folding drops the words before the column narrows.
function Sidebar({label, collapsed = false, header, headerClassName, footer, children, className, ...props}: SidebarProps) {
    return (
        <SidebarCollapsed.Provider value={collapsed}>
            <nav
                data-slot="sidebar"
                data-collapsed={collapsed}
                aria-label={label}
                className={cn(
                    'flex h-full shrink-0 overflow-hidden border-r border-line bg-chrome transition-[width] duration-(--ui-dur-panel) ease-standard',
                    collapsed ? 'w-sidebar-collapsed' : 'w-sidebar',
                    className
                )}
                {...props}
            >
                <div
                    data-slot="sidebar-body"
                    className={cn('flex h-full min-h-0 max-w-[calc(100vw-3rem)] shrink-0 flex-col', collapsed ? 'w-sidebar-collapsed' : 'w-sidebar')}
                >
                    {header != null && (
                        <div
                            data-slot="sidebar-header"
                            className={cn('flex shrink-0 items-center gap-2 border-b border-line px-3', headerClassName ?? 'h-site-header')}
                        >
                            {header}
                        </div>
                    )}
                    <ScrollArea className="min-h-0 flex-1" viewportClassName="px-2 py-2">
                        <div data-slot="sidebar-groups" className="flex min-w-0 flex-col gap-2">
                            {children}
                        </div>
                    </ScrollArea>
                    {footer != null && (
                        <div data-slot="sidebar-footer" className="flex shrink-0 flex-col gap-px border-t border-line p-2">
                            {footer}
                        </div>
                    )}
                </div>
            </nav>
        </SidebarCollapsed.Provider>
    );
}

type SidebarGroupProps = {
    /** Heading of the group ("创作", "浏览"). Folded, it stays for screen readers only. */
    label?: React.ReactNode;
    /** A small control at the right end of the heading, e.g. the fold control when the column has no header. Shown only unfolded. */
    action?: React.ReactNode;
    children?: React.ReactNode;
    className?: string;
};

function SidebarGroup({label, action, children, className}: SidebarGroupProps) {
    const collapsed = React.useContext(SidebarCollapsed);
    return (
        <div data-slot="sidebar-group" className={cn('flex min-w-0 flex-col gap-px', className)}>
            {label != null &&
                (collapsed ? (
                    // Folded there is no room for the caption, so the rule alone divides the groups and the
                    // words stay for screen readers.
                    <>
                        <span data-slot="sidebar-group-label" className="sr-only">
                            {label}
                        </span>
                        <span aria-hidden="true" className="mx-2 my-2 h-px bg-etch" />
                    </>
                ) : (
                    <div data-slot="sidebar-group-label" className="flex min-w-0 items-center gap-2 px-2 pt-3 pb-1.5 first:pt-1">
                        <span className="truncate text-label font-medium text-fg-3">{label}</span>
                        <span aria-hidden="true" className="h-px min-w-3 flex-1 bg-etch" />
                        {action != null && <span className="-my-1 -mr-1 flex shrink-0">{action}</span>}
                    </div>
                ))}
            {children}
        </div>
    );
}

type SidebarItemProps = Omit<React.ComponentProps<'a'>, 'children'> & {
    icon: React.ReactNode;
    /** The words the reader sees. */
    label: string;
    /** The name under the icon while the column is folded (地图、模型库…); the full label stays for screen readers. */
    short: string;
    /** Marks the page that is on screen. */
    current?: boolean;
    /** Count or status at the right end; it has no room while the column is folded. */
    trailing?: React.ReactNode;
    /** Replaces the <a> with the caller's element, e.g. a router Link. */
    render?: React.ReactElement;
};

function SidebarItem({icon, label, short, current = false, trailing, render, className, ...props}: SidebarItemProps) {
    const collapsed = React.useContext(SidebarCollapsed);
    const classes = cn(
        collapsed
            ? 'relative flex h-12 min-w-0 flex-col items-center justify-center gap-0.5 rounded-control px-0.5 text-eyebrow text-fg-2 outline-none transition-colors duration-(--ui-dur-fast) ease-standard'
            : 'relative flex h-sidebar-row min-w-0 items-center gap-3 rounded-control pr-2.5 pl-3 text-left text-ui text-fg-2 outline-none transition-colors duration-(--ui-dur-fast) ease-standard',
        'hover:bg-hover hover:text-fg-1 focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-1 focus-visible:outline-accent',
        'aria-[current=page]:bg-accent-soft aria-[current=page]:text-accent-soft-ink',
        // The bar is a lit strip on the panel's edge, not a drawn rule: square, and it throws a little
        // amber onto the surface around it, the way the lamp on a facility door does.
        'before:pointer-events-none before:absolute before:inset-y-1 before:-left-px before:w-0.5 before:bg-accent before:opacity-0 before:shadow-[0_0_10px_var(--ui-accent)] aria-[current=page]:before:opacity-100',
        "[&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className
    );
    const content = (
        <>
            <span
                data-slot="sidebar-item-icon"
                aria-hidden="true"
                className="flex size-[18px] shrink-0 items-center justify-center text-fg-3 [&_svg]:size-[18px] transition-colors duration-(--ui-dur-fast) group-hover/sidebar-item:text-fg-2"
            >
                {icon}
            </span>
            <span data-slot="sidebar-item-label" className={cn('min-w-0 flex-1 truncate', collapsed && 'sr-only')}>
                {label}
            </span>
            {collapsed && (
                <span data-slot="sidebar-item-short" aria-hidden="true" className="max-w-full truncate leading-none">
                    {short}
                </span>
            )}
            {trailing != null && !collapsed && (
                <span data-slot="sidebar-item-trailing" className="shrink-0 font-mono text-label text-fg-3 tabular-nums">
                    {trailing}
                </span>
            )}
        </>
    );
    const shared = {'data-slot': 'sidebar-item', 'aria-current': current ? ('page' as const) : undefined};
    const row = render ? (
        React.cloneElement(
            render as React.ReactElement<Record<string, unknown>>,
            {...shared, className: cn('group/sidebar-item', classes, (render.props as {className?: string}).className), ...props},
            content
        )
    ) : (
        <a {...shared} className={cn('group/sidebar-item', classes)} {...props}>
            {content}
        </a>
    );
    return row;
}

export {Sidebar, SidebarGroup, SidebarItem};
