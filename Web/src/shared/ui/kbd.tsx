import * as React from 'react';
import {cn} from '../lib/utils.ts';

/** A keycap: radius 3, monospace (FORGE-FRAMEWORK §3.6). */
function Kbd({className, ...props}: React.ComponentProps<'kbd'>) {
    return (
        <kbd
            data-slot="kbd"
            className={cn(
                "pointer-events-none inline-flex h-5 min-w-5 w-fit select-none items-center justify-center gap-1 rounded-key border border-line-strong bg-raised px-1 font-mono text-label font-normal text-fg-2 [&_svg:not([class*='size-'])]:size-3",
                className
            )}
            {...props}
        />
    );
}

/** Several keys pressed together, e.g. Ctrl + Shift + Z. */
function KbdGroup({className, ...props}: React.ComponentProps<'span'>) {
    return <span data-slot="kbd-group" className={cn('inline-flex items-center gap-0.5', className)} {...props} />;
}

export {Kbd, KbdGroup};
