import {Popover as PopoverPrimitive} from '@base-ui/react/popover';
import {cn} from '../lib/utils.ts';

// The floating surface of the site (FORGE-FRAMEWORK §3.6): popover background, overlay radius, menu
// elevation. The positioner carries the popup layer token; content is one element for every caller.

function Popover({...props}: PopoverPrimitive.Root.Props) {
    return <PopoverPrimitive.Root data-slot="popover" {...props} />;
}

function PopoverTrigger({...props}: PopoverPrimitive.Trigger.Props) {
    return <PopoverPrimitive.Trigger data-slot="popover-trigger" {...props} />;
}

type PopoverContentProps = PopoverPrimitive.Popup.Props & Pick<PopoverPrimitive.Positioner.Props, 'align' | 'alignOffset' | 'side' | 'sideOffset' | 'anchor'>;
/** `anchor` positions the panel against something else than the trigger: a virtual element at a point. */
function PopoverContent({className, align = 'center', alignOffset = 0, side = 'bottom', sideOffset = 6, anchor, ...props}: PopoverContentProps) {
    return (
        <PopoverPrimitive.Portal>
            <PopoverPrimitive.Positioner
                align={align}
                alignOffset={alignOffset}
                side={side}
                sideOffset={sideOffset}
                anchor={anchor}
                collisionPadding={8}
                className="isolate z-(--ui-z-popup) outline-none"
            >
                <PopoverPrimitive.Popup
                    data-slot="popover-content"
                    className={cn(
                        'ui-dropdown-popup flex w-[max(var(--anchor-width),18rem)] flex-col origin-(--transform-origin) overflow-x-hidden overflow-y-auto overscroll-contain rounded-overlay border border-line bg-popover p-3 text-ui text-fg-1 whitespace-normal [overflow-wrap:anywhere] shadow-e3 outline-none ease-standard duration-(--ui-dur-popover) data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95',
                        className
                    )}
                    {...props}
                />
            </PopoverPrimitive.Positioner>
        </PopoverPrimitive.Portal>
    );
}

function PopoverTitle({className, ...props}: PopoverPrimitive.Title.Props) {
    return <PopoverPrimitive.Title data-slot="popover-title" className={cn('text-ui font-medium text-fg-1', className)} {...props} />;
}

export {Popover, PopoverContent, PopoverTitle, PopoverTrigger};
