import {Field as FieldPrimitive} from '@base-ui/react/field';
import {Info} from 'lucide-react';
import {cn} from '../lib/utils.ts';
import {Tooltip, TooltipContent, TooltipTrigger} from './tooltip.tsx';

// One form row: a label, the control, an explanation, and the error when the value is wrong
// (FORGE-FRAMEWORK §3.6 — a failure belongs under the field it happened in, never in a toast).
// Base UI's Field wires the label, the description and the error to the control, so a screen reader
// hears the explanation and the problem together with the field and no caller has to keep ids in step.
// The control inside is the site's own Input/Select/NumberField/Checkbox; this adds no styling to it.

function Field({className, ...props}: FieldPrimitive.Root.Props) {
    return <FieldPrimitive.Root data-slot="field" className={cn('grid min-w-0 gap-1', className)} {...props} />;
}

type FieldLabelProps = FieldPrimitive.Label.Props & {
    /** Marks the field as one that has to be filled in; the mark is decoration, `required` is the truth. */
    required?: boolean;
    /** A longer explanation behind an info icon, for what does not fit in one line of description. */
    help?: string;
    /** Accessible name of the info icon, e.g. "关于这个字段". */
    helpLabel?: string;
};

function FieldLabel({className, children, required = false, help, helpLabel, ...props}: FieldLabelProps) {
    return (
        <FieldPrimitive.Label data-slot="field-label" className={cn('flex min-w-0 items-center gap-1 text-label text-fg-3', className)} {...props}>
            <span className="min-w-0 whitespace-normal [overflow-wrap:anywhere]">{children}</span>
            {required && (
                <span data-slot="field-required" aria-hidden="true" className="shrink-0 text-accent-ink">
                    *
                </span>
            )}
            {help != null && (
                <Tooltip>
                    <TooltipTrigger
                        render={
                            <button
                                type="button"
                                data-slot="field-help"
                                aria-label={helpLabel ?? help}
                                className="flex size-4 shrink-0 items-center justify-center rounded-key text-fg-4 outline-none transition-colors duration-(--ui-dur-fast) ease-standard hover:text-fg-2 focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-1 focus-visible:outline-accent"
                            />
                        }
                    >
                        <Info className="size-3.5" />
                    </TooltipTrigger>
                    <TooltipContent>{help}</TooltipContent>
                </Tooltip>
            )}
        </FieldPrimitive.Label>
    );
}

/** The control itself. Pass `render={<Input/>}` so the field keeps the site's one input look. */
function FieldControl({...props}: FieldPrimitive.Control.Props) {
    return <FieldPrimitive.Control data-slot="field-control" {...props} />;
}

/** Shown only while the value is wrong; Base UI keeps it out of the DOM otherwise. */
function FieldError({className, ...props}: FieldPrimitive.Error.Props) {
    return <FieldPrimitive.Error data-slot="field-error" className={cn('min-w-0 text-ui-sm text-danger-ink', className)} {...props} />;
}

export {Field, FieldLabel, FieldControl, FieldError};
