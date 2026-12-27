import {useLayoutEffect, useRef, useState, type ReactNode} from 'react';
import {ChevronDown, Ellipsis, Focus} from 'lucide-react';
import {t} from '../../../shared/i18n/i18n.ts';
import {Button, IconButton} from '../../../shared/ui/button.tsx';
import {Popover, PopoverContent, PopoverTrigger} from '../../../shared/ui/popover.tsx';
import {Toolbar, ToolbarButton, ToolbarSeparator} from '../../../shared/ui/toolbar.tsx';

/** 工具条按宽度逐档收起，始终一行：全部摆出 → 画布自己的工具进「⋯」→ 只留「⋯」。 */
type Fit = 'full' | 'menu-tools' | 'compact';
const fits: readonly Fit[] = ['full', 'menu-tools', 'compact'];
const narrower = (fit: Fit): Fit => fits[Math.min(fits.length - 1, fits.indexOf(fit) + 1)]!;

/** 画布的工具条：「显示 ▾」、当前画布自己的工具、对准。并排时结构图和 3D 各有一条，各管各的画布。
 *  工具条和 `start`（当前画布左上角自己的按钮，如 3D 的操作说明）排在画布顶上同一行，工具条靠右，两者互不遮挡。 */
export function CanvasToolbar({
    canvas,
    frameLabel,
    onFrame,
    start,
    pinned,
    display,
    children
}: {
    canvas: '2d' | '3d';
    frameLabel: string;
    onFrame: () => void;
    start?: ReactNode;
    /** 工具条最前面常驻的控件（不随宽度收进「⋯」），后面自带分隔线。 */
    pinned?: ReactNode;
    /** 「显示 ▾」弹层里的开关行；不给就没有这个按钮。 */
    display?: ReactNode;
    children: ReactNode;
}) {
    const bar = useRef<HTMLDivElement>(null),
        toolbar = useRef<HTMLDivElement>(null),
        lead = useRef<HTMLDivElement>(null);
    const [fit, setFit] = useState<Fit>('full');
    // 每一档上次量到的宽度：画布变宽时，更宽的那档量过而且放得下才换回去。
    const needed = useRef<Partial<Record<Fit, number>>>({});
    // 左边的按钮占满一行时工具条折到下一行，那时它有整行的宽度。
    const room = () => {
        const width = bar.current?.clientWidth ?? 0,
            own = toolbar.current;
        if (!lead.current) return width;
        return own && own.offsetTop > lead.current.offsetTop ? width : width - lead.current.offsetWidth - 8;
    };
    // 量宽度会逼浏览器当场排版：只在这一条的 DOM 真变了（或换了档）时量。画布别处重画、这一条没变时不量。
    const fitRef = useRef(fit);
    fitRef.current = fit;
    const changes = useRef<MutationObserver | null>(null),
        measuredFit = useRef<Fit | null>(null);
    const measure = () => {
        const element = toolbar.current,
            current = fitRef.current;
        if (!element) return;
        measuredFit.current = current;
        needed.current[current] = element.scrollWidth;
        if (current !== 'compact' && element.scrollWidth > room() + 1) setFit(narrower(current));
    };
    useLayoutEffect(() => {
        if (changes.current?.takeRecords().length === 0 && measuredFit.current === fit) return;
        measure();
    });
    useLayoutEffect(() => {
        const element = bar.current;
        if (!element) return;
        // 这一条里的子组件自己重画（搜索结果、缩放读数）不经过这里的渲染：变了就量。
        const observer = (changes.current = new MutationObserver(measure));
        observer.observe(element, {childList: true, subtree: true, characterData: true});
        const resize = new ResizeObserver(() =>
            setFit(current => {
                let next = current;
                while (next !== 'full') {
                    const wider = fits[fits.indexOf(next) - 1]!,
                        width = needed.current[wider];
                    if (width === undefined || width > room()) break;
                    next = wider;
                }
                const width = needed.current[next];
                return next !== 'compact' && width !== undefined && width > room() + 1 ? narrower(next) : next;
            })
        );
        resize.observe(element);
        return () => {
            resize.disconnect();
            observer.disconnect();
            changes.current = null;
        };
    }, []);
    const compact = fit === 'compact',
        toolsInMenu = compact || fit === 'menu-tools';
    const frame = <ToolbarButton render={<IconButton id={'frame-map-' + canvas} size="icon-sm" label={frameLabel} icon={<Focus />} onClick={onFrame} />} />;
    const more = (
        <Popover>
            <ToolbarButton
                render={
                    <PopoverTrigger
                        render={<IconButton size="icon-sm" variant="ghost" label={t('mapCanvas.moreTools')} icon={<Ellipsis />} data-canvas-more="" />}
                    />
                }
            />
            <PopoverContent
                align="end"
                className="grid max-h-[min(36rem,var(--available-height))] w-[min(20rem,calc(100vw-24px))] grid-cols-[minmax(0,1fr)] gap-3 p-3"
                data-canvas-more-menu=""
            >
                {compact && display ? (
                    <div className="grid gap-0.5" role="group" aria-label={t('mapCanvas.display')}>
                        {display}
                    </div>
                ) : null}
                <Toolbar label={t('mapCanvas.canvasTools')} variant="docked" className="flex-wrap">
                    {children}
                    {compact ? (
                        <>
                            <ToolbarSeparator />
                            {frame}
                        </>
                    ) : null}
                </Toolbar>
            </PopoverContent>
        </Popover>
    );
    return (
        <div ref={bar} className="map-canvas-bar" data-canvas-fit={fit}>
            {start ? <div ref={lead}>{start}</div> : null}
            <Toolbar ref={toolbar} label={t('mapCanvas.canvasTools')} className="map-canvas-toolbar">
                {pinned ? (
                    <>
                        {pinned}
                        <ToolbarSeparator />
                    </>
                ) : null}
                {compact ? (
                    more
                ) : (
                    <>
                        {display ? (
                            <Popover>
                                <ToolbarButton
                                    render={
                                        <PopoverTrigger
                                            render={
                                                <Button size="sm" variant="ghost" data-canvas-display="">
                                                    {t('mapCanvas.display')}
                                                    <ChevronDown aria-hidden="true" />
                                                </Button>
                                            }
                                        />
                                    }
                                />
                                <PopoverContent
                                    align="end"
                                    className="grid max-h-[min(36rem,var(--available-height))] w-72 grid-cols-[minmax(0,1fr)] gap-0.5 p-2"
                                    data-canvas-display-menu=""
                                >
                                    {display}
                                </PopoverContent>
                            </Popover>
                        ) : null}
                        {toolsInMenu ? more : children}
                        <ToolbarSeparator />
                        {frame}
                    </>
                )}
            </Toolbar>
        </div>
    );
}
