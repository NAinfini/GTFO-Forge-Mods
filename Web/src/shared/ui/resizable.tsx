import * as React from 'react';
import {Group, Panel, Separator} from 'react-resizable-panels';
import {cn} from '../lib/utils.ts';

// react-resizable-panels v4 for the sidebar, inspector and dock (FORGE-FRAMEWORK §3.6). The library owns
// layout, constraints and keyboard resizing; these wrappers only carry the token styling.
// Panels collapse through `collapsible`/`collapsedSize` and the imperative `panelRef` handle.

function ResizablePanelGroup({className, ...props}: React.ComponentProps<typeof Group>) {
    return <Group data-slot="resizable-panel-group" className={cn('min-h-0 min-w-0', className)} {...props} />;
}

function ResizablePanel({className, ...props}: React.ComponentProps<typeof Panel>) {
    return <Panel data-slot="resizable-panel" className={cn('min-h-0 min-w-0', className)} {...props} />;
}

type ResizableHandleProps = React.ComponentProps<typeof Separator> & {
    /** Show the grip in the middle of the 1px line, for panels the reader is meant to drag. */
    withHandle?: boolean;
    /**
     * A control centred on the line, e.g. the button that collapses the panel beside it. It sits on
     * the boundary it acts on instead of floating over the stage; it must stop its own pointerdown so
     * pressing it does not begin a drag.
     */
    children?: React.ReactNode;
};

function ResizableHandle({withHandle, children, className, ...props}: ResizableHandleProps) {
    return (
        <Separator
            data-slot="resizable-handle"
            className={cn(
                'group/handle relative flex w-px shrink-0 items-center justify-center bg-line outline-none transition-colors duration-(--ui-dur-fast) ease-standard hover:bg-accent data-[separator=active]:bg-accent focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-accent',
                'after:absolute after:inset-y-0 after:left-1/2 after:w-2 after:-translate-x-1/2',
                'aria-[orientation=horizontal]:h-px aria-[orientation=horizontal]:w-full aria-[orientation=horizontal]:after:inset-x-0 aria-[orientation=horizontal]:after:top-1/2 aria-[orientation=horizontal]:after:h-2 aria-[orientation=horizontal]:after:w-full aria-[orientation=horizontal]:after:translate-x-0 aria-[orientation=horizontal]:after:-translate-y-1/2',
                '[&[aria-orientation=horizontal]>div]:h-1 [&[aria-orientation=horizontal]>div]:w-6',
                className
            )}
            {...props}
        >
            {withHandle && (
                <div className="z-10 flex h-6 w-1 shrink-0 rounded-key bg-line-strong group-hover/handle:bg-accent group-data-[separator=active]/handle:bg-accent" />
            )}
            {children}
        </Separator>
    );
}

export {ResizablePanelGroup, ResizablePanel, ResizableHandle};
