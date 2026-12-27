import {Collapsible as CollapsiblePrimitive} from '@base-ui/react/collapsible';
import {ChevronRight} from 'lucide-react';
import {cn} from '../lib/utils.ts';

// A disclosure: one trigger, one panel (FORGE-FRAMEWORK §3.6). The panel animates its own height from
// the variable Base UI measures, so a section can open without the page jumping. `--ui-dur-fast` is
// zero under reduced motion, which turns the same rules into an instant open.

const collapsiblePanelClass =
    "h-(--collapsible-panel-height) overflow-hidden transition-[height] duration-(--ui-dur-fast) ease-standard data-ending-style:h-0 data-starting-style:h-0 [&[hidden]:not([hidden='until-found'])]:hidden";

function Collapsible({className, ...props}: CollapsiblePrimitive.Root.Props) {
    return <CollapsiblePrimitive.Root data-slot="collapsible" className={cn('min-w-0', className)} {...props} />;
}

/** The row that opens and closes the panel. Its chevron turns while the panel is open. */
function CollapsibleTrigger({className, children, ...props}: CollapsiblePrimitive.Trigger.Props) {
    return (
        <CollapsiblePrimitive.Trigger
            data-slot="collapsible-trigger"
            className={cn(
                'group/collapsible flex min-h-row w-full min-w-0 items-center gap-1.5 rounded-control px-2 text-left text-ui text-fg-2 outline-none transition-colors duration-(--ui-dur-fast) ease-standard hover:bg-hover hover:text-fg-1 focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-accent data-disabled:pointer-events-none data-disabled:text-fg-4',
                className
            )}
            {...props}
        >
            <ChevronRight
                aria-hidden="true"
                className="size-3.5 shrink-0 transition-transform duration-(--ui-dur-fast) ease-standard group-data-panel-open/collapsible:rotate-90"
            />
            <span data-slot="collapsible-trigger-text" className="min-w-0 flex-1 truncate">
                {children}
            </span>
        </CollapsiblePrimitive.Trigger>
    );
}

function CollapsibleContent({className, children, ...props}: CollapsiblePrimitive.Panel.Props) {
    return (
        <CollapsiblePrimitive.Panel data-slot="collapsible-content" className={cn(collapsiblePanelClass, className)} {...props}>
            <div data-slot="collapsible-content-body" className="min-w-0">
                {children}
            </div>
        </CollapsiblePrimitive.Panel>
    );
}

export {Collapsible, CollapsibleTrigger, CollapsibleContent, collapsiblePanelClass};
