import {Toolbar as ToolbarPrimitive} from '@base-ui/react/toolbar';
import {cva, type VariantProps} from 'class-variance-authority';
import {cn} from '../lib/utils.ts';

// A run of controls that behaves as one thing for the keyboard (FORGE-FRAMEWORK §3.6): Tab reaches the
// toolbar once and the arrow keys move between its controls, so a stage's handles never cost the
// reader a dozen tab stops. `floating` is the bar that sits over a canvas; `docked` is the one that
// lives inside a top bar or a panel header and therefore draws no surface of its own.

const toolbarVariants = cva('flex min-w-0 items-center gap-0.5', {
    variants: {
        variant: {
            floating: 'w-fit max-w-full rounded-toolbar border border-line bg-menu p-0.5 shadow-e2',
            docked: 'w-full'
        },
        orientation: {horizontal: 'flex-row', vertical: 'w-fit flex-col items-stretch'}
    },
    defaultVariants: {variant: 'floating', orientation: 'horizontal'}
});

type ToolbarProps = Omit<ToolbarPrimitive.Root.Props, 'className'> &
    VariantProps<typeof toolbarVariants> & {
        /** Accessible name of the bar, e.g. the handles it holds. Required: a toolbar without one is a div. */
        label: string;
        className?: string;
    };

function Toolbar({label, className, variant = 'floating', orientation = 'horizontal', ...props}: ToolbarProps) {
    return (
        <ToolbarPrimitive.Root
            data-slot="toolbar"
            data-variant={variant}
            aria-label={label}
            orientation={orientation === 'vertical' ? 'vertical' : 'horizontal'}
            className={cn(toolbarVariants({variant, orientation}), className)}
            {...props}
        />
    );
}

type ToolbarGroupProps = Omit<ToolbarPrimitive.Group.Props, 'className'> & {
    /** Names the run of related controls; without one the group is only a visual grouping. */
    label?: string;
    className?: string;
};

/** A run of related controls, announced as one unit when it is named. */
function ToolbarGroup({label, className, ...props}: ToolbarGroupProps) {
    return <ToolbarPrimitive.Group data-slot="toolbar-group" aria-label={label} className={cn('flex items-center gap-0.5', className)} {...props} />;
}

/**
 * A control of the toolbar. It carries no look of its own: pass `render={<Button .../>}` or
 * `render={<IconButton .../>}` so the site has exactly one button appearance.
 */
function ToolbarButton({...props}: ToolbarPrimitive.Button.Props) {
    return <ToolbarPrimitive.Button data-slot="toolbar-button" {...props} />;
}

function ToolbarSeparator({className, ...props}: ToolbarPrimitive.Separator.Props) {
    return (
        <ToolbarPrimitive.Separator
            data-slot="toolbar-separator"
            className={cn(
                'mx-0.5 shrink-0 bg-line data-[orientation=vertical]:h-4 data-[orientation=vertical]:w-px data-[orientation=horizontal]:my-0.5 data-[orientation=horizontal]:h-px data-[orientation=horizontal]:w-full',
                className
            )}
            {...props}
        />
    );
}

export {Toolbar, ToolbarGroup, ToolbarButton, ToolbarSeparator};
