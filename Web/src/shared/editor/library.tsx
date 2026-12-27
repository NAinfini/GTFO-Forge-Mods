import * as React from 'react';
import {PanelLeftClose} from 'lucide-react';
import {t} from '../i18n/i18n.ts';
import {cn} from '../lib/utils.ts';
import {IconButton} from '../ui/button.tsx';
import {useScrollMemory} from './scroll-memory.ts';

// 模式栏与左侧栏（规范 §3.3.1）。模式栏 56px 宽，每项是图标加两个字，紧贴它切换的那一栏：
//   左侧栏的页签栏在最左，只切左侧栏这一页；检查器的模式栏在最右，只切检查器（和中央区）的内容。
// 某一侧只有一页时那一侧不画模式栏。当前项：图标底是工坊含义色的淡底，外缘一道 2px 琥珀线（全站「选中」的写法）。

/** 模式图标上的角标：这一模式里有几条要看的东西。`kind` 决定读屏念法，`tone` 只管颜色。 */
export interface LibraryBadge {
    count: number;
    kind: 'problems' | 'edits' | 'missing' | 'items';
    tone: 'danger' | 'warn' | 'neutral';
}

export interface LibraryPage<C> {
    id: string;
    /** 页名，读者的话（左侧栏抬头）。 */
    label: string;
    icon: React.ReactNode;
    /** 左侧栏里这一页的内容；不给时这一页只是图标栏上的一项，点它收起左侧栏，画布占满（例如地图工坊的结构图）。 */
    render?: (context: C) => React.ReactNode;
    /** 左侧栏抬头右边的按钮（例如「＋」）。 */
    actions?: (context: C) => React.ReactNode;
    badge?: (context: C) => LibraryBadge | null;
    /** 模式栏图标下的两个字；不给就用 label。 */
    railLabel?: string;
}

/** 检查器的模式：切换检查器（和中央区）显示什么，模式栏在最右。 */
export type EditorMode<C> = Omit<LibraryPage<C>, 'render' | 'actions'>;

export interface ModePage {
    id: string;
    label: string;
    icon: React.ReactNode;
    badge?: LibraryBadge | null;
    railLabel?: string;
}

const badgeTone = {danger: 'bg-danger text-danger-contrast', warn: 'bg-warn text-accent-contrast', neutral: 'bg-line-strong text-fg-1'} as const;

function badgeLabel(page: ModePage): string {
    return page.badge ? page.label + ' · ' + t(`editorShell.railBadge.${page.badge.kind}`, {count: page.badge.count}) : page.label;
}

/** 模式栏：一列带字的图标，上下方向键在模式间移动，整列只占一个 Tab 停靠点。side 是它在哪一边（分隔线和琥珀线跟着换边）。 */
export function ModeBar({
    pages,
    active,
    onSelect,
    side,
    className
}: {
    pages: readonly ModePage[];
    active: string | null;
    onSelect: (id: string) => void;
    side: 'left' | 'right';
    className?: string;
}) {
    const buttons = React.useRef<(HTMLButtonElement | null)[]>([]);
    const focusable = Math.max(
        0,
        pages.findIndex(page => page.id === active)
    );
    const onKeyDown = (event: React.KeyboardEvent) => {
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
        const at = buttons.current.findIndex(button => button === document.activeElement);
        if (at < 0) return;
        event.preventDefault();
        buttons.current[(at + (event.key === 'ArrowDown' ? 1 : -1) + pages.length) % pages.length]?.focus();
    };
    return (
        <nav
            data-slot="editor-mode-bar"
            data-side={side}
            aria-label={t(side === 'left' ? 'editorShell.panels' : 'editorShell.modes')}
            onKeyDown={onKeyDown}
            className={cn(
                'group/bar flex w-rail shrink-0 flex-col items-stretch gap-0.5 overflow-y-auto border-line bg-chrome py-1.5 [scrollbar-width:none]',
                side === 'left' ? 'border-r' : 'border-l',
                className
            )}
        >
            {pages.map((page, index) => (
                <button
                    key={page.id}
                    type="button"
                    data-rail-page={page.id}
                    aria-pressed={page.id === active}
                    aria-label={badgeLabel(page)}
                    ref={button => {
                        buttons.current[index] = button;
                    }}
                    tabIndex={index === focusable ? 0 : -1}
                    onClick={() => onSelect(page.id)}
                    className="group/mode relative flex h-12 shrink-0 flex-col items-center justify-center gap-0.5 text-eyebrow text-fg-3 outline-none hover:text-fg-1 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-solid focus-visible:outline-focus aria-pressed:text-fg-1
                before:absolute before:inset-y-1.5 before:w-0.5 group-data-[side=left]/bar:before:left-0 group-data-[side=right]/bar:before:right-0 before:bg-accent before:opacity-0 aria-pressed:before:opacity-100"
                >
                    <span
                        aria-hidden
                        className="flex size-7 items-center justify-center rounded-control group-hover/mode:bg-hover group-aria-pressed/mode:bg-hue-current-soft group-aria-pressed/mode:text-hue-current [&_svg]:size-[18px]"
                    >
                        {page.icon}
                    </span>
                    <span aria-hidden className="max-w-full truncate px-0.5 leading-none">
                        {page.railLabel ?? page.label}
                    </span>
                    {page.badge && (
                        <span
                            aria-hidden
                            data-slot="rail-badge"
                            data-tone={page.badge.tone}
                            className={cn(
                                'pointer-events-none absolute top-0.5 right-1.5 flex h-4 min-w-4 items-center justify-center rounded-control px-1 font-mono text-[10px] leading-none font-semibold',
                                badgeTone[page.badge.tone]
                            )}
                        >
                            {page.badge.count > 99 ? '99+' : page.badge.count}
                        </span>
                    )}
                </button>
            ))}
        </nav>
    );
}

/** 左侧栏：抬头只有模式名、可选的动作（＋）和收起；内容只在这里滚。`scrollKey` 让每个模式记住自己的滚动位置。 */
export function LibraryPanel({
    label,
    showLabel = true,
    actions,
    onClose,
    search,
    scrollKey = '',
    children,
    className
}: {
    label: string;
    showLabel?: boolean;
    actions?: React.ReactNode;
    onClose?: () => void;
    search?: React.ReactNode;
    scrollKey?: string;
    children: React.ReactNode;
    className?: string;
}) {
    const body = useScrollMemory<HTMLDivElement>(scrollKey);
    return (
        <section data-slot="editor-library" aria-label={label} className={cn('flex h-full min-h-0 w-full min-w-0 flex-col bg-panel', className)}>
            {(showLabel || actions != null || onClose) && (
                <header className="flex h-9 shrink-0 items-center justify-end gap-1 border-b border-line pr-1.5 pl-3">
                    {showLabel && <h2 className="m-0 min-w-0 flex-1 truncate text-ui font-semibold text-fg-1">{label}</h2>}
                    {actions}
                    {onClose && (
                        <IconButton
                            size="icon-sm"
                            label={t('editorShell.collapseLeft')}
                            shortcut={<kbd className="ml-1.5 font-mono text-fg-3">[</kbd>}
                            icon={<PanelLeftClose />}
                            onClick={onClose}
                        />
                    )}
                </header>
            )}
            {search != null && (
                <div data-slot="editor-library-search" className="shrink-0 border-b border-line p-2">
                    {search}
                </div>
            )}
            <div ref={body.ref} onScroll={body.onScroll} data-slot="editor-library-body" className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                {children}
            </div>
        </section>
    );
}
