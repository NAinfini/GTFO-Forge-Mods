import * as React from 'react';
import {Toggle as TogglePrimitive} from '@base-ui/react/toggle';
import {ToggleGroup as ToggleGroupPrimitive} from '@base-ui/react/toggle-group';
import {cn} from '../lib/utils.ts';

// A segmented control (FORGE-FRAMEWORK §3.6). `value` is an array of the pressed values, so the same
// component covers both "one of these" and "any of these" (`multiple`). The selected segment uses the
// active surface with a hairline and full-strength text, so it never reads as the lighter hover of an
// unselected one; nothing here is amber, because the selection is not an action.
//
// `variant="segmented"` is the "pick exactly one" strip that replaces the hand-written `.fx-seg` rows:
// its segments share the width so the strip does not twitch as the labels change, and `toggleMultiple`
// is off with one value always kept, so the reader can never end up with nothing chosen.

type ToggleGroupSize = 'default' | 'sm';
type ToggleGroupVariant = 'default' | 'segmented';
const ToggleGroupStyle = React.createContext<{size: ToggleGroupSize; variant: ToggleGroupVariant}>({size: 'default', variant: 'default'});

interface ToggleGroupProps extends ToggleGroupPrimitive.Props {
    /** `default` is the 26px segmented control; `sm` is the 24px one for dense rows. */
    size?: ToggleGroupSize;
    /** `segmented` is the one-of-these strip: equal widths, and one value always stays pressed. */
    variant?: ToggleGroupVariant;
}

function ToggleGroup({className, size = 'default', variant = 'default', multiple, children, ...props}: ToggleGroupProps) {
    const style = React.useMemo(() => ({size, variant}), [size, variant]);
    const segmented = variant === 'segmented';
    return (
        <ToggleGroupStyle.Provider value={style}>
            <ToggleGroupPrimitive
                data-slot="toggle-group"
                data-size={size}
                data-variant={variant}
                className={cn(
                    'inline-flex w-fit items-center gap-0.5 rounded-control border border-line-strong bg-raised p-0.5',
                    'data-[orientation=vertical]:flex-col data-[orientation=vertical]:items-stretch',
                    // Equal segments: a grid of fr columns makes every segment as wide as the widest label
                    // (flex-1 alone still lets a long label win a wider segment); no column is narrower than
                    // its own label. flex-1 stays for a page that turns the strip back into a flex row.
                    segmented &&
                        'inline-grid grid-flow-col auto-cols-[minmax(max-content,1fr)] data-[orientation=vertical]:grid-flow-row [&>[data-slot=toggle-group-item]]:flex-1',
                    'pointer-coarse:p-1',
                    className
                )}
                {...props}
                multiple={segmented ? false : multiple}
            >
                {children}
            </ToggleGroupPrimitive>
        </ToggleGroupStyle.Provider>
    );
}

function ToggleGroupItem({className, children, ...props}: TogglePrimitive.Props) {
    const {size, variant} = React.useContext(ToggleGroupStyle);
    return (
        <TogglePrimitive
            data-slot="toggle-group-item"
            data-size={size}
            data-variant={variant}
            className={cn(
                'inline-flex shrink-0 items-center justify-center gap-1.5 rounded-key px-2 font-sans text-ui-sm font-medium whitespace-nowrap select-none',
                'text-fg-2 transition-colors duration-(--ui-dur-fast) ease-standard not-data-pressed:hover:bg-hover not-data-pressed:hover:text-fg-1',
                'data-pressed:bg-active data-pressed:text-fg-1 data-pressed:shadow-[inset_0_0_0_1px_var(--ui-line-strong)]',
                'outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-1 focus-visible:outline-accent',
                'data-disabled:pointer-events-none data-disabled:text-fg-4',
                size === 'default' ? 'h-control-sm min-w-control-sm' : 'h-6 min-w-6',
                'pointer-coarse:min-h-touch',
                "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
                className
            )}
            {...props}
        >
            {children}
        </TogglePrimitive>
    );
}

export {ToggleGroup, ToggleGroupItem};
