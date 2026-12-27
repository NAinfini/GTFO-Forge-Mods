import {Checkbox as CheckboxPrimitive} from '@base-ui/react/checkbox';
import {Check, Minus} from 'lucide-react';
import {cn} from '../lib/utils.ts';

// One checkbox (FORGE-FRAMEWORK §3.6). Checked is amber: it is a current state, not a second primary
// action. A mixed checkbox shows a dash, never a tick, so the row does not claim a value it lacks.

function Checkbox({className, ...props}: CheckboxPrimitive.Root.Props) {
    return (
        <CheckboxPrimitive.Root
            data-slot="checkbox"
            className={cn(
                'group/checkbox relative flex size-4 shrink-0 cursor-default items-center justify-center rounded-key border border-line-strong bg-raised text-accent-contrast outline-none select-none',
                'transition-colors duration-(--ui-dur-fast) ease-standard',
                'data-checked:border-accent data-checked:bg-accent data-indeterminate:border-accent data-indeterminate:bg-accent',
                'after:absolute after:-inset-2 pointer-coarse:after:-inset-3',
                'focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-accent',
                'data-disabled:pointer-events-none data-disabled:opacity-45 aria-invalid:border-danger',
                className
            )}
            {...props}
        >
            <CheckboxPrimitive.Indicator data-slot="checkbox-indicator" className="grid place-content-center [&_svg:not([class*='size-'])]:size-3">
                <Check data-icon="check" className="col-start-1 row-start-1 group-data-indeterminate/checkbox:hidden" />
                <Minus data-icon="minus" className="col-start-1 row-start-1 hidden group-data-indeterminate/checkbox:block" />
            </CheckboxPrimitive.Indicator>
        </CheckboxPrimitive.Root>
    );
}

export {Checkbox};
