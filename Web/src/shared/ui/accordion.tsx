import * as React from 'react';
import {Accordion as AccordionPrimitive} from '@base-ui/react/accordion';
import {ChevronRight} from 'lucide-react';
import {cn} from '../lib/utils.ts';

// Several disclosures that share one open state (FORGE-FRAMEWORK §3.6). The inspector's sections, the
// settings groups and the publication checklist are all one of these: `multiple` lets a reader keep
// more than one group open, and a controlled `value` lets a caller remember the open groups.
// A single disclosure with no siblings is `collapsible.tsx` instead.

type AccordionProps = AccordionPrimitive.Root.Props<string>;

function Accordion({className, multiple = true, ...props}: AccordionProps) {
    return <AccordionPrimitive.Root data-slot="accordion" multiple={multiple} className={cn('flex min-w-0 flex-col', className)} {...props} />;
}

function AccordionItem({className, ...props}: AccordionPrimitive.Item.Props) {
    return <AccordionPrimitive.Item data-slot="accordion-item" className={cn('min-w-0 border-t border-line first:border-t-0', className)} {...props} />;
}

type AccordionTriggerProps = AccordionPrimitive.Trigger.Props & {
    /** Shown at the right end of the row, e.g. a count or a reset button. */
    trailing?: React.ReactNode;
};

/** The heading row. It is a heading element, so a screen reader can walk the groups. */
function AccordionTrigger({className, children, trailing, ...props}: AccordionTriggerProps) {
    return (
        <AccordionPrimitive.Header data-slot="accordion-header" className="flex min-w-0 items-center">
            <AccordionPrimitive.Trigger
                data-slot="accordion-trigger"
                className={cn(
                    'group/accordion flex min-h-row w-full min-w-0 flex-1 items-center gap-1.5 px-3 text-left text-label text-fg-3 outline-none transition-colors duration-(--ui-dur-fast) ease-standard hover:text-fg-1 focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-accent data-disabled:pointer-events-none data-disabled:text-fg-4',
                    className
                )}
                {...props}
            >
                <ChevronRight
                    aria-hidden="true"
                    className="size-3.5 shrink-0 transition-transform duration-(--ui-dur-fast) ease-standard group-data-panel-open/accordion:rotate-90"
                />
                <span data-slot="accordion-trigger-text" className="min-w-0 flex-1 truncate">
                    {children}
                </span>
            </AccordionPrimitive.Trigger>
            {trailing != null && (
                <div data-slot="accordion-trailing" className="flex shrink-0 items-center gap-1 pr-3">
                    {trailing}
                </div>
            )}
        </AccordionPrimitive.Header>
    );
}

function AccordionContent({className, children, ...props}: AccordionPrimitive.Panel.Props) {
    return (
        <AccordionPrimitive.Panel
            data-slot="accordion-content"
            className={cn(
                "h-(--accordion-panel-height) overflow-hidden transition-[height] duration-(--ui-dur-fast) ease-standard data-ending-style:h-0 data-starting-style:h-0 [&[hidden]:not([hidden='until-found'])]:hidden",
                className
            )}
            {...props}
        >
            <div data-slot="accordion-content-body" className="grid min-w-0 gap-1 pb-2">
                {children}
            </div>
        </AccordionPrimitive.Panel>
    );
}

export {Accordion, AccordionItem, AccordionTrigger, AccordionContent};
