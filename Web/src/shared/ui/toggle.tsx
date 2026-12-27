import {Toggle as TogglePrimitive} from '@base-ui/react/toggle';
import {cn} from '../lib/utils.ts';

// One button that stays pressed (FORGE-FRAMEWORK §3.6): wireframe, snap, a view mode. The pressed
// surface is the same as a selected segment in ToggleGroup, so both read as "this is on".

interface ToggleProps extends TogglePrimitive.Props {
    size?: 'default' | 'sm';
}

function Toggle({className, size = 'default', ...props}: ToggleProps) {
    return (
        <TogglePrimitive
            data-slot="toggle"
            data-size={size}
            className={cn(
                'inline-flex shrink-0 items-center justify-center gap-1.5 rounded-control border border-line-strong bg-raised px-2.5 font-sans text-ui font-medium whitespace-nowrap select-none',
                'text-fg-2 transition-colors duration-(--ui-dur-fast) ease-standard hover:bg-hover hover:text-fg-1',
                'data-pressed:bg-hover data-pressed:text-fg-1',
                'outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-accent',
                'data-disabled:pointer-events-none data-disabled:opacity-45',
                size === 'default' ? 'h-control pointer-coarse:min-h-touch' : 'h-control-sm text-ui-sm pointer-coarse:min-h-touch',
                "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
                className
            )}
            {...props}
        />
    );
}

export {Toggle};
