import * as React from 'react';
import {Input as InputPrimitive} from '@base-ui/react/input';
import {cn} from '../lib/utils.ts';
import {usePropertyControl} from './property-row.tsx';

// The one text field of the site (FORGE-FRAMEWORK §3.6): field height 28, control border, raised
// surface, amber focus ring. Validation state comes from `aria-invalid`, so a caller that reports a
// problem on the page also colours the field (FORGE-FRAMEWORK §3.6: failures show in place, never in a modal).
const fieldClasses =
    'w-full min-w-0 rounded-control border border-line-strong bg-raised px-2 font-sans text-ui text-fg-1 outline-none transition-[border-color,background-color] duration-(--ui-dur-fast) ease-standard placeholder:text-fg-4 focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-1 focus-visible:outline-accent disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-45 aria-invalid:border-danger';

/** A single-line text field. With `inline` it is a PropertyRow's control and takes the row's id and label. */
function Input({className, inline = false, id, ...props}: InputPrimitive.Props & {inline?: boolean}) {
    const row = usePropertyControl();
    return (
        <InputPrimitive
            data-slot="input"
            id={id ?? (inline ? row?.id : undefined)}
            aria-labelledby={inline && !props['aria-label'] ? row?.labelledBy : undefined}
            className={cn(fieldClasses, 'h-field pointer-coarse:min-h-touch', className)}
            {...props}
        />
    );
}

/** A multi-line text field: the same surface, tall enough for a few lines. */
function Textarea({className, ...props}: React.ComponentProps<'textarea'>) {
    return <textarea data-slot="textarea" className={cn(fieldClasses, 'min-h-16 resize-y py-1.5', className)} {...props} />;
}

export {Input, Textarea};
