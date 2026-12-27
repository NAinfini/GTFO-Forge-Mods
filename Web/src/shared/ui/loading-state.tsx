import * as React from 'react';
import {cn} from '../lib/utils.ts';
import {Skeleton, SkeletonCard, SkeletonEditor, SkeletonPage, useSkeletonEntrance} from './skeleton.tsx';

// 全站统一的「正在打开 / 正在准备 / 正在读取」：不再只放一行字，而是一块和最终版面同形的占位。
// 每种都在 180ms（--ui-delay-skeleton）后才淡入，读得快就什么都不闪；接手一块已经露面的占位时立刻出现（useSkeletonEntrance）；读屏只读 `label`。失败不在这里画，按现有规则走通知。
//   PageLoading  — 进一个工坊或一页：着陆页骨架（page）或编辑器外壳骨架（editor）。
//   StageLoading — 3D 视图、地图画布这类舞台在准备：舞台底色上一张安静的小卡片。
//   LoadingCard  — 面板、对话框里的一块在读：一张有底的卡片，图位加两行字的骨架，下面一行小字说在读什么。
//   LoadingRows  — 一个列表在读：几行和真实行同高的骨架。
//   LoadingGrid  — 一片卡片网格在读：几张作品卡骨架。

interface LoadingProps {
    /** 读屏念的那句话；卡片和舞台也把它作为小字显示。 */
    label: React.ReactNode;
    className?: string;
}

function Status({label, className, children, ...props}: LoadingProps & {children: React.ReactNode} & Omit<React.ComponentProps<'div'>, 'children'>) {
    return (
        <div role="status" aria-busy="true" aria-live="polite" data-slot="loading" className={className} {...props}>
            {typeof label === 'string' ? <span className="sr-only">{label}</span> : null}
            {children}
        </div>
    );
}

/** 整页在读：站壳不动，内容区放和要出现的版面同形的骨架。 */
/** `immediate`: the caller already waited (the router's pendingMs), so it shows as soon as it mounts.
 *  `h-full` 让它在不是 flex 列的父级里（例如直接作 Suspense 的占位）也铺满。 */
export function PageLoading({label, editor = false, immediate, className}: LoadingProps & {editor?: boolean; immediate?: boolean}) {
    const entrance = useSkeletonEntrance(immediate);
    return (
        <Status label={label} data-loading="page" className={cn('relative flex h-full min-h-0 w-full flex-1 flex-col overflow-hidden', className)}>
            {editor ? <SkeletonEditor immediate={immediate} className="min-h-0 flex-1" /> : <SkeletonPage immediate={immediate} className="w-full" />}
            {/* Reading a large work into an editor can take a while: the card says so where the canvas will be, so the page never looks stuck. */}
            {editor && (
                <div className="pointer-events-none absolute inset-0 grid place-items-center p-4">
                    <div className={cn('w-full max-w-xs', entrance)}>
                        <CardBody compact label={label} />
                    </div>
                </div>
            )}
        </Status>
    );
}

/** 卡片本体：有底、有轻阴影；左边图位，右边两行字的骨架，底下一行小字。 */
function CardBody({label, compact}: {label: React.ReactNode; compact?: boolean}) {
    return (
        <div
            aria-hidden="true"
            className={cn(
                'relative grid w-full min-w-0 max-w-sm grid-cols-[auto_minmax(0,1fr)] items-center gap-3 overflow-hidden rounded-overlay border border-line bg-[color-mix(in_oklab,var(--ui-bg-raised)_88%,transparent)] shadow-e1 backdrop-blur-sm',
                compact ? 'p-3' : 'p-4'
            )}
        >
            <span className="pointer-events-none absolute inset-x-0 top-0 h-px bg-[linear-gradient(90deg,transparent,var(--ui-accent)_50%,transparent)] opacity-70 motion-safe:animate-pulse" />
            <Skeleton className={cn('shrink-0 rounded-control', compact ? 'size-9' : 'size-11')} />
            <span className="grid min-w-0 gap-2">
                <Skeleton className="h-3 w-3/4" />
                <Skeleton className="h-3 w-1/2" />
            </span>
            <span className="col-span-2 truncate text-ui-sm text-fg-3">{label}</span>
        </div>
    );
}

/** 面板或对话框里的一块在读。 */
export function LoadingCard({label, className}: LoadingProps) {
    const entrance = useSkeletonEntrance();
    return (
        <Status label={label} data-loading="card" className={cn('grid min-h-32 w-full place-items-center p-4', entrance, className)}>
            <CardBody label={label} />
        </Status>
    );
}

/** 3D 视图或画布在准备：舞台底色加淡点阵，中间一张小卡片。放在舞台容器里铺满。 */
export function StageLoading({label, className}: LoadingProps) {
    const entrance = useSkeletonEntrance();
    return (
        <Status
            label={label}
            data-loading="stage"
            className={cn('relative grid size-full min-h-40 place-items-center overflow-hidden bg-stage p-4', className)}
        >
            <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 opacity-60 [background-image:radial-gradient(var(--ui-line-strong)_1px,transparent_1.5px)] [background-size:18px_18px] [mask-image:radial-gradient(70%_70%_at_50%_50%,black,transparent)]"
            />
            <div className={cn('relative w-full max-w-xs', entrance)}>
                <CardBody compact label={label} />
            </div>
        </Status>
    );
}

/** 一个列表在读：几行和真实行同高的骨架。 */
export function LoadingRows({label, count = 3, rowClassName, className}: LoadingProps & {count?: number; rowClassName?: string}) {
    const entrance = useSkeletonEntrance();
    return (
        <Status label={label} data-loading="rows" className={cn('grid gap-2', entrance, className)}>
            {Array.from({length: count}, (_, index) => (
                <div
                    key={index}
                    aria-hidden="true"
                    className={cn('flex h-14 min-w-0 items-center gap-3 rounded-control border border-line bg-panel px-3', rowClassName)}
                >
                    <Skeleton className="h-9 w-14 shrink-0 rounded-key" />
                    <span className="grid min-w-0 flex-1 gap-1.5">
                        <Skeleton className={cn('h-3', index % 2 ? 'w-1/3' : 'w-1/2')} />
                        <Skeleton className="h-2.5 w-1/4" />
                    </span>
                </div>
            ))}
        </Status>
    );
}

/** 一片卡片网格在读。 */
export function LoadingGrid({label, count = 6, className}: LoadingProps & {count?: number}) {
    const entrance = useSkeletonEntrance();
    return (
        <Status label={label} data-loading="grid" className={cn('grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-4', entrance, className)}>
            {Array.from({length: count}, (_, index) => (
                <SkeletonCard key={index} />
            ))}
        </Status>
    );
}
