import * as React from 'react';
import {ChevronDown, ChevronUp, LoaderCircle} from 'lucide-react';
import type {PanelImperativeHandle} from 'react-resizable-panels';
import {t} from '../i18n/i18n.ts';
import {cn} from '../lib/utils.ts';
import {IconButton} from '../ui/button.tsx';
import {Lamp, type StatusTone} from '../ui/status-badge.tsx';
import {ResizableHandle, ResizablePanel, ResizablePanelGroup} from '../ui/resizable.tsx';

// 底部栏（规范 §3.3.1）：全站只有这一条，只占视口那一列，也是编辑器的状态栏。一条 28px 的底栏：左边是页签，第一页永远是
// 「问题」（带灯和数），后面是工坊自己的表格页（地图的波次表、刷怪表……）；右边是等宽读数和开合键。点页签就在底栏上方
// 向上展开，盖住的是视口下部，不是浮层。高度可拖（160 到编辑区的一半），展开、高度、当前页都记在这台浏览器里（`forge.editor.<工坊>.dock.*`）。
// 有「必须修改」的问题时只亮灯，不自动展开。视口始终是同一个元素，底部栏开合不重建它。

interface EditorBottomPanelTab {
    id: string;
    label: string;
    icon?: React.ReactNode;
    /** 页签后的数字，例如几条波次。 */
    count?: number;
    render: () => React.ReactNode;
}

/** 工坊给底部栏的表格页。`tab` / `open` 给了就由工坊自己的状态管（地图把一条波次带到眼前时会打开它）。 */
export interface EditorBottomPanel {
    /** 这组页的名字（读屏用）。 */
    title: string;
    tabs: readonly EditorBottomPanelTab[];
    tab?: string;
    onTabChange?: (id: string) => void;
    open?: boolean;
    onOpenChange?: (open: boolean) => void;
    /** 当前页是工坊页时，标签条右端的图标按钮（「＋ 加一波」）。 */
    actions?: React.ReactNode;
    /** 作者还没拖过高度时展开的高度（像素）；不给是 240。仍受「最多编辑区一半」限制。 */
    height?: number;
}

export const PROBLEMS_TAB = 'problems';
const STRIP = 28,
    MIN_OPEN = 160,
    SHORT_HEIGHT = 132,
    MIN_STAGE = 120,
    DEFAULT_HEIGHT = 240;
/** 窗口低于这个高度（如 1366x768 的 200% 缩放）时底部栏一进来是收起的，视口先留给画面；玩家这次点开就照常展开。 */
const SHORT_WINDOW = 480;
const key = (kind: string, name: string) => `forge.editor.${kind}.dock.${name}`;
function read(name: string, fallback: string): string {
    try {
        return localStorage.getItem(name) ?? fallback;
    } catch {
        return fallback;
    }
}
function write(name: string, value: string): void {
    try {
        localStorage.setItem(name, value);
    } catch {
        /* 存不下就只记这一次 */
    }
}

/** 外壳持有的底部栏状态：哪一页、开没开。`show` 把某一页带到眼前（检查、定位用）。 */
export function useDock(kind: string, panel: EditorBottomPanel | null) {
    const [own, setOwn] = React.useState(() => ({
        open: read(key(kind, 'open'), '0') === '1' && innerHeight >= SHORT_WINDOW,
        tab: read(key(kind, 'tab'), PROBLEMS_TAB)
    }));
    const panelTab = panel?.tab ?? panel?.tabs[0]?.id;
    const panelIds = panel?.tabs.map(tab => tab.id) ?? [];
    const onPanel = panelIds.includes(own.tab);
    // 工坊自己打开了它的页（例如把一条波次带到眼前）：底部栏跟过去。
    const previousOpen = React.useRef(panel?.open);
    React.useEffect(() => {
        if (panel?.open && !previousOpen.current && panelTab) setOwn(current => ({open: true, tab: panelTab}));
        previousOpen.current = panel?.open;
    }, [panel?.open, panelTab]);
    const tab = onPanel ? (panel?.tab && panelIds.includes(panel.tab) ? panel.tab : own.tab) : PROBLEMS_TAB;
    const open = onPanel && panel?.open !== undefined ? panel.open : own.open;
    const set = React.useCallback(
        (next: {open: boolean; tab: string}) => {
            setOwn(next);
            write(key(kind, 'open'), next.open ? '1' : '0');
            write(key(kind, 'tab'), next.tab);
            if (panel && panel.tabs.some(entry => entry.id === next.tab)) {
                panel.onTabChange?.(next.tab);
                panel.onOpenChange?.(next.open);
            } else panel?.onOpenChange?.(false);
        },
        [kind, panel]
    );
    return {
        tab,
        open,
        show: (id: string) => set({open: true, tab: id}),
        setOpen: (next: boolean) => set({open: next, tab}),
        toggle: (id: string) => set({open: !(open && tab === id), tab: id})
    };
}
export type DockState = ReturnType<typeof useDock>;

export interface DockProblems {
    count: number;
    tone: StatusTone;
    pending: boolean;
    render: () => React.ReactNode;
}

/** 视口加底部栏。`children` 是视口；`lead` 排在页签前（「收起导航」），`readouts` 是右端的等宽读数。 */
export function EditorDock({
    kind,
    dock: state,
    suspended,
    problems,
    panel,
    lead,
    readouts,
    children
}: {
    kind: string;
    dock: DockState;
    suspended?: boolean;
    problems: DockProblems;
    panel: EditorBottomPanel | null;
    lead?: React.ReactNode;
    readouts?: React.ReactNode;
    children: React.ReactNode;
}) {
    const dock = suspended ? {...state, open: false} : state;
    const handle = React.useRef<PanelImperativeHandle | null>(null);
    const group = React.useRef<HTMLDivElement>(null);
    // 「没有发现问题」只有一句话：不按表格的高度展开。
    const short = dock.tab === PROBLEMS_TAB && !problems.pending && problems.count === 0;
    const height = () => {
        if (short) return SHORT_HEIGHT;
        const stored = Number(read(key(kind, 'height'), ''));
        return Number.isFinite(stored) && stored >= MIN_OPEN ? stored : (panel?.height ?? DEFAULT_HEIGHT);
    };
    const settled = React.useRef(false);
    // 刚点开时面板还停在收起高度，库会先按旧尺寸回报一次；在它真正展开前，这类回报不算「用户拖到收起」。
    const openRef = React.useRef(dock.open),
        expanding = React.useRef(false);
    if (dock.open && !openRef.current) expanding.current = true;
    openRef.current = dock.open;
    React.useEffect(() => {
        const frame = requestAnimationFrame(() => {
            const current = handle.current;
            if (!current) return;
            try {
                if (dock.open && (current.isCollapsed() || Math.abs(current.getSize().inPixels - height()) > 1)) current.resize(height());
                else if (!dock.open && !current.isCollapsed()) current.collapse();
            } catch {
                /* 面板还没登记：挂上时按 defaultSize 摆 */
            }
            settled.current = true;
        });
        return () => cancelAnimationFrame(frame);
    }, [dock.open, short]); // eslint-disable-line react-hooks/exhaustive-deps
    const tabs = [{id: PROBLEMS_TAB, label: t('editorShell.problems'), count: problems.count, render: problems.render}, ...(panel?.tabs ?? [])];
    const current = tabs.find(entry => entry.id === dock.tab) ?? tabs[0]!;
    const maxHeight = () => Math.max(MIN_OPEN, (group.current?.getBoundingClientRect().height ?? 600) / 2);
    // 编辑区矮到放不下视口 120 加底部栏 160 时，两边的下限都退到一半：点开的底部栏仍看得见，不会被挤成一条线又自己记成收起。
    const [room, setRoom] = React.useState(600);
    React.useLayoutEffect(() => {
        const element = group.current;
        if (!element) return;
        const observer = new ResizeObserver(() => setRoom(element.getBoundingClientRect().height));
        observer.observe(element);
        return () => observer.disconnect();
    }, []);
    const openMin = Math.floor(Math.min(short ? SHORT_HEIGHT : MIN_OPEN, room / 2)),
        stageMin = Math.floor(Math.min(MIN_STAGE, room / 2));
    const panelId = React.useId();
    // 一条底栏：左边是页签（问题在第一个，带灯和数），右边是读数与开合键。展开的页在底栏上方长出来，底栏一直贴在最下面。
    return (
        <div className="flex size-full min-h-0 flex-col">
            <div ref={group} className="min-h-0 flex-1">
                <ResizablePanelGroup orientation="vertical" data-slot="editor-stage" className="size-full">
                    <ResizablePanel id="stage" minSize={stageMin}>
                        {children}
                    </ResizablePanel>
                    <ResizableHandle disabled={!dock.open} aria-label={t('editorShell.dock')} className={cn(!dock.open && 'invisible')} />
                    <ResizablePanel
                        id="dock"
                        panelRef={handle}
                        collapsible
                        collapsedSize={0}
                        minSize={openMin}
                        maxSize="50%"
                        defaultSize={dock.open ? height() : 0}
                        groupResizeBehavior="preserve-pixel-size"
                        className="overflow-hidden"
                        onResize={size => {
                            if (!settled.current) return;
                            if (size.inPixels >= openMin) {
                                if (expanding.current || !openRef.current) {
                                    expanding.current = false;
                                    return;
                                }
                                if (!short) write(key(kind, 'height'), String(Math.round(Math.min(size.inPixels, maxHeight()))));
                            } else if (size.inPixels <= 2 && openRef.current && !expanding.current) dock.setOpen(false);
                        }}
                    >
                        <section
                            id={panelId}
                            data-slot="editor-dock"
                            data-open={dock.open}
                            aria-label={t('editorShell.dock')}
                            className="flex h-full min-h-0 flex-col border-t border-line bg-panel"
                        >
                            {dock.open && current.id !== PROBLEMS_TAB && panel?.actions != null && (
                                <div
                                    data-slot="editor-bottom-panel-actions"
                                    className="flex shrink-0 items-center justify-end gap-1 border-b border-line px-1 py-0.5"
                                >
                                    {panel.actions}
                                </div>
                            )}
                            <div
                                role="tabpanel"
                                data-dock-page={current.id}
                                inert={!dock.open}
                                className={cn('relative min-h-0 flex-1 overflow-auto overscroll-contain', !dock.open && 'invisible')}
                            >
                                {current.render()}
                            </div>
                        </section>
                    </ResizablePanel>
                </ResizablePanelGroup>
            </div>
            <div
                data-slot="editor-bottombar"
                className={cn('@container/dock flex shrink-0 items-stretch gap-2 border-t border-line bg-chrome pr-1', suspended && 'hidden')}
                style={{height: STRIP}}
            >
                {lead}
                <div role="tablist" aria-label={t('editorShell.dock')} className="flex min-w-0 items-stretch overflow-x-auto [scrollbar-width:none]">
                    {tabs.map(entry => {
                        const selected = entry.id === current.id && dock.open;
                        const pending = entry.id === PROBLEMS_TAB && problems.pending;
                        return (
                            <button
                                key={entry.id}
                                type="button"
                                role="tab"
                                aria-selected={selected}
                                aria-controls={panelId}
                                data-dock-tab={entry.id}
                                aria-busy={pending || undefined}
                                onClick={() => dock.toggle(entry.id)}
                                className={cn(
                                    'relative flex shrink-0 items-center gap-1.5 px-3 @max-[640px]/dock:px-2 @max-[480px]/dock:gap-1 text-ui-sm text-fg-3 outline-none hover:text-fg-1 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-solid focus-visible:outline-focus',
                                    'after:absolute after:inset-x-2 after:top-0 after:h-0.5 after:bg-accent after:opacity-0 aria-selected:text-fg-1 aria-selected:after:opacity-100'
                                )}
                            >
                                {pending ? (
                                    <LoaderCircle aria-hidden className="size-3.5 animate-spin motion-reduce:animate-none" />
                                ) : entry.id === PROBLEMS_TAB ? (
                                    <Lamp tone={problems.tone} />
                                ) : 'icon' in entry && entry.icon ? (
                                    <span aria-hidden className="flex [&_svg]:size-3.5">
                                        {entry.icon as React.ReactNode}
                                    </span>
                                ) : null}
                                {entry.label}
                                {!pending && entry.count != null && entry.count > 0 && <span className="font-mono text-eyebrow text-fg-3">{entry.count}</span>}
                            </button>
                        );
                    })}
                </div>
                <span className="min-w-2 flex-1" />
                {readouts != null && (
                    <div
                        data-slot="editor-readouts"
                        className="flex min-w-0 shrink items-center gap-3 overflow-hidden font-mono text-eyebrow whitespace-nowrap text-fg-2 [&>*]:shrink-0"
                    >
                        {readouts}
                    </div>
                )}
                <IconButton
                    size="icon-xs"
                    data-slot="editor-bottom-panel-toggle"
                    aria-expanded={dock.open}
                    aria-controls={panelId}
                    className="self-center"
                    label={dock.open ? t('editorShell.collapseBottomPanel') : t('editorShell.expandBottomPanel')}
                    shortcut={<kbd className="ml-1.5 font-mono text-fg-3">`</kbd>}
                    icon={dock.open ? <ChevronDown /> : <ChevronUp />}
                    onClick={() => dock.setOpen(!dock.open)}
                />
            </div>
        </div>
    );
}
