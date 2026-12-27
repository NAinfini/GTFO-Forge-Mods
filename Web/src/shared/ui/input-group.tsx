import * as React from 'react';
import {cn} from '../lib/utils.ts';

// A field with something attached to it (FORGE-FRAMEWORK §3.6): a search icon before the text, a unit
// after a number, a button that clears what was typed. The group draws the border and the focus ring,
// and the field inside it draws nothing — which is why the affixes are part of the control rather than
// an icon absolutely positioned over a padded input, as the pages used to do it.

type InputGroupProps = Omit<React.ComponentProps<'div'>, 'prefix'> & {
    /** Icon or text before the field, e.g. a magnifier or "R$". */
    leading?: React.ReactNode;
    /** Icon, text or buttons after the field, e.g. "m/s" or a clear button. */
    trailing?: React.ReactNode;
    /** Mirrors the field's own invalid state onto the border. */
    invalid?: boolean;
    disabled?: boolean;
};

function InputGroup({leading, trailing, invalid = false, disabled = false, className, children, ...props}: InputGroupProps) {
    return (
        <div
            data-slot="input-group"
            data-invalid={invalid || undefined}
            data-disabled={disabled || undefined}
            className={cn(
                'flex h-field min-w-0 items-center gap-1.5 rounded-control border border-line-strong bg-raised px-2 text-ui text-fg-1',
                'transition-[border-color,background-color] duration-(--ui-dur-fast) ease-standard',
                'focus-within:outline-2 focus-within:outline-solid focus-within:-outline-offset-1 focus-within:outline-accent',
                'data-invalid:border-danger data-disabled:pointer-events-none data-disabled:opacity-45 pointer-coarse:min-h-touch',
                // The field inside is only the text: the group owns the surface, so two borders never stack.
                '[&>[data-slot=input]]:h-full [&>[data-slot=input]]:flex-1 [&>[data-slot=input]]:rounded-none [&>[data-slot=input]]:border-0 [&>[data-slot=input]]:bg-transparent [&>[data-slot=input]]:px-0 [&>[data-slot=input]]:outline-none',
                "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
                className
            )}
            {...props}
        >
            {leading != null && (
                <span data-slot="input-group-leading" className="flex shrink-0 items-center text-fg-3">
                    {leading}
                </span>
            )}
            {children}
            {trailing != null && (
                <span data-slot="input-group-trailing" className="flex shrink-0 items-center gap-0.5 text-ui-sm text-fg-3">
                    {trailing}
                </span>
            )}
        </div>
    );
}

export {InputGroup};
