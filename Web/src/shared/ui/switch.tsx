import {Switch as SwitchPrimitive} from '@base-ui/react/switch';
import {cn} from '../lib/utils.ts';
import {usePropertyControl} from './property-row.tsx';

// One switch (FORGE-FRAMEWORK §3.6). Amber means "currently on", the same meaning amber has everywhere
// else; the coarse-pointer hit area grows through a pseudo element so the track keeps its size.

interface SwitchProps extends SwitchPrimitive.Root.Props {
    size?: 'default' | 'sm';
    /** Bare control for a PropertyRow: named by the row's label, at the right end of the row. */
    inline?: boolean;
}

function Switch({className, size = 'default', inline = false, id, ...props}: SwitchProps) {
    const row = usePropertyControl();
    return (
        <SwitchPrimitive.Root
            data-slot="switch"
            data-size={size}
            id={id ?? (inline ? row?.id : undefined)}
            aria-labelledby={inline && !props['aria-label'] ? row?.labelledBy : undefined}
            className={cn(
                'group/switch relative inline-flex shrink-0 cursor-default items-center rounded-full p-0.5 outline-none select-none',
                'transition-colors duration-(--ui-dur-fast) ease-standard data-checked:bg-accent data-unchecked:bg-line-strong',
                'after:absolute after:-inset-2 pointer-coarse:after:-inset-3',
                'focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-accent',
                'data-disabled:pointer-events-none data-disabled:opacity-45',
                'data-[size=default]:h-5 data-[size=default]:w-9 data-[size=sm]:h-4 data-[size=sm]:w-7',
                className
            )}
            {...props}
        >
            <SwitchPrimitive.Thumb
                data-slot="switch-thumb"
                className={cn(
                    'pointer-events-none block rounded-full shadow-e1 transition-transform duration-(--ui-dur-fast) ease-standard',
                    'data-unchecked:translate-x-0 data-unchecked:bg-fg-2 data-checked:bg-accent-contrast',
                    'group-data-[size=default]/switch:size-4 group-data-[size=sm]/switch:size-3',
                    'group-data-[size=default]/switch:data-checked:translate-x-4 group-data-[size=sm]/switch:data-checked:translate-x-3'
                )}
            />
        </SwitchPrimitive.Root>
    );
}

export {Switch};
