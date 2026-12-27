import * as React from 'react';
import {ScrollArea as ScrollAreaPrimitive} from '@base-ui/react/scroll-area';
import {cn} from '../lib/utils.ts';

// The one scrolling surface of a panel (FORGE-FRAMEWORK §3.6): explorer lists, inspector bodies and
// dock tables all scroll through this, so the bar looks the same on every platform instead of being
// whatever the browser draws. `overscroll-contain` keeps a wheel inside the panel rather than
// scrolling the page behind it once the list reaches its end.

type ScrollAreaProps = ScrollAreaPrimitive.Root.Props & {
    /** Which bars the panel may show. A list that never wraps stays `vertical`. */
    orientation?: 'vertical' | 'horizontal' | 'both';
    /** Placed on the viewport, e.g. `p-2`; the root keeps its own size. */
    viewportClassName?: string;
    /** Forwarded to the scrolling element, for a caller that restores a scroll position. */
    viewportRef?: React.Ref<HTMLDivElement>;
};

function ScrollBar({orientation = 'vertical'}: {orientation?: 'vertical' | 'horizontal'}) {
    return (
        <ScrollAreaPrimitive.Scrollbar
            data-slot="scroll-area-scrollbar"
            orientation={orientation}
            className={cn(
                // The bar floats over the panel's content, so it has to outrank anything sticky inside the
                // viewport. Without this it sits at `auto` and every sticky group header — which is opaque by
                // design — paints straight over it, hiding the bar in bands wherever a header is parked.
                'z-(--ui-z-floating) flex touch-none rounded-full opacity-0 transition-opacity delay-200 duration-(--ui-dur-popover) ease-standard select-none data-hovering:opacity-100 data-hovering:delay-0 data-scrolling:opacity-100 data-scrolling:delay-0',
                orientation === 'vertical' ? 'm-0.5 w-1.5 justify-center' : 'm-0.5 h-1.5 flex-col items-center'
            )}
        >
            <ScrollAreaPrimitive.Thumb data-slot="scroll-area-thumb" className="flex-1 rounded-full bg-fg-4" />
        </ScrollAreaPrimitive.Scrollbar>
    );
}

function ScrollArea({className, viewportClassName, viewportRef, orientation = 'vertical', children, ...props}: ScrollAreaProps) {
    return (
        <ScrollAreaPrimitive.Root data-slot="scroll-area" className={cn('relative min-h-0 min-w-0 overflow-hidden', className)} {...props}>
            <ScrollAreaPrimitive.Viewport
                ref={viewportRef}
                data-slot="scroll-area-viewport"
                className={cn(
                    'size-full overscroll-contain outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-accent',
                    viewportClassName
                )}
            >
                {/* 内容块自带 min-width:fit-content——横向滚动要靠它，但只竖着滚的面板必须把它按回视口
                宽度（所以这里要 !），否则行不会截断，一个长名字就把整行顶出面板。 */}
                <ScrollAreaPrimitive.Content data-slot="scroll-area-content" className={cn('min-w-0', orientation === 'vertical' && 'w-full min-w-0!')}>
                    {children}
                </ScrollAreaPrimitive.Content>
            </ScrollAreaPrimitive.Viewport>
            {orientation !== 'horizontal' && <ScrollBar orientation="vertical" />}
            {orientation !== 'vertical' && <ScrollBar orientation="horizontal" />}
            {orientation === 'both' && <ScrollAreaPrimitive.Corner data-slot="scroll-area-corner" />}
        </ScrollAreaPrimitive.Root>
    );
}

export {ScrollArea};
