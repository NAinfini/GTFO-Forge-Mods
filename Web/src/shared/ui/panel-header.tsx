import * as React from 'react';
import {cn} from '../lib/utils.ts';

// The head of a panel or of a section inside one (FORGE-FRAMEWORK §3.6): a name, how many things are
// under it, the actions that belong to the whole panel, and — in the narrow single-region layout — the
// control that closes it. Every explorer, inspector and browse column uses this one head, so their
// titles line up and none of them invents a heading of its own.

type PanelHeaderProps = Omit<React.ComponentProps<'div'>, 'title'> & {
    title: React.ReactNode;
    /** How many things the panel holds; it sits next to the title in the small scale. */
    count?: React.ReactNode;
    /** Controls for the whole panel: new, filter, collapse. */
    actions?: React.ReactNode;
    /** The heading level this title is in the page's outline. */
    level?: 2 | 3 | 4;
    /** `sticky` keeps the head visible while the body scrolls under it. */
    sticky?: boolean;
};

function PanelHeader({title, count, actions, level = 2, sticky = false, className, children, ...props}: PanelHeaderProps) {
    const Heading = ('h' + level) as 'h2';
    return (
        <div
            data-slot="panel-header"
            className={cn(
                'flex min-h-touch min-w-0 shrink-0 items-center gap-2 px-3',
                sticky && 'sticky top-0 z-(--ui-z-sticky) border-b border-line bg-panel',
                className
            )}
            {...props}
        >
            <Heading data-slot="panel-header-title" className="flex min-w-0 flex-1 items-baseline gap-1.5 truncate text-section text-fg-1">
                <span className="min-w-0 truncate">{title}</span>
                {count != null && (
                    <span data-slot="panel-header-count" className="shrink-0 text-ui-sm tabular-nums text-fg-3">
                        {count}
                    </span>
                )}
            </Heading>
            {children}
            {actions != null && (
                <div data-slot="panel-header-actions" className="flex shrink-0 items-center gap-1">
                    {actions}
                </div>
            )}
        </div>
    );
}

export {PanelHeader};
