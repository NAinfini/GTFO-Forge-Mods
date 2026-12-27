import {Radio as RadioPrimitive} from '@base-ui/react/radio';
import {RadioGroup as RadioGroupPrimitive} from '@base-ui/react/radio-group';
import {cn} from '../lib/utils.ts';

// One radio group (FORGE-FRAMEWORK §3.6). The chosen control is amber, because amber marks what is
// currently in effect; the label text next to a control belongs to the caller, so it stays outside.

function RadioGroup({className, ...props}: RadioGroupPrimitive.Props) {
    return <RadioGroupPrimitive data-slot="radio-group" className={cn('grid w-fit gap-2', className)} {...props} />;
}

function RadioGroupItem({className, ...props}: RadioPrimitive.Root.Props) {
    return (
        <RadioPrimitive.Root
            data-slot="radio-group-item"
            className={cn(
                'group/radio relative flex size-4 shrink-0 cursor-default items-center justify-center rounded-full border border-line-strong bg-raised outline-none select-none',
                'transition-colors duration-(--ui-dur-fast) ease-standard',
                'data-checked:border-accent data-checked:bg-accent',
                'after:absolute after:-inset-2 pointer-coarse:after:-inset-3',
                'focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-accent',
                'data-disabled:pointer-events-none data-disabled:opacity-45 aria-invalid:border-danger',
                className
            )}
            {...props}
        >
            <RadioPrimitive.Indicator data-slot="radio-group-indicator" className="flex size-4 items-center justify-center">
                <span aria-hidden="true" className="size-2 rounded-full bg-accent-contrast" />
            </RadioPrimitive.Indicator>
        </RadioPrimitive.Root>
    );
}

export {RadioGroup, RadioGroupItem};
