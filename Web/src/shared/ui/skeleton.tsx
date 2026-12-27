import * as React from 'react';
import {cn} from '../lib/utils.ts';

/** A block that stands in for content while it loads (FORGE-FRAMEWORK §3.6). It is decoration: the
 *  surrounding surface announces the loading state, so the block itself stays out of the a11y tree.
 *  `motion-safe` stops the pulse for `prefers-reduced-motion`; the in-app switch zeroes it in CSS. */
function Skeleton({className, ...props}: React.ComponentProps<'div'>) {
    return <div data-slot="skeleton" aria-hidden className={cn('motion-safe:animate-pulse rounded-control bg-hover', className)} {...props} />;
}

/** 一张作品卡在加载：4:3 的图位和两行字。 */
function SkeletonCard({className}: {className?: string}) {
    return (
        <div
            data-slot="skeleton-card"
            aria-hidden
            className={cn('grid min-w-0 gap-2 overflow-hidden rounded-control border border-line bg-raised p-0', className)}
        >
            <Skeleton className="aspect-[4/3] w-full rounded-none" />
            <div className="grid gap-1.5 px-3 pb-3">
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="h-3 w-1/2" />
            </div>
        </div>
    );
}

/** 骨架在 180ms 后才淡入：载得快就什么都不闪。 */
const delayed = '[animation:ui-skeleton-in_160ms_var(--ui-delay-skeleton)_both]';
const skeletonDelayMs = 180,
    handoverMs = 250;
// 一次换页里路由、页面、页内会先后各放一块占位。前一块已经露面时，接手的那块立刻原样出现，不再隐身 180ms 再淡入一次，
// 否则同一次加载会一闪一闪。`immediate`：调用方自己已经等过（路由的 pendingMs），一挂上就露面。
const visibleFrom = new Set<number>();
let lastVisibleEnd = -Infinity;
/** The entrance animation class of a loading placeholder: delayed and faded in, unless it takes over from one already on screen. */
function useSkeletonEntrance(immediate = false): string {
    const [entrance] = React.useState(() => {
        const now = performance.now();
        return immediate || now - lastVisibleEnd < handoverMs || [...visibleFrom].some(at => at <= now) ? '' : delayed;
    });
    React.useLayoutEffect(() => {
        const at = performance.now() + (entrance ? skeletonDelayMs : 0);
        visibleFrom.add(at);
        return () => {
            visibleFrom.delete(at);
            const now = performance.now();
            if (now >= at) lastVisibleEnd = now;
        };
    }, [entrance]);
    return entrance;
}

/** 打开工坊时的整页骨架，形状就是编辑器外壳：44 顶栏、56 模式栏、左栏、视口、检查器、28 状态栏。
 *  外层由调用方加 aria-busy 和读屏名字。 */
function SkeletonEditor({className, immediate}: {className?: string; immediate?: boolean}) {
    const entrance = useSkeletonEntrance(immediate);
    const rows = (count: number, widths: readonly string[]) =>
        Array.from({length: count}, (_, index) => <Skeleton key={index} className={cn('h-3.5', widths[index % widths.length])} />);
    return (
        <div
            data-slot="skeleton-editor"
            aria-hidden
            className={cn('grid min-h-0 grid-rows-[var(--ui-topbar-h)_minmax(0,1fr)_var(--ui-statusbar-h)] overflow-hidden bg-page', entrance, className)}
        >
            <div className="flex min-w-0 items-center gap-3 overflow-hidden border-b border-line bg-chrome px-3">
                <Skeleton className="size-6 shrink-0" />
                <Skeleton className="h-3.5 w-40 max-sm:w-24" />
                <span className="flex-1" />
                <Skeleton className="h-6 w-16 max-sm:hidden" />
                <Skeleton className="h-7 w-20 shrink-0" />
            </div>
            <div className="grid min-h-0 grid-cols-[var(--ui-rail-w)_var(--ui-left-w)_minmax(0,1fr)_var(--ui-inspector-w)] max-lg:grid-cols-[minmax(0,1fr)]">
                <div className="grid content-start justify-center gap-3 border-r border-line bg-chrome py-3 max-lg:hidden">
                    {Array.from({length: 4}, (_, index) => (
                        <Skeleton key={index} className="size-8" />
                    ))}
                </div>
                <div className="grid content-start gap-2.5 border-r border-line bg-panel p-3 max-lg:hidden">
                    {rows(8, ['w-4/5', 'w-3/5', 'w-2/3', 'w-1/2'])}
                </div>
                <div className="grid place-items-center bg-stage p-6">
                    <Skeleton className="h-3/5 w-3/5 min-h-24" />
                </div>
                <div className="grid content-start gap-2.5 border-l border-line bg-panel p-3 max-lg:hidden">
                    <Skeleton className="h-5 w-2/3" />
                    {rows(6, ['w-full', 'w-5/6', 'w-full', 'w-2/3'])}
                </div>
            </div>
            <div className="flex items-center gap-3 border-t border-line bg-chrome px-3">
                <Skeleton className="h-2.5 w-24" />
            </div>
        </div>
    );
}

/** 一页列表或着陆页在加载，同样 180ms 后才出现。版面和工坊首页（works-home）读本机作品时的那块一致：72 高的抬头条、一张大卡、
 *  一排卡；工坊首页接手时只把抬头换成真的，不换一套样子。 */
function SkeletonPage({className, immediate}: {className?: string; immediate?: boolean}) {
    const entrance = useSkeletonEntrance(immediate);
    return (
        <div data-slot="skeleton-page" aria-hidden className={cn('grid content-start', entrance, className)}>
            <div className="border-b border-line">
                <div className="mx-auto flex min-h-18 w-full max-w-6xl items-center gap-3 px-5 py-3 sm:px-8">
                    <Skeleton className="size-10" />
                    <Skeleton className="h-5 w-48" />
                    <span className="flex-1" />
                    <Skeleton className="h-10 w-32 max-sm:hidden" />
                </div>
            </div>
            <div className="mx-auto grid w-full max-w-6xl gap-6 px-5 pt-6 sm:px-8">
                <Skeleton className="h-52 w-full rounded-overlay" />
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(200px,1fr))]">
                    {Array.from({length: 4}, (_, index) => (
                        <Skeleton key={index} className="h-52" />
                    ))}
                </div>
            </div>
        </div>
    );
}
export {Skeleton, SkeletonCard, SkeletonEditor, SkeletonPage, useSkeletonEntrance};
